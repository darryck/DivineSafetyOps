import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePersonName, tidyName, fullName, employeeIdOf, nameMatches, identifyPerson, readFollowUpAnswers, compareEmployee, employeeIdKey, createsManagerLoop } from '../src/employee-identity.js';
import { addRange, seenAmount, firstGap, visiblePart } from '../public/training-player.js';
import { mergeViewRanges, viewedPercent, isFullyViewed } from '../src/training-quiz.js';

const person = (over = {}) => ({ id: 'a', firstName: 'Maria', middleName: 'Elena', lastName: 'Lopez', jobType: 'Welder', location: 'Main', department: 'Fabrication', manager: 'Dana Trainer', startDate: '2024-03-04', hrEmployeeId: 'HR-4410', ...over });

test('employee ids: the HR id is used when there is one, ours otherwise', () => {
  assert.equal(employeeIdOf({ hrEmployeeId: 'HR-778', employeeNumber: 12 }), 'HR-778');
  assert.equal(employeeIdOf({ hrEmployeeId: null, employeeNumber: 12 }), 'SO-00012');
  assert.equal(employeeIdOf({}), '');
});

test('names match however they are typed, and a middle name only narrows', () => {
  assert.equal(normalizePersonName('  JOSÉ   garcía-López '), normalizePersonName('Jose Garcia Lopez'));
  assert.equal(fullName({ firstName: ' Ana ', middleName: '', lastName: 'Flores' }), 'Ana Flores');
  assert.deepEqual(['maria', 'LOPEZ', 'McDonald', "O'BRIEN", 'josé garcía', 'de la Cruz'].map(tidyName), ['Maria', 'Lopez', 'McDonald', "O'Brien", 'José García', 'de la Cruz']);
  const maria = person();
  assert.ok(nameMatches(maria, { firstName: 'maria', lastName: 'LOPEZ' }));
  assert.ok(nameMatches(maria, { firstName: 'Maria', middleName: 'E.', lastName: 'Lopez' }));
  assert.ok(!nameMatches(maria, { firstName: 'Maria', middleName: 'Sofia', lastName: 'Lopez' }));
  assert.ok(!nameMatches(maria, { firstName: 'Marie', lastName: 'Lopez' }));
});

const signer = (over = {}) => ({ id: 'a', hrEmployeeId: 'HR-4410', systemId: 'SO-00001', emails: ['maria@example.com'], department: 'Fabrication', jobType: 'Press operator', manager: 'Dana Trainer', location: 'Main', middleName: '', startDate: '2024-03-04', ...over });
const none = { middleName: '', employeeId: '', department: '', jobType: '', location: '', startDate: '', manager: '', email: '' };

test('people who share a name are asked questions that give nothing away', () => {
  const two = [signer(), signer({ id: 'b', hrEmployeeId: 'HR-9981', systemId: 'SO-00002', emails: [], department: 'Office', jobType: 'Clerk' })];
  assert.deepEqual(identifyPerson(two, {}), { question: { field: 'employeeId', text: 'What is your employee ID?' } }, 'nobody has a middle name on record, so it is not asked');
  assert.equal(identifyPerson([signer({ middleName: 'Ann' }), two[1]], {}).question.field, 'middleName');
  // Whatever is asked, nothing recorded about anybody is in it.
  const recorded = /HR-|SO-0|maria@|Fabrication|Office|Press|Clerk|Dana|Main|2024/, answers = {};
  for (let r = identifyPerson(two, answers); r.question; r = identifyPerson(two, answers)) { assert.ok(!recorded.test(JSON.stringify(r)), JSON.stringify(r)); answers[r.question.field] = ''; }
  assert.deepEqual(Object.keys(answers), ['employeeId', 'department', 'jobType', 'location', 'startDate', 'manager', 'email']);
  assert.deepEqual(identifyPerson(two, { employeeId: ' hr-9981 ' }), { id: 'b' }, 'an employee ID is enough');
  assert.deepEqual(identifyPerson(two, { employeeId: 'SO-00001' }), { id: 'a' }, 'and so is the one from this app');
  assert.equal(identifyPerson(two, { employeeId: '', department: 'Fabrication' }).question.field, 'jobType', 'one thing in common is not, while there is more to ask');
  assert.deepEqual(identifyPerson(two, { employeeId: '', department: 'Fabrication', jobType: 'Press operator' }), { id: 'a' });
  assert.deepEqual(identifyPerson(two, { ...none, department: 'Fabrication' }), { id: 'a' }, 'when there is nothing left to ask, it is');
  assert.deepEqual(identifyPerson(two, { employeeId: '', department: 'Shipping', jobType: 'Driver' }), { id: null }, 'neither of them');
  assert.deepEqual(readFollowUpAnswers({ employeeId: ' 7 ', department: '', role: 'OWNER', jobType: 4, startDate: '2024-03-04' }), { employeeId: '7', department: '', startDate: '2024-03-04' });
});

