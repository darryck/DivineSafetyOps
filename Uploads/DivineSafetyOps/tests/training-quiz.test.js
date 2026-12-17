import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeQuizQuestions, quizProblems, questionsForTaker, normalizeQuizAnswers, unansweredQuestions, gradeQuiz, trainingProgress, buildTrainingPath, combinedQuizScore, groupIncludesPerson, parseByteRange } from '../src/training-quiz.js';
import { normalizePersonName } from '../src/employee-identity.js';

const single = (correct = 0, options = ['A', 'B', 'C']) => ({ type: 'SINGLE', prompt: 'Pick one', options, correct: [correct], explanation: 'why' });
const multiple = { type: 'MULTIPLE', prompt: 'Pick all', options: ['A', 'B', 'C'], correct: [0, 2], explanation: '' };

test('each question is one point, with partial credit for a select-all that has no wrong answer in it', () => {
  const questions = [single(1), multiple, single(0), single(2), single(0)];
  assert.deepEqual(gradeQuiz(questions, [[1], [0, 2], [0], [2], [0]], 100), { credits: [1, 1, 1, 1, 1], correctCount: 5, questionCount: 5, score: 100, passed: true });
  assert.deepEqual(gradeQuiz(questions, [[1], [0], [0], [2], [0]], 90), { credits: [1, 0.5, 1, 1, 1], correctCount: 4.5, questionCount: 5, score: 90, passed: true }, 'one of two right answers is half a point');
  for (const chosen of [[0, 1], [0, 1, 2], [1], []]) assert.equal(gradeQuiz(questions, [[1], chosen, [0], [2], [0]], 80).credits[1], 0, `${JSON.stringify(chosen)}: a wrong answer, or none, earns nothing`);
  const thirds = { ...multiple, options: ['A', 'B', 'C', 'D'], correct: [0, 1, 2] };
  assert.deepEqual((({ correctCount, score }) => [correctCount, score])(gradeQuiz([thirds, thirds, thirds], [[0], [0], [0]], 50)), [1, 33], 'thirds are rounded down only once, at the end');
  assert.equal(gradeQuiz([thirds], [[0, 1]], 67).passed, false);
  assert.equal(gradeQuiz([thirds, thirds, thirds], [[0, 1], [0, 1], [0, 1, 2]], 77).score, 77);
});

test('quiz scores round down so a near miss never displays or passes as the pass mark', () => {
  const questions = Array.from({ length: 3 }, () => single(0));
  const twoOfThree = gradeQuiz(questions, [[0], [0], [1]], 67);
  assert.equal(twoOfThree.score, 66);
  assert.equal(twoOfThree.passed, false);
  assert.equal(gradeQuiz([], [], 1).passed, false, 'an empty quiz can never be passed');
});

test('malformed answers are treated as unanswered, never as correct', () => {
  const questions = [single(0), multiple];
  assert.deepEqual(normalizeQuizAnswers(questions, [[0, 1], ['0', 2.5, -1, 99]]), [[], []]);
  assert.deepEqual(normalizeQuizAnswers(questions, 'nonsense'), [[], []]);
  assert.deepEqual(normalizeQuizAnswers(questions, [[0], [2, 0, 2]]), [[0], [0, 2]]);
  assert.deepEqual(unansweredQuestions([[0], []]), [2]);
});

test('questions sent to a test-taker never carry the answer key', () => {
  const sent = JSON.stringify(questionsForTaker([single(1), multiple]));
  assert.ok(!sent.includes('correct') && !sent.includes('explanation') && !sent.includes('why'));
});

test('incomplete quizzes can be drafted but every problem is reported before publishing', () => {
  assert.deepEqual(quizProblems([]), ['Add at least one question.']);
  const draft = normalizeQuizQuestions([{ type: 'SINGLE', prompt: ' ', options: ['Same', 'same', ''], correct: [0, 1, 9] }, { type: 'TRUE_FALSE', prompt: 'Is it?', options: ['x'], correct: [1] }]);
  assert.deepEqual(draft[1].options, ['True', 'False']);
  const problems = quizProblems(draft).join(' ');
  for (const expected of ['enter the question text', 'blank answer', 'two answers are the same', 'exactly one correct answer']) assert.ok(problems.includes(expected), expected);
  assert.ok(!problems.includes('Question 2'));
});

const doc = (id, sortOrder, more = {}) => ({ id, sortOrder, required: true, materialType: 'TRAINING_DOCUMENT', revisionNumber: 1, requiredRevisionNumber: 1, ...more });
const quiz = (id, sortOrder, more = {}) => ({ id, sortOrder, quizId: `${id}-v1`, passingScore: 80, maxAttempts: null, ...more });
const reviewed = (materialId, revisionNumber = 1) => ({ materialId, revisionNumber, openedAt: 'x', reviewedAt: 'y' });
const pass = (courseQuizId, quizId = `${courseQuizId}-v1`, passed = true) => ({ courseQuizId, quizId, status: 'SUBMITTED', score: passed ? 90 : 10, passed });

