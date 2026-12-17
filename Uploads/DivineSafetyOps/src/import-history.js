// What an import or sync changed, and how to take it back.
//
// A run is compared as a whole: how things were just before, and how they are just after. That catches everything it caused,
// also what happened along the way, such as a team moving up to the next manager. Taking a run back only touches what is still
// the way the run left it. Whatever somebody changed since then is theirs, and is kept and reported.

import { EMPLOYEE_COLUMNS } from './employee-sync.js';

const LABELS = new Map(EMPLOYEE_COLUMNS.map(({ field, label }) => [field, label.replace(/ \(.*/, '')]));
const rowsOf = async (statement) => (await statement.all()).results || [];
const read = (text, fallback) => { try { return JSON.parse(text) ?? fallback; } catch { return fallback; } };
const clean = (value) => (value === undefined || value === '' ? null : value);
const same = (a, b) => clean(a) === clean(b);

// Columns of an employee that people read, with the column that has the readable value when the real one is an id.
const READABLE = [
  ['first_name', 'First name'], ['middle_name', 'Middle name'], ['last_name', 'Last name'], ['hr_employee_id', 'Employee ID'], ['work_email', 'Work email'], ['job_type_id', 'Job type', 'job_type'], ['department_id', 'Department', 'department'],
  ['primary_facility_id', 'Location', 'location'], ['manager_user_id', 'Reports to', 'manager'], ['start_date', 'Start date'], ['last_day', 'Last day']
];
const PROFILE_COLUMNS = [...READABLE.map(([column]) => column), 'hr_id_confirmed_by', 'identity_status', 'archived_at', 'app_role', 'role_by'];
const ACCESS = ['role', 'facility_scope', 'member_status', 'facilities']; // Of the login, or the open invitation.
const NAME = ['first_name', 'middle_name', 'last_name'];

/** Everything a run can touch. connectionId: the list it reads, for who is matched to which line of it. */
export async function takeSnapshot(db, { organizationId, connectionId = null, kind }) {
  const all = (sql, ...bind) => rowsOf(db.prepare(sql).bind(...bind));
  const people = kind === 'EMPLOYEE', equipment = kind === 'EQUIPMENT';
  const [profiles, links, former, invitations, items, departments, jobTypes, tools, users, needs, requirements, courses, groupJobs, extra, ruled] = await Promise.all([
    people ? all(`SELECT p.id AS profile_id, p.user_id, u.name AS user_name, u.password_hash='NO_LOGIN' AS no_account, ${PROFILE_COLUMNS.map((c) => `p.${c}`).join(', ')}, d.name AS department, j.name AS job_type, f.name AS location, b.name AS manager,
        m.id AS membership_id, m.status AS member_status, COALESCE(m.role, i.role, p.app_role, 'EMPLOYEE') AS role, COALESCE(m.facility_scope, i.facility_scope) AS facility_scope, i.id AS invitation_id, (SELECT group_concat(facility_id) FROM (SELECT x.facility_id FROM membership_facilities x WHERE x.membership_id=m.id ORDER BY x.facility_id)) AS facilities
      FROM employee_training_profiles p JOIN users u ON u.id=p.user_id LEFT JOIN departments d ON d.id=p.department_id LEFT JOIN training_job_types j ON j.id=p.job_type_id LEFT JOIN facilities f ON f.id=p.primary_facility_id
      LEFT JOIN users b ON b.id=p.manager_user_id LEFT JOIN memberships m ON m.user_id=p.user_id AND m.organization_id=p.organization_id
      LEFT JOIN invitations i ON i.person_user_id=p.user_id AND i.organization_id=p.organization_id AND i.accepted_at IS NULL AND i.cancelled_at IS NULL WHERE p.organization_id=?`, organizationId) : [],
    people && connectionId ? all('SELECT * FROM external_directory_people WHERE organization_id=? AND source_connection_id=?', organizationId, connectionId) : [],
    people ? all('SELECT id, user_id FROM employee_former_identities WHERE organization_id=?', organizationId) : [],
    people ? all('SELECT id, person_user_id FROM invitations WHERE organization_id=? AND accepted_at IS NULL AND cancelled_at IS NULL', organizationId) : [],
    people && connectionId ? all('SELECT * FROM employee_review_items WHERE connection_id=?', connectionId) : [],
    all('SELECT id, name FROM departments WHERE organization_id=?', organizationId), all('SELECT id, name FROM training_job_types WHERE organization_id=?', organizationId),
    all('SELECT id, name FROM training_equipment WHERE organization_id=?', organizationId),
    all('SELECT x.id, x.equipment_id, x.department_id, x.job_type_id FROM training_equipment_users x JOIN training_equipment e ON e.id=x.equipment_id WHERE e.organization_id=?', organizationId),
    equipment ? all('SELECT x.requirement_id, x.equipment_id, r.course_id FROM training_requirement_equipment x JOIN training_requirements r ON r.id=x.requirement_id WHERE r.organization_id=? AND r.active=1', organizationId) : [],
    equipment ? all('SELECT id, course_id, active FROM training_requirements WHERE organization_id=?', organizationId) : [],
    equipment ? all('SELECT id, title, assign_mode, assign_everyone FROM training_courses WHERE organization_id=?', organizationId) : [],
    all('SELECT DISTINCT x.job_type_id AS id FROM training_requirement_job_types x JOIN training_requirements r ON r.id=x.requirement_id WHERE r.organization_id=?', organizationId),
    all('SELECT x.equipment_id, p.department_id, p.job_type_id FROM employee_training_profiles p LEFT JOIN training_profile_equipment x ON x.profile_id=p.id WHERE p.organization_id=?', organizationId),
    all('SELECT x.job_type_id AS id FROM role_rule_job_types x JOIN role_rules r ON r.id=x.rule_id WHERE r.organization_id=?1 UNION SELECT x.department_id FROM role_rule_departments x JOIN role_rules r ON r.id=x.rule_id WHERE r.organization_id=?1', organizationId)
  ]);
  const byId = (rows, key = 'id') => new Map(rows.map((row) => [row[key], row]));
  return { people: byId(profiles, 'user_id'), links: byId(links, 'external_id'), former: byId(former), invitations: byId(invitations), items: byId(items, 'row_key'), departments: byId(departments), jobTypes: byId(jobTypes), equipment: byId(tools), equipmentUsers: byId(users), needs, requirements: byId(requirements), courses: byId(courses), groupJobs: new Set(groupJobs.map((r) => r.id)), usedByPeople: extra, ruled: new Set(ruled.map((r) => r.id)) };
}

const entryName = (raw) => [raw.firstName, raw.middleName, raw.lastName].filter(Boolean).join(' ') || raw.fullName || raw.email || raw.employeeId || 'No name';
const LINK_NOISE = new Set(['last_sync_run_id', 'last_synced_at']);
const ITEM_NOISE = new Set(['updated_at']);
const differs = (a, b, noise) => Object.keys({ ...a, ...b }).some((key) => !noise.has(key) && !same(a?.[key], b?.[key]));

/** What is different: [{ entity, entityId, name, change, fields: [{ label, from, to }], undo }]. */
export function compareSnapshots(before, after) {
  const changes = [];
  const group = (rows, key) => rows.reduce((map, row) => { if (row[key]) map.set(row[key], [...(map.get(row[key]) || []), row]); return map; }, new Map());
  const linksBefore = group([...before.links.values()], 'matched_user_id'), linksAfter = group([...after.links.values()], 'matched_user_id');
  const formerNew = group([...after.former.values()].filter((x) => !before.former.has(x.id)), 'user_id'), invitesGone = group([...before.invitations.values()].filter((x) => !after.invitations.has(x.id)), 'person_user_id');
  for (const [userId, now] of after.people) {
    const was = before.people.get(userId);
    const mineBefore = linksBefore.get(userId) || [], mineAfter = linksAfter.get(userId) || [];
    const linked = mineBefore.length !== mineAfter.length || mineAfter.some((x) => differs(before.links.get(x.external_id), x, LINK_NOISE));
    const undo = { profileId: now.profile_id, ...(linked ? { links: { added: mineAfter.map((x) => x.external_id), before: mineBefore } } : {}), ...(formerNew.has(userId) ? { former: formerNew.get(userId).map((x) => x.id) } : {}), ...(invitesGone.has(userId) ? { invitations: invitesGone.get(userId).map((x) => x.id) } : {}) };
    if (!was) { changes.push({ entity: 'EMPLOYEE', entityId: userId, name: now.user_name, change: 'ADDED', fields: READABLE.filter(([c]) => clean(now[c]) !== null && !NAME.includes(c)).map(([c, label, text]) => ({ label, from: '', to: now[text || c] })).concat(now.role !== 'EMPLOYEE' ? [{ label: 'Role', from: '', to: now.role }] : []), undo: { ...undo, after: pick(now, PROFILE_COLUMNS) } }); continue; }
    const columns = Object.fromEntries([...PROFILE_COLUMNS, 'user_name', ...ACCESS].filter((c) => !same(was[c], now[c])).map((c) => [c, { from: clean(was[c]), to: clean(now[c]) }]));
    const fields = READABLE.filter(([c]) => columns[c]).map(([c, label, text]) => ({ label, from: was[text || c] ?? '', to: now[text || c] ?? '' }));
    if (!Object.keys(columns).length && !linked) continue;
    if (columns.role) fields.push({ label: 'Role', from: was.role, to: now.role });
    if (columns.member_status) fields.push({ label: 'App access', from: was.member_status === 'ACTIVE' ? 'Yes' : 'No', to: now.member_status === 'ACTIVE' ? 'Yes' : 'No' });
    // MATCHED: connected to their line in the list, with nothing about them to change.
    const change = columns.archived_at ? (now.archived_at ? 'LEFT' : 'BACK') : fields.length ? 'CHANGED' : 'MATCHED';
    changes.push({ entity: 'EMPLOYEE', entityId: userId, name: now.user_name, change, fields, undo: { ...undo, columns } });
  }
  for (const [key, item] of after.items) {
    const was = before.items.get(key);
    if (was && !differs(was, item, ITEM_NOISE)) continue;
    if (was && was.status === item.status && item.status === 'OPEN') continue; // It waited before and still does.
    const raw = read(item.raw_json, {});
    changes.push({ entity: 'REVIEW', entityId: key, name: entryName(raw), change: { OPEN: 'TO_REVIEW', IGNORED: 'LEFT_OUT', DONE: 'CORRECTED' }[item.status], fields: [...(item.problem ? [{ label: 'Why', from: '', to: item.problem }] : []), ...(item.status === 'DONE' ? Object.entries(read(item.corrections_json, {})).map(([field, c]) => ({ label: LABELS.get(field) || field, from: c.from, to: c.to })) : [])], undo: { before: was || null } });
  }
  for (const [key, was] of before.items) if (!after.items.has(key) && was.status !== 'DONE') changes.push({ entity: 'REVIEW', entityId: key, name: entryName(read(was.raw_json, {})), change: was.status === 'OPEN' ? 'REVIEWED' : 'USED_AGAIN', fields: [], undo: { before: was } });
  for (const [entity, list] of [['DEPARTMENT', 'departments'], ['JOB_TYPE', 'jobTypes']]) for (const [id, now] of after[list]) if (!before[list].has(id)) changes.push({ entity, entityId: id, name: now.name, change: 'ADDED', fields: [], undo: {} });

  const nameOf = (id, list) => after[list].get(id)?.name || '';
  const usersNew = group([...after.equipmentUsers.values()].filter((x) => !before.equipmentUsers.has(x.id)), 'equipment_id');
  const hadNeed = new Set(before.needs.map((x) => `${x.requirement_id}|${x.equipment_id}`)), needsNew = group(after.needs.filter((x) => !hadNeed.has(`${x.requirement_id}|${x.equipment_id}`)), 'equipment_id');
  for (const [id, now] of after.equipment) {
    const isNew = !before.equipment.has(id), users = usersNew.get(id) || [], needs = needsNew.get(id) || [];
    if (!isNew && !users.length && !needs.length) continue;
    changes.push({ entity: 'EQUIPMENT', entityId: id, name: now.name, change: isNew ? 'ADDED' : 'CHANGED', undo: { users: users.map((x) => x.id), needs: needs.map((x) => x.requirement_id) },
      fields: [...users.map((x) => ({ label: 'Used by', from: '', to: [nameOf(x.department_id, 'departments'), nameOf(x.job_type_id, 'jobTypes')].filter(Boolean).join(', ') })), ...needs.map((x) => ({ label: 'Training', from: '', to: after.courses.get(x.course_id)?.title || '' }))] });
  }
  const audience = (c) => (c.assign_mode === 'MANUAL' ? 'Assigned by hand' : c.assign_everyone ? 'Everyone' : 'Certain people');
  for (const [id, now] of after.courses) {
    const was = before.courses.get(id), mine = [...after.requirements.values()].filter((r) => r.course_id === id);
    const created = mine.filter((r) => !before.requirements.has(r.id)).map((r) => r.id), stopped = mine.filter((r) => before.requirements.get(r.id)?.active && !r.active).map((r) => r.id);
    if (!was || (same(was.assign_mode, now.assign_mode) && same(was.assign_everyone, now.assign_everyone) && !created.length && !stopped.length)) continue;
    changes.push({ entity: 'COURSE', entityId: id, name: now.title, change: 'CHANGED', fields: audience(was) === audience(now) ? [] : [{ label: 'Who must take it', from: audience(was), to: audience(now) }], undo: { created, stopped, from: pick(was, ['assign_mode', 'assign_everyone']), to: pick(now, ['assign_mode', 'assign_everyone']) } });
  }
  const order = ['ADDED', 'CHANGED', 'LEFT', 'BACK', 'TO_REVIEW', 'CORRECTED', 'LEFT_OUT', 'USED_AGAIN', 'REVIEWED', 'MATCHED'];
  return changes.sort((a, b) => order.indexOf(a.change) - order.indexOf(b.change) || Number(a.entity !== 'EMPLOYEE') - Number(b.entity !== 'EMPLOYEE') || a.name.localeCompare(b.name));
}

const pick = (row, keys) => Object.fromEntries(keys.map((key) => [key, clean(row[key])]));

/**
 * Works out how to take a run back. changes: rows as saved, with their undo. now: a fresh snapshot. kept: Map of user id to the
 * reason an employee the run added cannot be removed any more.
 * Returns { outcomes: Map of change id to { outcome, note }, work }. Nothing is changed here.
 */
export function planRollback(changes, now, kept = new Map()) {
  const outcomes = new Map(), of = (entity) => changes.filter((c) => c.entity === entity);
  const work = { restore: [], names: [], remove: [], members: [], invites: [], archive: [], links: { remove: [], restore: [] }, former: [], invitations: [], assignments: [], items: { remove: [], restore: [] }, equipmentUsers: [], needs: [], equipment: [], courses: [], departments: [], jobTypes: [] };
  const finish = (c, undone, notes) => outcomes.set(c.id, { outcome: !notes.length ? 'UNDONE' : undone ? 'PARTLY' : 'KEPT', note: notes.join(' ') });

  // Employee IDs can have gone from one person to another, so who gives one up is known before anybody gets one back.
  const idReturns = new Map(), employees = of('EMPLOYEE'), gone = new Set(), returning = new Set();
  for (const c of employees) {
    const cur = now.people.get(c.entityId), ids = c.undo.columns?.hr_employee_id;
    if (c.change === 'ADDED' ? cur && !kept.has(c.entityId) : cur && ids && same(cur.hr_employee_id, ids.to)) idReturns.set(c.entityId, true);
    if (c.change === 'ADDED' && cur && !kept.has(c.entityId)) gone.add(c.entityId);
    if (c.change === 'LEFT' && cur && same(cur.archived_at, c.undo.columns.archived_at.to)) returning.add(c.entityId); // Can be somebody's manager again.
  }
  const holder = new Map([...now.people.values()].filter((p) => p.hr_employee_id).map((p) => [String(p.hr_employee_id).toLowerCase(), p]));
  const left = new Map([...now.people].filter(([id]) => !gone.has(id)).map(([id, p]) => [id, { ...p }]));
  for (const c of employees) {
    const cur = now.people.get(c.entityId), { undo } = c;
    if (!cur) { finish(c, false, c.change === 'ADDED' ? [] : ['Is not here any more.']); continue; }
    if (c.change === 'ADDED' && kept.has(c.entityId)) { finish(c, false, [kept.get(c.entityId)]); continue; }
    if (undo.links) { work.links.remove.push(...undo.links.added.filter((id) => now.links.get(id)?.matched_user_id === c.entityId)); work.links.restore.push(...undo.links.before.filter((row) => !now.links.has(row.external_id) || now.links.get(row.external_id).matched_user_id === c.entityId)); }
    if (c.change === 'ADDED') { work.remove.push(c.entityId); finish(c, true, []); continue; }
    const columns = { ...undo.columns }, notes = [], target = left.get(c.entityId);
    let undone = Boolean(undo.links);
    const keep = (label) => notes.push(`${label} was changed since.`);
    // A name is one thing, however many columns it has.
    if (NAME.some((n) => columns[n] && !same(cur[n], columns[n].to) && !same(cur[n], columns[n].from))) { keep('The name'); for (const n of [...NAME, 'user_name']) delete columns[n]; }
    for (const [column, { from, to }] of Object.entries(columns)) {
      if (['user_name', ...ACCESS, 'hr_id_confirmed_by'].includes(column)) continue;
      const label = READABLE.find(([c2]) => c2 === column)?.[1];
      if (same(cur[column], from)) continue;
      if (!same(cur[column], to)) { if (label) keep(label); else if (column === 'archived_at') notes.push('Came back or left again since.'); continue; }
      if (column === 'hr_employee_id') {
        const other = from && holder.get(String(from).toLowerCase());
        if (other && other.user_id !== c.entityId && !idReturns.has(other.user_id)) { notes.push(`Employee ID ${from} is on ${other.user_name} now.`); continue; }
        target.hr_id_confirmed_by = columns.hr_id_confirmed_by ? columns.hr_id_confirmed_by.from : cur.hr_id_confirmed_by;
      }
      if ((column === 'department_id' && from && !now.departments.has(from)) || (column === 'job_type_id' && from && !now.jobTypes.has(from)) || (column === 'manager_user_id' && from && (!left.has(from) || (left.get(from).archived_at && !returning.has(from))))) { notes.push(`${label} was “${c.fields.find((f) => f.label === label)?.from || ''}”, which is not here any more.`); continue; }
      target[column] = from;
      undone = true;
    }
    // Which list vouches for the ID, when the ID itself stayed the same.
    if (columns.hr_id_confirmed_by && !undo.columns.hr_employee_id && same(cur.hr_id_confirmed_by, columns.hr_id_confirmed_by.to)) target.hr_id_confirmed_by = columns.hr_id_confirmed_by.from;
    work.restore.push(c.entityId);
    if (columns.user_name && same(cur.user_name, columns.user_name.to)) work.names.push({ userId: c.entityId, name: columns.user_name.from });
    const back = (column) => (columns[column] && same(cur[column], columns[column].to) ? columns[column].from : null);
    if (columns.role && !same(cur.role, columns.role.to) && !same(cur.role, columns.role.from)) notes.push('The role was changed since.');
    if (cur.invitation_id && !cur.membership_id && back('role')) work.invites.push({ id: cur.invitation_id, role: back('role'), scope: back('facility_scope') });
    if (cur.membership_id && (columns.member_status || columns.facilities || columns.role)) work.members.push({ role: back('role'), scope: back('facility_scope'), id: cur.membership_id, status: columns.member_status && same(cur.member_status, columns.member_status.to) ? columns.member_status.from : null, facilities: columns.facilities && same(cur.facilities, columns.facilities.to) ? columns.facilities.from || '' : null });
    if (c.change === 'LEFT' && !target.archived_at) { work.invitations.push(...(undo.invitations || [])); work.assignments.push(...(undo.assignments || [])); }
    if (c.change === 'BACK' && target.archived_at) work.archive.push(c.entityId);
    work.former.push(...(undo.former || []));
    finish(c, undone, notes);
  }
  // Nobody may end up in charge of themselves because a chain was changed in between.
  for (const id of work.restore) { const seen = new Set([id]); for (let boss = left.get(id).manager_user_id; boss; boss = left.get(boss)?.manager_user_id) { if (seen.has(boss)) { left.get(id).manager_user_id = now.people.get(id).manager_user_id; break; } seen.add(boss); } }
  work.restore = work.restore.map((id) => left.get(id));

  for (const c of of('REVIEW')) {
    const cur = now.items.get(c.entityId), was = c.undo.before;
    if (cur && (['REVIEWED', 'USED_AGAIN'].includes(c.change) || cur.status !== { TO_REVIEW: 'OPEN', LEFT_OUT: 'IGNORED', CORRECTED: 'DONE' }[c.change])) { finish(c, false, ['Was decided since.']); continue; }
    if (cur) work.items.remove.push(cur.id);
    if (was) work.items.restore.push({ ...was, decided_user_id: left.has(was.decided_user_id) ? was.decided_user_id : null });
    finish(c, true, []);
  }
  const usersGone = new Set(), needsGone = new Set();
  for (const c of of('EQUIPMENT')) {
    if (!now.equipment.has(c.entityId)) { finish(c, true, []); continue; }
    for (const id of c.undo.users) usersGone.add(id);
    for (const id of c.undo.needs) needsGone.add(`${id}|${c.entityId}`);
  }
  work.equipmentUsers = [...usersGone].filter((id) => now.equipmentUsers.has(id));
  work.needs = now.needs.filter((x) => needsGone.has(`${x.requirement_id}|${x.equipment_id}`));
  for (const c of of('EQUIPMENT')) {
    if (outcomes.has(c.id)) continue;
    const why = c.change !== 'ADDED' ? '' : now.usedByPeople.some((p) => p.equipment_id === c.entityId) ? 'Employees use it now.' : [...now.equipmentUsers.values()].some((x) => x.equipment_id === c.entityId && !usersGone.has(x.id)) || now.needs.some((x) => x.equipment_id === c.entityId && !needsGone.has(`${x.requirement_id}|${x.equipment_id}`)) ? 'Was changed since.' : '';
    if (c.change === 'ADDED' && !why) work.equipment.push(c.entityId);
    finish(c, true, why ? [`${why} It stays on the list.`] : []);
  }
  for (const c of of('COURSE')) {
    const cur = now.courses.get(c.entityId), { created, stopped, from, to } = c.undo;
    if (!cur) { finish(c, true, []); continue; }
    const empty = created.filter((id) => now.requirements.get(id)?.active && !now.needs.some((x) => x.requirement_id === id && !needsGone.has(`${x.requirement_id}|${x.equipment_id}`)));
    const others = [...now.requirements.values()].some((r) => r.course_id === c.entityId && r.active && !empty.includes(r.id));
    const back = same(cur.assign_mode, to.assign_mode) && same(cur.assign_everyone, to.assign_everyone) && !others;
    work.courses.push({ id: c.entityId, stop: empty, start: back ? stopped : [], ...(back ? { mode: from.assign_mode, everyone: from.assign_everyone } : {}) });
    finish(c, true, back ? [] : ['Who must take it was changed since, so that stays.']);
  }
  // A department or job type the run added goes too, unless it is used by something that stays.
  const stays = [...now.equipmentUsers.values()].filter((x) => !usersGone.has(x.id) && !work.equipment.includes(x.equipment_id)), people = now.people.size ? [...left.values()] : now.usedByPeople;
  for (const c of changes.filter((x) => ['DEPARTMENT', 'JOB_TYPE'].includes(x.entity))) {
    const department = c.entity === 'DEPARTMENT', column = department ? 'department_id' : 'job_type_id', list = department ? now.departments : now.jobTypes;
    if (!list.has(c.entityId)) { finish(c, true, []); continue; }
    if ([...stays, ...people].some((x) => x[column] === c.entityId) || now.ruled.has(c.entityId) || (!department && now.groupJobs.has(c.entityId))) { finish(c, false, ['Is used now, so it stays on the list.']); continue; }
    (department ? work.departments : work.jobTypes).push(c.entityId);
    finish(c, true, []);
  }
  return { outcomes, work };
}

const LINK_COLUMNS = ['id', 'organization_id', 'source_connection_id', 'external_id', 'email', 'display_name', 'job_title', 'department', 'active', 'matched_user_id', 'last_sync_run_id', 'last_synced_at', 'employee_id', 'manager_external_id', 'last_day'];
const ITEM_COLUMNS = ['id', 'organization_id', 'connection_id', 'row_key', 'status', 'raw_json', 'corrections_json', 'problem', 'decided_user_id', 'decided_by_user_id', 'decided_at', 'created_at', 'updated_at', 'leave_out', 'leave_out_until'];

/** The statements that carry out a plan, in order. Each list is passed as JSON, so a large run takes few statements. */
export function rollbackStatements(db, work, { connectionId, actorUserId, now }) {
  const statements = [], j = (column) => `json_extract(value,'$.${column}')`;
  const ids = (sql, list) => { for (let i = 0; i < list.length; i += 500) statements.push(db.prepare(sql).bind(JSON.stringify(list.slice(i, i + 500)))); };
  const IN = 'IN (SELECT value FROM json_each(?))';
  const insert = (table, columns, list) => ids(`INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) SELECT ${columns.map(j).join(', ')} FROM json_each(?)`, list);
  ids(`DELETE FROM external_directory_people WHERE (source_connection_id || '|' || external_id) ${IN}`, work.links.remove.map((id) => `${connectionId}|${id}`));
  // People: IDs are put down before they are picked up again.
  ids(`UPDATE employee_training_profiles SET hr_employee_id=NULL, hr_id_confirmed_by=NULL WHERE hr_employee_id IS NOT NULL AND id ${IN}`, work.restore.map((p) => p.profile_id));
  ids(`DELETE FROM tasks WHERE id IN (SELECT ta.task_id FROM training_assignments ta WHERE ta.employee_user_id ${IN})`, work.remove);
  ids(`DELETE FROM users WHERE password_hash='NO_LOGIN' AND id ${IN}`, work.remove);
  for (let i = 0; i < work.restore.length; i += 200) {
    statements.push(db.prepare(`UPDATE employee_training_profiles AS p SET ${PROFILE_COLUMNS.map((c) => `${c}=${['first_name', 'middle_name', 'last_name'].includes(c) ? `COALESCE(json_extract(j.value,'$.${c}'), '')` : `json_extract(j.value,'$.${c}')`}`).join(', ')}, updated_by_user_id=?1, updated_at=datetime('now') FROM json_each(?2) j WHERE p.id=json_extract(j.value,'$.profile_id')`)
      .bind(actorUserId, JSON.stringify(work.restore.slice(i, i + 200))));
  }
  ids(`UPDATE users AS u SET name=json_extract(j.value,'$.name') FROM json_each(?) j WHERE u.id=json_extract(j.value,'$.userId')`, work.names);
  for (const x of work.invites) statements.push(db.prepare('UPDATE invitations SET role=?, facility_scope=COALESCE(?, facility_scope) WHERE id=?').bind(x.role, x.scope, x.id));
  for (const m of work.members) {
    if (m.role) statements.push(db.prepare(`UPDATE memberships SET role=?, facility_scope=COALESCE(?, facility_scope), updated_at=datetime('now') WHERE id=?`).bind(m.role, m.scope, m.id));
    if (m.status) statements.push(db.prepare(`UPDATE memberships SET status=?, updated_at=datetime('now') WHERE id=?`).bind(m.status, m.id));
    if (m.facilities !== null) statements.push(db.prepare('DELETE FROM membership_facilities WHERE membership_id=?').bind(m.id), db.prepare('INSERT INTO membership_facilities (membership_id, facility_id) SELECT ?, f.id FROM facilities f WHERE f.id IN (SELECT value FROM json_each(?))').bind(m.id, JSON.stringify(m.facilities.split(',').filter(Boolean))));
  }
  insert('external_directory_people', LINK_COLUMNS, work.links.restore);
  ids(`DELETE FROM employee_former_identities WHERE id ${IN}`, work.former);
  ids(`UPDATE invitations SET cancelled_at=NULL WHERE accepted_at IS NULL AND id ${IN} AND NOT EXISTS (SELECT 1 FROM invitations o WHERE o.organization_id=invitations.organization_id AND o.email=invitations.email AND o.id!=invitations.id AND o.accepted_at IS NULL AND o.cancelled_at IS NULL)`, work.invitations);
  // Training that was closed because they left is open again, as far as they had got.
  ids(`UPDATE tasks SET status=(SELECT CASE WHEN ta.started_at IS NULL THEN 'OPEN' ELSE 'IN_PROGRESS' END FROM training_assignments ta WHERE ta.task_id=tasks.id), updated_at=datetime('now') WHERE id IN (SELECT ta.task_id FROM training_assignments ta WHERE ta.withdrawn_at IS NOT NULL AND ta.id ${IN})`, work.assignments);
  ids(`UPDATE training_assignments SET status=CASE WHEN started_at IS NULL THEN 'ASSIGNED' ELSE 'IN_PROGRESS' END, waiver_reason='', withdrawn_at=NULL, updated_at=datetime('now') WHERE withdrawn_at IS NOT NULL AND id ${IN}`, work.assignments);
  ids(`DELETE FROM employee_review_items WHERE id ${IN}`, work.items.remove);
  insert('employee_review_items', ITEM_COLUMNS, work.items.restore.map((x) => ({ ...x, updated_at: now })));
  // Lists, from what uses an entry to the entry itself.
  ids(`DELETE FROM training_requirement_equipment WHERE (requirement_id || '|' || equipment_id) ${IN}`, work.needs.map((x) => `${x.requirement_id}|${x.equipment_id}`));
  for (const c of work.courses) {
    for (const [active, list] of [[0, c.stop], [1, c.start]]) if (list.length) statements.push(db.prepare(`UPDATE training_requirements SET active=?, updated_at=datetime('now') WHERE id ${IN}`).bind(active, JSON.stringify(list)));
    if (c.mode) statements.push(db.prepare(`UPDATE training_courses SET assign_mode=?, assign_everyone=?, updated_at=datetime('now') WHERE id=?`).bind(c.mode, c.everyone || 0, c.id));
  }
  ids(`DELETE FROM training_equipment_users WHERE id ${IN}`, work.equipmentUsers);
  // Groups that were switched off still point at the equipment. That no longer matters, and would hold it back.
  ids(`DELETE FROM training_requirement_equipment WHERE requirement_id IN (SELECT id FROM training_requirements WHERE active=0) AND equipment_id ${IN}`, work.equipment);
  ids(`DELETE FROM training_equipment WHERE id ${IN}`, work.equipment);
  ids(`DELETE FROM departments WHERE id ${IN}`, work.departments);
  ids(`DELETE FROM training_job_types WHERE id ${IN}`, work.jobTypes);
  return statements;
}