test('a middle name settles it, whether the initial or all of it is on record', () => {
  const three = [signer({ middleName: 'B' }), signer({ id: 'b', middleName: 'Carla' }), signer({ id: 'c', middleName: 'Dee' })], by = (middleName, people = three) => identifyPerson(people, { middleName });
  for (const typed of ['B', 'b.', 'Bernadette', 'BELLA']) assert.deepEqual(by(typed), { id: 'a' }, typed);
  for (const typed of ['c', 'Carla']) assert.deepEqual(by(typed), { id: 'b' }, typed);
  assert.deepEqual(by('Cora'), { id: null });
  assert.deepEqual(by('X'), { id: null });
  assert.equal(by('b', [three[0], signer({ id: 'd', middleName: 'Bea' })]).question.field, 'employeeId', 'two people it fits');
  assert.equal(by('b', [three[0], signer({ id: 'd' })]).question.field, 'employeeId', 'somebody without one on record could have the same');
  // One person with the name is taken at their word, unless they say another middle name.
  assert.deepEqual([identifyPerson([three[0]], {}), by('Bo', [three[0]]), by('X', [signer()])], [{ id: 'a' }, { id: 'a' }, { id: 'a' }]);
  assert.deepEqual(by('X', [three[0]]), { id: null });
});

test('the full start date tells apart people who started around the same time', () => {
  const people = [signer({ startDate: '2026-12-16' }), signer({ id: 'b', startDate: '2026-12-17' }), signer({ id: 'c', startDate: '2024-01-08' })], on = (startDate) => identifyPerson(people, { ...none, startDate });
  assert.deepEqual(['2026-12-16', '2026-12-17', '2024-01-08'].map((day) => on(day).id), ['a', 'b', 'c']);
  assert.deepEqual([on('2026-12-18'), on('2026-12'), on('soon')], [{ id: null }, { id: null }, { id: null }], 'close to two of them, or no date at all');
  // Somebody with nothing on record about it could have started that day as well.
  assert.deepEqual(identifyPerson([people[0], signer({ id: 'd', startDate: '' })], { ...none, startDate: '2026-12-16' }), { id: null });
});

test('a person whose record is blank is never signed in by elimination', () => {
  const blank = signer({ id: 'b', hrEmployeeId: '', systemId: 'SO-00002', emails: [], department: '', jobType: '', manager: '', location: '', startDate: '' });
  const everything = (answers) => identifyPerson([signer(), blank], { ...none, ...answers });
  assert.deepEqual(everything({ department: 'Shipping', jobType: 'Driver' }), { id: null });
  assert.deepEqual(everything({}), { id: null });
  assert.deepEqual(everything({ department: 'Fabrication', jobType: 'Press operator' }), { id: null }, 'the blank one could be a press operator too');
  assert.deepEqual(everything({ email: 'MARIA@example.com' }), { id: 'a' });
  assert.deepEqual(identifyPerson([signer(), blank], { employeeId: 'HR-4410' }), { id: 'a' });
  assert.deepEqual(everything({ employeeId: 'HR-1' }), { id: null }, 'an unknown ID rules out the one with another ID, and proves nothing about the blank one');
  const twins = [signer(), signer({ id: 'b', hrEmployeeId: 'HR-2', systemId: 'SO-00002', emails: [] })];
  assert.deepEqual(identifyPerson(twins, { ...none, department: 'Fabrication', jobType: 'Press operator', manager: 'Dana', location: 'Main', startDate: '2024-03-04' }), { id: null }, 'the same in every way');
  assert.deepEqual(identifyPerson([], {}), { id: null });
});