test('the training path unlocks one step at a time and optional material never blocks', () => {
  const content = { materials: [doc('d2', 3), doc('d1', 1), doc('guide', 2, { materialType: 'INSTRUCTOR_GUIDE', required: false }), doc('opt', 5, { required: false })], quizzes: [quiz('q1', 2.5), quiz('final', 9)] };
  const unlocked = (activity) => buildTrainingPath({ ...content, ...activity }).items.filter((i) => i.unlocked && !i.done).map((i) => i.id);
  assert.deepEqual(buildTrainingPath(content).items.map((i) => i.id), ['d1', 'guide', 'q1', 'd2', 'opt', 'final']);
  assert.deepEqual(unlocked({}), ['d1']);
  assert.deepEqual(unlocked({ reviews: [reviewed('d1')] }), ['guide', 'q1']);
  assert.deepEqual(unlocked({ reviews: [reviewed('d1')], attempts: [pass('q1')] }), ['guide', 'd2']);
  assert.deepEqual(unlocked({ reviews: [reviewed('d1'), reviewed('d2')], attempts: [pass('q1')] }), ['guide', 'opt', 'final']);
  const complete = buildTrainingPath({ ...content, reviews: [reviewed('d1'), reviewed('d2')], attempts: [pass('q1'), pass('final')] });
  assert.deepEqual([complete.next, complete.done, complete.total], [null, 4, 4]);
});

test('only the current revision counts until training is finished, and attempt limits restart with a new quiz version', () => {
  const at = (revision) => buildTrainingPath({ materials: [doc('d', 1, { revisionNumber: revision })], reviews: [reviewed('d', 2)] }).items[0].done;
  assert.deepEqual([at(2), at(3)], [true, false]);
  const limited = (quizId, extra) => buildTrainingPath({ quizzes: [quiz('q', 1, { quizId, maxAttempts: 1 })], attempts: [pass('q', 'v1', false)], extraAttempts: { q: extra } }).items[0].attemptsLeft;
  assert.deepEqual([limited('v1', 0), limited('v1', 1), limited('v2', 0)], [0, 1, 1]);
});

test('progress counts each step plus sign-off', () => {
  const path = buildTrainingPath({ materials: [doc('a', 1), doc('b', 2)], quizzes: [quiz('q', 3)], reviews: [reviewed('a')] });
  assert.equal(trainingProgress('IN_PROGRESS', path).percent, 25);
  assert.equal(trainingProgress('COMPLETED', path).percent, 100);
  assert.equal(trainingProgress('ASSIGNED', undefined).percent, 0);
  assert.equal(combinedQuizScore([{ correctCount: 3, questionCount: 3 }, { correctCount: 3, questionCount: 6 }]), 66);
  assert.equal(combinedQuizScore([]), null);
});

test('a quiz that belongs to a file comes straight after it, whatever order it was added in', () => {
  const content = { materials: [doc('d1', 5), doc('d2', 1)], quizzes: [quiz('final', 9), quiz('q1', 2, { materialId: 'd1' }), quiz('q2', 20, { materialId: 'd2' }), quiz('orphan', 3, { materialId: 'gone' })] };
  assert.deepEqual(buildTrainingPath(content).items.map((i) => i.id), ['d2', 'q2', 'orphan', 'd1', 'q1', 'final']);
});

test('who must take a training: every filled-in condition must match, any one value within it is enough', () => {
  const person = { role: 'EMPLOYEE', jobTypeId: 'op', primaryFacilityId: 'north', grantedFacilityIds: null, equipmentIds: ['press'], hazards: ['noise'] };
  const match = (group, who = {}) => groupIncludesPerson({ roles: [], jobTypeIds: [], facilityIds: [], equipmentIds: [], equipmentMatch: 'ANY', hazards: [], ...group }, { ...person, ...who });
  assert.ok(!match({}), 'a group that names nobody covers nobody');
  assert.ok(match({ jobTypeIds: ['clerk', 'op'], facilityIds: ['north', 'south'], equipmentIds: ['press', 'forklift'] }));
  assert.ok(!match({ jobTypeIds: ['clerk'], facilityIds: ['north'] }));
  assert.ok(!match({ equipmentIds: ['press', 'forklift'], equipmentMatch: 'ALL' }));
  assert.ok(!match({ facilityIds: ['south'] }), 'access to every site is not the same as working there');
  assert.ok(match({ facilityIds: ['south'] }, { primaryFacilityId: null, grantedFacilityIds: ['south'] }));
  assert.ok(!match({ facilityIds: ['south'] }, { primaryFacilityId: null, grantedFacilityIds: null }), 'an owner with no location set does not work everywhere');
  assert.ok(!match({ jobTypeIds: ['op'] }, { jobTypeId: null }));
});

test('typed names match however they are capitalized, spaced or accented', () => {
  assert.equal(normalizePersonName('  JOSÉ   garcía-López '), normalizePersonName('Jose Garcia Lopez'));
  assert.equal(normalizePersonName("O'Brien"), normalizePersonName('O Brien'));
  assert.notEqual(normalizePersonName('Ana Flores'), normalizePersonName('Ana Flor'));
  assert.equal(normalizePersonName('Нина Петрова'), 'нина петрова', 'names in other alphabets survive');
});

test('byte ranges are parsed the way video players send them', () => {
  assert.deepEqual(parseByteRange('bytes=0-', 100), { start: 0, end: 99 });
  assert.deepEqual(parseByteRange('bytes=10-500', 100), { start: 10, end: 99 });
  assert.deepEqual(parseByteRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.equal(parseByteRange('bytes=100-', 100), false);
  assert.equal(parseByteRange('bytes=9-3', 100), false);
  for (const header of [null, '', 'items=0-1', 'bytes=-', 'bytes=0-1,5-6']) assert.equal(parseByteRange(header, 100), null);
});
