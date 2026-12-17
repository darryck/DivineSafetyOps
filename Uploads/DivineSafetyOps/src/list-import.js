// Uploaded files: which column is what, and what the rows of a department, job type or equipment list say.
// No database here. Employees are read by employee-sync.js once their columns are matched.
import { EMPLOYEE_COLUMNS, EmployeeSourceError, guessColumns, said } from './employee-sync.js';

const NAME = ['name', 'description', 'title'];

/** What each kind of file can contain. `need` says which fields have to be matched before anything can be imported. */
export const IMPORTS = {
  EMPLOYEE: { one: 'employee', many: 'employees', fields: EMPLOYEE_COLUMNS.map((f) => ({ ...f, label: f.label.replace(/ \(.*/, '') })), need: (c) => (c.fullName || (c.firstName && c.lastName) ? '' : 'Choose the columns with the first and last name, or one with the full name.') },
  DEPARTMENT: { one: 'department', many: 'departments', fields: [{ field: 'name', label: 'Department', names: ['department', 'departmentname', 'departments', 'dept', 'deptname', 'homedepartment', 'division', 'orgunit', ...NAME] }], need: (c) => (c.name ? '' : 'Choose the column with the departments.') },
  JOB_TYPE: { one: 'job type', many: 'job types', fields: [{ field: 'name', label: 'Job type', names: ['jobtype', 'jobtypes', 'jobtitle', 'job', 'jobname', 'position', 'positiontitle', 'role', 'occupation', ...NAME] }], need: (c) => (c.name ? '' : 'Choose the column with the job types.') },
  EQUIPMENT: {
    one: 'piece of equipment', many: 'equipment',
    fields: [
      { field: 'name', label: 'Equipment', names: ['equipment', 'equipmentname', 'equipmentdescription', 'machine', 'machinename', 'asset', 'assetname', 'tool', 'unit', ...NAME] },
      { field: 'department', label: 'Department that uses it', names: ['department', 'departments', 'departmentname', 'dept', 'usedby', 'area'] },
      { field: 'jobType', label: 'Job type that uses it', names: ['jobtype', 'jobtypes', 'jobtitle', 'job', 'position', 'role', 'operator', 'operators'] },
      { field: 'training', label: 'Training that comes with it', names: ['training', 'trainings', 'trainingname', 'requiredtraining', 'course', 'courses', 'procedure', 'safetyprocedure', 'sop'] }
    ],
    need: (c) => (c.name ? '' : 'Choose the column with the equipment.')
  }
};

/** How a column is remembered: by its name, or by its place in a file that has no names. */
export function headingKey(table, heading, header = true) {
  const i = table.headings.indexOf(heading);
  if (!header) return `#${i + 1} of ${table.headings.length}`;
  return new RegExp(`^Column ${i + 1}$`).test(heading) ? null : heading.normalize('NFKC').toLowerCase();
}

/**
 * Which column belongs to which field: what somebody chose just now, else what was chosen for a column of that name before,
 * else a guess from its name. remembered: Map of headingKey to field, newest first; '' means the column was left out.
 * Returns { columns: { field: heading }, from: { field: 'CHOSEN' | 'REMEMBERED' | 'GUESSED' } }.
 */
export function matchColumns(table, fields, { remembered = new Map(), chosen = null, header = true } = {}) {
  const known = new Set(fields.map(({ field }) => field)), columns = {}, from = {};
  if (chosen) {
    const used = new Map();
    for (const [field, heading] of Object.entries(chosen)) {
      if (!known.has(field) || !heading) continue;
      if (!table.headings.includes(heading)) throw new EmployeeSourceError(`The file has no column “${said(heading).slice(0, 80)}”. Choose the columns again.`);
      if (used.has(heading)) throw new EmployeeSourceError(`The column “${heading}” is chosen twice. Each column can be one thing only.`);
      used.set(heading, field);
      columns[field] = heading;
      from[field] = 'CHOSEN';
    }
    return { columns, from };
  }
  const left = new Map(table.headings.map((heading) => [headingKey(table, heading, header), heading]).filter(([key]) => key));
  const free = new Set(table.headings);
  for (const [key, field] of remembered) {
    const heading = left.get(key);
    if (heading === undefined || (field && (!known.has(field) || columns[field]))) continue;
    free.delete(heading);
    if (field) { columns[field] = heading; from[field] = 'REMEMBERED'; }
  }
  for (const [field, heading] of Object.entries(header ? guessColumns([...free], fields.filter((f) => !columns[f.field])) : {})) { columns[field] = heading; from[field] = 'GUESSED'; }
  return { columns, from };
}

/** What to remember after somebody looked the columns over: [{ key, field }]. before: what matchColumns came up with on its own. */
export function columnsToRemember(table, columns, before, header = true) {
  const fieldOf = new Map(Object.entries(columns).filter(([, heading]) => heading).map(([field, heading]) => [heading, field]));
  const takenOut = new Set(Object.entries(before).filter(([field, heading]) => heading && !columns[field] && !fieldOf.has(heading)).map(([, heading]) => heading));
  return table.headings.flatMap((heading) => {
    const key = headingKey(table, heading, header);
    return key && (fieldOf.has(heading) || takenOut.has(heading)) ? [{ key, field: fieldOf.get(heading) || '' }] : [];
  });
}

/** The first few different values of a column, so people can see what they are choosing. */
export const sampleValues = (table, heading) => { const i = table.headings.indexOf(heading); return [...new Set(table.rows.slice(0, 200).map((row) => said(row[i])).filter(Boolean))].slice(0, 3).map((v) => v.slice(0, 60)); };

const same = (text) => said(text).normalize('NFKC').toLowerCase();
export const listKey = same;

/**
 * Several values in one cell. Semicolons, bars and line breaks always separate. A comma can be part of a name ("Shipping,
 * Receiving"), so it only separates when every part is on the list already.
 */
export function splitCell(value, known = new Set()) {
  return [...new Set(String(value ?? '').split(/[;|\n]/).flatMap((part) => {
    const whole = said(part);
    if (!whole.includes(',') || known.has(same(whole))) return [whole];
    const parts = whole.split(',').map(said).filter(Boolean);
    return parts.every((p) => known.has(same(p))) ? parts : [whole];
  }).filter((v) => v && !/^(n\/?a|#n\/a|-+|none|null|any|all)$/i.test(v)))];
}

const MAX_NAME = 80;

/**
 * The rows of a list as entries, each name once however often and however it is written.
 * known: { department: Set, jobType: Set, training: Set } of listKey()s that exist already, for splitCell.
 * Returns { entries: [{ name, users: [{ department, jobType }], trainings: [] }], repeated, problems }.
 */
export function readListRows(table, columns, known = {}) {
  const at = Object.fromEntries(Object.entries(columns).filter(([, heading]) => heading).map(([field, heading]) => [field, table.headings.indexOf(heading)]));
  const entries = new Map(), problems = [];
  let repeated = 0;
  table.rows.forEach((row, n) => {
    const line = table.rowNumbers[n], name = said(row[at.name]);
    const cell = (field) => (at[field] === undefined ? [] : splitCell(row[at[field]], known[field]));
    const [departments, jobTypes, trainings] = [cell('department'), cell('jobType'), cell('training')];
    if (!name) { if (departments.length || jobTypes.length || trainings.length) problems.push(`Row ${line} has no equipment name and was left out.`); return; }
    const tooLong = [name, ...departments, ...jobTypes].find((v) => v.length > MAX_NAME);
    if (tooLong) { problems.push(`Row ${line} was left out: “${tooLong.slice(0, 40)}…” is longer than ${MAX_NAME} characters.`); return; }
    const key = same(name), entry = entries.get(key) || { name, users: [], trainings: [] };
    if (entries.has(key)) repeated += 1; else entries.set(key, entry);
    for (const department of departments.length ? departments : ['']) for (const jobType of jobTypes.length ? jobTypes : ['']) {
      if ((department || jobType) && !entry.users.some((u) => same(u.department) === same(department) && same(u.jobType) === same(jobType))) entry.users.push({ department, jobType });
    }
    for (const training of trainings) if (!entry.trainings.some((t) => same(t) === same(training))) entry.trainings.push(training);
  });
  return { entries: [...entries.values()], repeated, problems };
}