// One employee as this app knows them, and what the HR system says. Every line is a situation that happens.
const known = (over = {}) => ({ names: [{ firstName: 'Maria', middleName: '', lastName: 'Lopez' }], emails: ['maria.lopez@x.com'], formerEmails: [], employeeId: '1042', idFrom: 'THIS', link: null, startDate: '2020-03-02', left: false, unconfirmed: false, ...over });
const hr = (over = {}) => ({ firstName: 'Maria', middleName: '', lastName: 'Lopez', email: 'maria.lopez@x.com', employeeId: '1042', startDate: '2020-03-02', ...over });
const outcome = (entry, record) => { const r = compareEmployee(hr(entry), known(record)); return r.match === 'SAME' ? `SAME ${r.strength}` : r.match === 'ASK' ? r.reason : 'NO'; };

test('an HR entry is matched only when it is certain: the situations', () => {
  const cases = [
    // what happened, entry, record, outcome
    ['nothing changed', {}, {}, 'SAME 4'],
    ['new email', { email: 'maria@new.com' }, {}, 'SAME 4'],
    ['new last name', { lastName: 'Smith', startDate: '' }, {}, 'SAME 4'],
    ['new last name and new email, same ID and start date', { lastName: 'Smith', email: 'maria.smith@x.com' }, {}, 'SAME 4'],
    ['new last name and new email, and no start date to go by', { lastName: 'Smith', email: 'maria.smith@x.com', startDate: '' }, {}, 'SAME_ID'],
    ['new first name, same ID and email', { firstName: 'Mario', startDate: '' }, {}, 'SAME_ID'],
    ['a corrected start date', { startDate: '2020-03-09' }, {}, 'SAME 4'],
    ['ID given to a namesake who started later', { email: 'maria2@x.com', startDate: '2026-01-05' }, {}, 'SAME_ID'],
    ['whole name and email changed, same ID and start date', { firstName: 'Mario', lastName: 'Reyes', email: 'mario@x.com' }, {}, 'SAME 4'],
    ['whole name and email changed, only the ID is left', { firstName: 'Chris', lastName: 'Reyes', email: 'chris@x.com', startDate: '' }, {}, 'SAME_ID'],
    ['new last name and email, but the ID was typed here', { lastName: 'Smith', email: 'maria.smith@x.com' }, { idFrom: '' }, 'SAME_ID'],
    ['new last name and email, ID from this system, other start date', { lastName: 'Smith', email: 'maria.smith@x.com', startDate: '2026-01-05' }, {}, 'SAME_ID'],
    ['ID given to somebody new after she left', { firstName: 'Bo', lastName: 'Reed', email: 'bo@x.com', startDate: '2026-01-05' }, { left: true }, 'SAME_ID'],
    ['ID typed here for the wrong person', { firstName: 'Bo', lastName: 'Reed', email: 'bo@x.com', startDate: '' }, { idFrom: '' }, 'SAME_ID'],
    ['Excel dropped the zeros', { employeeId: '42' }, { employeeId: '0042' }, 'SAME 4'],
    ['zeros dropped and somebody else', { employeeId: '42', firstName: 'Bo', lastName: 'Reed', email: '', startDate: '' }, { employeeId: '0042' }, 'SAME_ID'],
    // two people with one name
    ['namesake with an ID and email of her own', { employeeId: '2001', email: 'maria.lopez2@x.com', startDate: '2026-01-05' }, {}, 'NAME_OTHER_ID'],
    ['namesake, ID only', { employeeId: '2001', email: '', startDate: '' }, {}, 'NAME_OTHER_ID'],
    ['same name, nothing else to go by', { employeeId: '', email: '', startDate: '' }, {}, 'NAME_ONLY'],
    ['same name, first sync, added here by hand', { startDate: '' }, { employeeId: '', idFrom: '', emails: [], startDate: '' }, 'NAME_ONLY'],
    ['same name and start date, added here by hand', {}, { employeeId: '', idFrom: '', emails: [] }, 'SAME 2'],
    ['same name, other middle name', { middleName: 'Beth', employeeId: '', email: '', startDate: '' }, { names: [{ firstName: 'Maria', middleName: 'Anna', lastName: 'Lopez' }] }, 'NO'],
    ['namesake after the first one left', { employeeId: '', email: '', startDate: '' }, { left: true }, 'LEFT'],
    ['typed on a phone at sign-in', { employeeId: '' }, { employeeId: '', idFrom: '', emails: [], unconfirmed: true }, 'SIGNED_IN'],
    ['typed on a phone, different name', { lastName: 'Smith' }, { employeeId: '', idFrom: '', unconfirmed: true }, 'NO'],
    // email
    ['matched by email', { employeeId: '' }, { startDate: '' }, 'SAME 3'],
    ['email and a new last name', { employeeId: '', lastName: 'Smith' }, {}, 'SAME 3'],
    ['email and a new last name, and the ID went missing', { employeeId: '', lastName: 'Smith', startDate: '' }, {}, 'EMAIL_OTHER_NAME'],
    ['email and a new last name, no IDs here', { employeeId: '', lastName: 'Smith', startDate: '' }, { employeeId: '', idFrom: '' }, 'SAME 3'],
    ['same name and email, other start date', { employeeId: '', startDate: '2026-01-05' }, {}, 'OTHER_START'],
    ['mailbox passed on to somebody else', { employeeId: '', firstName: 'Bo', lastName: 'Reed', startDate: '2026-01-05' }, {}, 'EMAIL_OTHER_NAME'],
    ['mailbox passed on, with an ID of his own', { employeeId: '2001', firstName: 'Bo', lastName: 'Reed', startDate: '2026-01-05' }, {}, 'EMAIL_OTHER_ID'],
    ['new numbering, and the start date agrees', { employeeId: 'N-77' }, {}, 'SAME 3'],
    ['another ID under the same name and email, no start date', { employeeId: '2001', startDate: '' }, {}, 'EMAIL_OTHER_ID'],
    ['the ID typed here was wrong', { employeeId: '1043', startDate: '' }, { idFrom: '' }, 'SAME 3'],
    ['same name and email, other ID and start date', { employeeId: '2001', startDate: '2026-01-05' }, {}, 'EMAIL_OTHER_ID'],
    ['same name and email as somebody who left', { employeeId: '', startDate: '2026-01-05' }, { left: true }, 'LEFT'],
    // names and addresses someone had before
    ['HR still has the old name', { employeeId: '', email: '' }, { names: [{ firstName: 'Maria', lastName: 'Smith' }, { firstName: 'Maria', lastName: 'Lopez' }] }, 'SAME 2'],
    ['HR still has the old email', { employeeId: '', startDate: '' }, { emails: ['maria.smith@x.com'], formerEmails: ['maria.lopez@x.com'] }, 'SAME 3'],
    ['an old email that went to a stranger', { employeeId: '2001', firstName: 'Bo', lastName: 'Reed' }, { emails: ['maria.smith@x.com'], formerEmails: ['maria.lopez@x.com'] }, 'NO'],
    // two HR systems
    ['another system numbers her differently', { employeeId: 'E-9' }, { idFrom: 'OTHER' }, 'SAME 3'],
    ['another system has a 1042 of its own', { firstName: 'Bo', lastName: 'Reed', email: 'bo@x.com', startDate: '' }, { idFrom: 'OTHER' }, 'NO'],
    ['the platform\'s own key, everything else new', { firstName: 'Chris', lastName: 'Reyes', email: '', employeeId: '9' }, { link: 'PLATFORM' }, 'SAME 5'],
    ['listed by name only, matched before', { employeeId: '', email: '', startDate: '' }, { link: 'NAME', employeeId: '', idFrom: '' }, 'SAME 2'],
    ['the same line as last time, with an address two people share', { employeeId: '', email: '', startDate: '' }, { link: 'KEY' }, 'SAME 2'],
    ['listed by name only for once, although the list knows an ID', { employeeId: '', email: '', startDate: '' }, { link: 'NAME' }, 'NAME_ONLY'],
    ['listed by name only, matched before, other start date', { employeeId: '', email: '', startDate: '2026-01-05' }, { link: 'NAME' }, 'NAME_ONLY'],
    ['everything new but the first name and start date', { employeeId: '', lastName: 'Smith', email: 'maria.smith@x.com' }, {}, 'SAME_START'],
    ['hired on the same day, with an ID of her own', { employeeId: '2001', lastName: 'Smith', email: 'maria.smith@x.com' }, {}, 'NO'],
    ['a stranger', { firstName: 'Bo', lastName: 'Reed', email: 'bo@x.com', employeeId: '7' }, {}, 'NO']
  ];
  for (const [what, entry, record, expected] of cases) assert.equal(outcome(entry, record), expected, what);
});

