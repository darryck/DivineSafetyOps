// Who an employee is: names, ids, and telling apart people who share a name. No database or HTTP dependencies.

/** "  JOSÉ  garcía-López " and "Jose Garcia Lopez" are the same name. */
export function normalizePersonName(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export const fullName = ({ firstName, middleName, lastName }) => [firstName, middleName, lastName].map((part) => String(part || '').trim()).filter(Boolean).join(' ');

/**
 * The id shown everywhere: the HR system's when there is one, otherwise ours. Ours is a separate number with its own SO- prefix
 * (SafetyOps), kept apart from HR ids in the database, so an id from the HR system can always be entered.
 */
export const employeeIdOf = ({ hrEmployeeId, employeeNumber }) => (hrEmployeeId ? String(hrEmployeeId) : employeeNumber ? `SO-${String(employeeNumber).padStart(5, '0')}` : '');

/**
 * How an employee ID is looked up. Excel drops leading zeros, so 00123 and 123 are found together; what is found still has to
 * agree on who it is.
 */
export const employeeIdKey = (id) => { const text = String(id || '').toLowerCase().replace(/\s+/g, ''); return /^\d+$/.test(text) ? text.replace(/^0+(?=\d)/, '') : text; };

/** Names typed on a phone: "maria" and "LOPEZ" become "Maria" and "Lopez". Mixed case, as in McDonald or de la Cruz, is left alone. */
export function tidyName(name) {
  const text = String(name || '');
  if (text !== text.toLowerCase() && text !== text.toUpperCase()) return text;
  return text.toLowerCase().replace(/[\p{L}\p{M}]+/gu, (word) => word[0].toUpperCase() + word.slice(1));
}

/** A middle name is optional, so it only says something when both sides have one. "B." and "Bernard" agree; "B" and "C" do not. */
export function middleNamesAgree(person, typed) {
  const [a, b] = [person.middleName, typed.middleName].map(normalizePersonName);
  return !a || !b || a === b || (a[0] === b[0] && (a.length === 1 || b.length === 1));
}

/** First and last name decide a match, unless the middle names say otherwise. */
export function nameMatches(person, typed) {
  return normalizePersonName(`${person.firstName} ${person.lastName}`) === normalizePersonName(`${typed.firstName} ${typed.lastName}`) && middleNamesAgree(person, typed);
}

// ---- Signing in by name, when several people here share it ----

// A full name, the day they started, an employee ID or a work email settles it alone. Anything else needs two answers that fit while there is more to
// ask, because coworkers have much in common. What is picked from a list is the whole list, never what these people have.
const FOLLOW_UP_QUESTIONS = [
  { field: 'middleName', text: 'What is your middle name or initial?', sure: true },
  { field: 'employeeId', text: 'What is your employee ID?', certain: true },
  { field: 'department', text: 'Which department do you work in?' },
  { field: 'jobType', text: 'What is your job type?' },
  { field: 'location', text: 'Which location do you work at?' },
  { field: 'startDate', text: 'What day did you start working here?', sure: true },
  { field: 'manager', text: 'Who do you report to?' },
  { field: 'email', text: 'What is your work email?', certain: true }
];
export const FOLLOW_UP_LABELS = { employeeId: 'Employee ID', email: 'Work email', department: 'Department', jobType: 'Job title', manager: 'Reports to', location: 'Location', middleName: 'Middle name', startDate: 'Start date' };

const words = (text) => normalizePersonName(text).split(' ').filter(Boolean);

/** A manager's name as somebody types it: "Dana" and "trainer, dana" both fit "Dana Trainer". */
function nameFits(recorded, typed) {
  const [a, b] = [words(recorded), words(typed)];
  if (!a.length || b.join('').length < 2) return false;
  return b.every((w) => a.includes(w)) || a.every((w) => b.includes(w));
}

/** "2024-03-04" and "2024-02-20" are less than a month apart. */
const daysApart = (a, b) => Math.abs(Date.parse(`${String(a).slice(0, 10)}T00:00:00Z`) - Date.parse(`${String(b).slice(0, 10)}T00:00:00Z`)) / 86400000;

const FITS = {
  employeeId: (value, answer) => employeeIdKey(value) === employeeIdKey(answer), email: (value, answer) => value.toLowerCase() === answer.toLowerCase(),
  middleName: (value, answer) => middleNamesAgree({ middleName: value }, { middleName: answer }), manager: nameFits, startDate: (value, answer) => daysApart(value, answer) === 0
};
const sameText = (value, answer) => normalizePersonName(value) === normalizePersonName(answer); // Picked from a list.

/** Only the answers to questions above, trimmed. '' is "I don't know". */
export function readFollowUpAnswers(answers) {
  return Object.fromEntries(FOLLOW_UP_QUESTIONS.filter(({ field }) => typeof answers?.[field] === 'string').map(({ field }) => [field, answers[field].trim().slice(0, 120)]));
}

/**
 * Finds out which of several people with the same name someone is, from what they typed so far.
 * people: [{ id, hrEmployeeId, systemId, emails: [], middleName, department, jobType, location, startDate, manager }]
 * Returns { question: { field, text } } while another answer could help, otherwise { id }. id is null unless the answers fit
 * exactly one person AND rule out everybody else. Somebody whose record is blank is never ruled out, and never chosen for it.
 * One person alone is taken at their word, unless they gave a middle name that is not theirs.
 */
export function identifyPerson(people, answers) {
  const standing = people.map((person) => ({ person, fits: 0, certain: false, out: false }));
  const known = (p, field) => (field === 'employeeId' ? [p.hrEmployeeId, p.systemId] : field === 'email' ? p.emails || [] : [p[field]]).filter(Boolean);
  const left = () => standing.filter((s) => !s.out);
  if (people.length === 1 && !(answers?.middleName && known(people[0], 'middleName').length && !FITS.middleName(people[0].middleName, answers.middleName))) return { id: people[0].id };
  for (const { field, text, certain, sure } of FOLLOW_UP_QUESTIONS) {
    if (!left().some((s) => known(s.person, field).length)) continue;
    const answer = answers?.[field];
    if (answer === undefined) return { question: { field, text } };
    if (!answer) continue;
    const fits = (s) => known(s.person, field).some((value) => (FITS[field] || sameText)(value, answer));
    // The exact day tells apart people who started around the same time. Somebody who is a few days off is not ruled out by that,
    // unless the day is somebody else's.
    const exact = field === 'startDate' && left().some(fits);
    for (const s of standing) {
      const values = known(s.person, field);
      if (field === 'startDate' && !exact && values.some((value) => daysApart(value, answer) <= 31)) continue;
      if (fits(s)) { s.fits += sure ? 2 : 1; s.certain ||= Boolean(certain); }
      // An ID from HR that nobody has entered here yet rules nobody out.
      else if (field === 'employeeId' ? s.person.hrEmployeeId : values.length) s.out = true;
    }
    const proven = standing.filter((s) => s.certain), rest = left();
    if (proven.length === 1 && !proven[0].out) return { id: proven[0].person.id };
    if (rest.length === 1 && !proven.length && rest[0].fits >= 2) return { id: rest[0].person.id };
    if (!rest.length) break; // The answers fit nobody here.
  }
  const [only, ...others] = left();
  return { id: only?.fits && !others.length ? only.person.id : null };
}

// ---- Is an entry from the HR system somebody who is already here? ----

/**
 * Compares an entry from HR with an employee here.
 * entry:  { firstName, middleName, lastName, email, employeeId, startDate }
 * record: { names: [current, ...former], emails: [], formerEmails: [], employeeId, idFrom: 'THIS' | 'OTHER' | '' (typed here),
 *           link: 'PLATFORM' (the HR system's own key, matched before) | 'KEY' (the same ID or email, matched before) | 'NAME' (listed by name only, matched before) | null,
 *           startDate, left, unconfirmed }
 * Returns { match: 'SAME', strength } when it is certain enough to use without asking, { match: 'ASK', reason } when a person has
 * to look at it, and { match: 'NO' }.
 *
 * The rule behind all of it: a name alone never proves anything, and an ID or email only does when it does not contradict the rest.
 */
export function compareEmployee(entry, record) {
  const same = (strength) => ({ match: 'SAME', strength }), ask = (reason) => ({ match: 'ASK', reason }), no = { match: 'NO' };
  const equal = (a, b) => Boolean(a) && Boolean(b) && normalizePersonName(a) === normalizePersonName(b);
  const fullName_ = record.names.some((name) => nameMatches(name, entry));
  // Part of the name: what is left after a marriage, or another legal change of name.
  const partName = fullName_ || record.names.some((name) => equal(name.firstName, entry.firstName) || equal(name.lastName, entry.lastName));
  const keptFirst = record.names.some(({ firstName }) => { const [a, b] = [firstName, entry.firstName].map(normalizePersonName); return a && b && (a === b || (Math.min(a.length, b.length) > 2 && (a.startsWith(b) || b.startsWith(a)))); });
  // Employee B Test and Employee C Test are two people, however much else they share.
  const otherMiddle = !fullName_ && !record.names.some((name) => middleNamesAgree(name, entry));
  const sameStart = Boolean(entry.startDate) && entry.startDate === record.startDate, otherStart = Boolean(entry.startDate && record.startDate) && !sameStart;
  const has = (list, email) => Boolean(email) && (list || []).some((e) => e && e.toLowerCase() === email.toLowerCase());
  const email = has(record.emails, entry.email) || (partName && has(record.formerEmails, entry.email));

  if (record.link === 'PLATFORM') return same(5);
  // Somebody who typed this name on a phone. Only a person can say who that was.
  if (record.unconfirmed) return fullName_ ? ask('SIGNED_IN') : no;

  const exactId = Boolean(entry.employeeId && record.employeeId) && entry.employeeId.trim().toLowerCase() === record.employeeId.trim().toLowerCase();
  const sameId = exactId || (Boolean(entry.employeeId && record.employeeId) && employeeIdKey(entry.employeeId) === employeeIdKey(record.employeeId));
  // Two HR systems number people differently, so an ID from another one is no contradiction.
  const otherId = Boolean(entry.employeeId && record.employeeId) && !sameId && record.idFrom !== 'OTHER';

  if (sameId) {
    if (email && (fullName_ || keptFirst || sameStart)) return same(4);
    if (fullName_ && !otherStart) return same(4);
    // The same HR system gave this person this ID and started them on this day: a new name and email are a change, not a stranger.
    if (exactId && record.idFrom === 'THIS' && !record.left && sameStart) return same(4);
    return record.idFrom === 'OTHER' && !partName ? no : ask('SAME_ID');
  }
  if (email) {
    // A different ID from the same HR system can be somebody new who was given this address. The start date settles it.
    if (otherId) return fullName_ && !otherStart && !record.left && (record.idFrom !== 'THIS' || sameStart) ? same(3) : ask('EMAIL_OTHER_ID');
    if (fullName_) return otherStart ? ask(record.left ? 'LEFT' : 'OTHER_START') : same(3);
    // A new last name under the same address, unless this list has an ID for them and left it out.
    if (keptFirst && !otherMiddle && !otherStart && !record.left && (sameStart || record.idFrom !== 'THIS')) return same(3);
    return ask('EMAIL_OTHER_NAME');
  }
  if (fullName_) {
    if (otherId) return ask('NAME_OTHER_ID');
    if (record.left) return ask('LEFT');
    // The very line they were matched to last time. If all it has is a name, only as long as this list never gave them an ID.
    if (sameStart || (!otherStart && (record.link === 'KEY' || (record.link === 'NAME' && !(record.employeeId && record.idFrom === 'THIS'))))) return same(2);
    return ask('NAME_ONLY');
  }
  // Name, email and ID are all new or missing, but somebody with this first name started that very day and is not on the list any more.
  if (sameStart && keptFirst && !otherMiddle && !otherId) return ask('SAME_START');
  return no;
}

/** Would making managerId the manager of personId put someone in charge of themselves, however many levels up? */
export function createsManagerLoop(personId, managerId, managerOf) {
  const seen = new Set();
  for (let current = managerId; current && !seen.has(current); current = managerOf.get(current)) {
    if (current === personId) return true;
    seen.add(current);
  }
  return false;
}
