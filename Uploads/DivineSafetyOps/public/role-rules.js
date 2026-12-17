// Which role in the app somebody gets from the rules an administrator made. Used by the worker and by the pages, so a preview
// always says what really happens. No other dependencies.

export const ROLE_LABELS = {
  OWNER: 'Organization Owner', ADMIN: 'Corporate Administrator', EHS_ADMIN: 'EHS Administrator', SAFETY_MANAGER: 'Facility Safety Manager', SUPERVISOR: 'Supervisor', EMPLOYEE: 'Employee', AUDITOR: 'Auditor / Consultant', OCC_HEALTH: 'Occupational Health', EXECUTIVE: 'Executive'
};

/** Roles that look after the whole company see every location; the others see the locations they work at. */
export const COMPANY_ROLES = new Set(['OWNER', 'ADMIN', 'EHS_ADMIN', 'AUDITOR', 'OCC_HEALTH', 'EXECUTIVE']);

/**
 * rule:   { role, hasReports, jobTypeIds, departmentIds, facilityIds }. Everything it asks for has to be true; one of the
 *         chosen job types, departments and locations is enough. An empty list asks for nothing.
 * person: { hasReports, jobTypeId, departmentId, facilityId }
 */
export function ruleFits(rule, person) {
  const oneOf = (ids, id) => !ids.length || ids.includes(id);
  if (!rule.hasReports && !rule.jobTypeIds.length && !rule.departmentIds.length && !rule.facilityIds.length) return false; // Asks for nothing at all.
  return (!rule.hasReports || person.hasReports) && oneOf(rule.jobTypeIds, person.jobTypeId) && oneOf(rule.departmentIds, person.departmentId) && oneOf(rule.facilityIds, person.facilityId);
}

/** The role of the first rule that fits, or null. */
export const roleFor = (person, rules) => rules.find((rule) => ruleFits(rule, person))?.role || null;

/**
 * Who gets another role. people: [{ userId, name, role, roleBy: 'RULE' | 'PERSON' | '', managerUserId, jobTypeId, departmentId, facilityId }], everybody, because
 * it matters who reports to whom. only: Set of user ids to look at, or null for all.
 * Returns { changes: [{ userId, name, from, to }], byHand: the same for people whose role somebody chose, settled: ids whose role fits a rule already }.
 * Somebody whose role came from a rule that no longer fits is an Employee again. The owner is left alone.
 */
export function planRoles(people, rules, only = null) {
  const leads = new Set(people.map((p) => p.managerUserId).filter(Boolean)), changes = [], byHand = [], settled = [];
  for (const p of people) {
    if (p.role === 'OWNER' || (only && !only.has(p.userId))) continue;
    const to = roleFor({ ...p, hasReports: leads.has(p.userId) }, rules) || (p.roleBy === 'RULE' ? 'EMPLOYEE' : null);
    if (!to) continue;
    if (p.role === to) { if (p.roleBy === '') settled.push(p.userId); continue; }
    (p.roleBy === 'PERSON' ? byHand : changes).push({ userId: p.userId, name: p.name, from: p.role, to });
  }
  return { changes, byHand, settled };
}