test('a name alone never matches anybody, whatever else is missing', () => {
  for (const idFrom of ['THIS', 'OTHER', '']) for (const employeeId of ['', '1042']) for (const left of [true, false]) for (const email of ['', 'other@x.com']) {
    const r = compareEmployee(hr({ employeeId: '2001', email, startDate: '' }), known({ idFrom, employeeId, left, startDate: '' }));
    assert.notEqual(r.match, 'SAME', JSON.stringify({ idFrom, employeeId, left, email }));
  }
  assert.deepEqual(['0042', '42', ' hr-7 ', 'HR 7', '000', ''].map(employeeIdKey), ['42', '42', 'hr-7', 'hr7', '0', '']);
});

test('nobody can end up reporting to themselves', () => {
  const managerOf = new Map([['b', 'a'], ['c', 'b']]);
  assert.ok(createsManagerLoop('a', 'a', managerOf));
  assert.ok(createsManagerLoop('a', 'c', managerOf));
  assert.ok(!createsManagerLoop('c', 'a', managerOf));
  assert.ok(!createsManagerLoop('z', 'c', new Map([['c', 'd'], ['d', 'c']])), 'an old loop elsewhere does not hang the check');
});

test('what someone has seen is added up without double counting, and skipping does not count', () => {
  assert.deepEqual(mergeViewRanges([[0.5, 0.7], [0, 0.2], [0.1, 0.5]], 1), [[0, 0.7]]);
  assert.deepEqual(mergeViewRanges([[-3, 0.1], [0.9, 9], ['x', 1], [0.4, 0.3], null], 1), [[0, 0.1], [0.9, 1]]);
  assert.equal(viewedPercent([[0, 0.1], [0.9, 1]], 1), 20);
  assert.ok(!isFullyViewed([[0, 0.1], [0.9, 1]], 1, false), 'jumping to the end is not reading it');
  assert.ok(isFullyViewed([[0, 0.99]], 1, false));
  assert.ok(!isFullyViewed([[0, 100], [590, 600]], 600, true), 'dragging a video to the end is not watching it');
  assert.ok(isFullyViewed([[0, 598.4]], 600, true));
  assert.ok(!isFullyViewed([], 0, true));
});

test('the training window measures what was on screen, page by page, and finds what was skipped', () => {
  const pages = [0, 1, 2, 3].map((i) => ({ top: i * 110 - 50, bottom: i * 110 + 50 })); // Four pages of 100 with gaps of 10, scrolled by 50.
  assert.deepEqual(visiblePart(pages, 0, 110), [0.125, 0.375], 'half of page one and half of page two');
  assert.deepEqual(visiblePart(pages, -50, 400), [0, 1]);
  assert.equal(visiblePart(pages, 52, 58), null, 'only the gap between pages is visible');
  assert.equal(visiblePart([{ top: 0, bottom: 0 }], 0, 100), null, 'nothing is drawn yet');
  let seen = addRange([], [0, 0.2]);
  seen = addRange(seen, [0.6, 1]);
  assert.deepEqual([seen, Math.round(seenAmount(seen) * 100), firstGap(seen, 1)], [[[0, 0.2], [0.6, 1]], 60, 0.2]);
  seen = addRange(seen, [0.15, 0.6]);
  assert.deepEqual([seen, firstGap(seen, 1)], [[[0, 1]], null]);
  assert.deepEqual(addRange(seen, [0.5, 0.4]), seen, 'a backwards range is ignored');
  assert.equal(firstGap([[0, 10]], Infinity, 1.5), 10, 'a video resumes where it was left');
});
