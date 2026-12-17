// Quiz and training-progress rules with no database or HTTP dependencies.
//
// Question (as stored):  { type, prompt, options: [text], correct: [option index], explanation }
// Answers (as stored):   one array of chosen option indexes per question, in question order.

export const QUIZ_QUESTION_TYPES = new Set(['SINGLE', 'MULTIPLE', 'TRUE_FALSE']);
export const MAX_QUIZ_QUESTIONS = 100;
export const MAX_QUIZ_OPTIONS = 8;

/** An instructor guide that employees are not required to finish is for trainers only, so employees never see it. */
export const isTrainerOnly = (material) => material.materialType === 'INSTRUCTOR_GUIDE' && !material.required;

const text = (value, max) => String(value ?? '').trim().slice(0, max);

/** Coerces editor input into the stored shape. Incomplete questions are kept so drafts can be saved. */
export function normalizeQuizQuestions(input) {
  if (!Array.isArray(input)) return [];
  return input.map((raw) => {
    const question = raw && typeof raw === 'object' ? raw : {};
    const type = QUIZ_QUESTION_TYPES.has(question.type) ? question.type : 'SINGLE';
    const options = type === 'TRUE_FALSE'
      ? ['True', 'False']
      : (Array.isArray(question.options) ? question.options : []).map((option) => text(option, 500));
    const correct = [...new Set((Array.isArray(question.correct) ? question.correct : [])
      .filter((index) => Number.isInteger(index) && index >= 0 && index < options.length))].sort((a, b) => a - b);
    return { type, prompt: text(question.prompt, 2000), options, correct, explanation: text(question.explanation, 2000) };
  });
}

/** Everything that must be fixed before the quiz can be published. Empty means publishable. */
export function quizProblems(questions) {
  if (!questions.length) return ['Add at least one question.'];
  const problems = [];
  if (questions.length > MAX_QUIZ_QUESTIONS) problems.push(`A quiz can have at most ${MAX_QUIZ_QUESTIONS} questions.`);
  questions.forEach((question, i) => {
    const label = `Question ${i + 1}`;
    if (!question.prompt) problems.push(`${label}: enter the question text.`);
    if (question.options.length < 2) problems.push(`${label}: add at least two answers.`);
    else if (question.options.length > MAX_QUIZ_OPTIONS) problems.push(`${label}: use at most ${MAX_QUIZ_OPTIONS} answers.`);
    if (question.options.some((option) => !option)) problems.push(`${label}: fill in or remove the blank answer.`);
    const filled = question.options.filter(Boolean).map((option) => option.toLowerCase());
    if (new Set(filled).size !== filled.length) problems.push(`${label}: two answers are the same.`);
    if (!question.correct.length) problems.push(`${label}: mark the correct answer.`);
    else if (question.type !== 'MULTIPLE' && question.correct.length !== 1) problems.push(`${label}: mark exactly one correct answer.`);
  });
  return problems;
}

/** Questions as shown to someone taking the quiz: no correct answers, no explanations. */
export function questionsForTaker(questions) {
  return questions.map(({ type, prompt, options }) => ({ type, prompt, options }));
}

/** One sorted, valid index list per question; anything malformed becomes "not answered". */
export function normalizeQuizAnswers(questions, answers) {
  const given = Array.isArray(answers) ? answers : [];
  return questions.map((question, i) => {
    const chosen = [...new Set((Array.isArray(given[i]) ? given[i] : [])
      .filter((index) => Number.isInteger(index) && index >= 0 && index < question.options.length))].sort((a, b) => a - b);
    return question.type === 'MULTIPLE' || chosen.length <= 1 ? chosen : [];
  });
}

export function unansweredQuestions(answers) {
  return answers.flatMap((chosen, i) => (chosen.length ? [] : [i + 1]));
}

/**
 * Each question is worth one point. A "select all" question gives part of it for each right answer chosen, and nothing
 * as soon as a wrong one is chosen too.
 * The score is rounded DOWN so a displayed score can never reach the pass mark unless the real one did.
 */
export function gradeQuiz(questions, answers, passingScore) {
  const credits = questions.map((question, i) => {
    const chosen = answers[i] || [];
    return question.correct.length && chosen.every((index) => question.correct.includes(index)) ? chosen.length / question.correct.length : 0;
  });
  const points = credits.reduce((sum, credit) => sum + credit, 0);
  const score = questions.length ? Math.floor((points * 100) / questions.length + 1e-9) : 0;
  return { credits, correctCount: Math.round(points * 100) / 100, questionCount: questions.length, score, passed: questions.length > 0 && score >= Number(passingScore) };
}

/** Files and stand-alone quizzes in their saved order, with each file's own quizzes straight after it. */
export function orderTrainingContent(materials, quizzes) {
  const ids = new Set(materials.map((m) => m.id));
  const byOrder = (a, b) => a.sortOrder - b.sortOrder || (a.kind === 'MATERIAL' ? -1 : 1);
  const attached = (id) => quizzes.filter((q) => q.materialId === id).sort(byOrder);
  return [...materials, ...quizzes.filter((q) => !ids.has(q.materialId))].sort(byOrder).flatMap((item) => (item.kind === 'MATERIAL' ? [item, ...attached(item.id)] : [item]));
}

/**
 * Turns a course's ordered content and one person's activity into the path they follow.
 * Required material and quizzes are steps: each stays locked until every earlier step is done.
 * Optional material never blocks anything. A quiz that belongs to a file comes right after that file.
 *
 * materials: [{ id, sortOrder, required, materialType, revisionNumber }]
 * quizzes:   [{ id, sortOrder, materialId, quizId, passingScore, maxAttempts }]   (published quizzes only; materialId null = stands alone)
 * reviews:   [{ materialId, revisionNumber, openedAt, reviewedAt }]
 * attempts:  [{ courseQuizId, quizId, status, score, passed }]   (passed: when it was graded; what counts is the passing score now)
 * extraAttempts: { [courseQuizId]: number }
 * open: false once the training has been submitted
 */
export function buildTrainingPath({ materials = [], quizzes = [], reviews = [], attempts = [], extraAttempts = {}, open = true }) {
  const items = orderTrainingContent(materials.map((m) => ({ kind: 'MATERIAL', ...m })), quizzes.map((q) => ({ kind: 'QUIZ', ...q })));
  let unlocked = true;
  const steps = items.map((item) => {
    if (item.kind === 'MATERIAL') {
      // Until the training is finished only the current revision is shown, so only that one counts.
      const seen = reviews.find((r) => r.materialId === item.id && r.revisionNumber === item.revisionNumber);
      const step = Boolean(item.required);
      const result = { ...item, step, unlocked, done: Boolean(seen?.reviewedAt), openedAt: seen?.openedAt || null, reviewedAt: seen?.reviewedAt || null, viewedPercent: seen?.reviewedAt ? 100 : seen ? viewedPercent(seen.viewed || [], seen.viewTotal || 1) : 0 };
      if (step && !result.done) unlocked = false;
      return result;
    }
    const own = attempts.filter((a) => a.courseQuizId === item.id);
    const submitted = own.filter((a) => a.status === 'SUBMITTED');
    // Attempt limits apply to the current version, so publishing a corrected quiz starts fresh.
    const used = submitted.filter((a) => a.quizId === item.quizId).length;
    const maxAttempts = item.maxAttempts === null || item.maxAttempts === undefined ? null : Number(item.maxAttempts) + Number(extraAttempts[item.id] || 0);
    // Until the training is submitted, a score has to reach the passing score the quiz has now. After that the result stands.
    const done = submitted.some((a) => (open ? Number(a.score) >= Number(item.passingScore) : a.passed));
    const result = {
      ...item, step: true, unlocked, done, inProgress: own.some((a) => a.status === 'IN_PROGRESS'), maxAttempts, attemptsUsed: used,
      attemptsLeft: maxAttempts === null ? null : Math.max(0, maxAttempts - used), bestScore: submitted.length ? Math.max(...submitted.map((a) => Number(a.score))) : null,
      passMarkRaised: !done && open && submitted.some((a) => a.passed)
    };
    if (!done) unlocked = false;
    return result;
  });
  const blocking = steps.filter((s) => s.step);
  return { items: steps, total: blocking.length, done: blocking.filter((s) => s.done).length, next: blocking.find((s) => !s.done) || null, quizCount: quizzes.length };
}

/** Steps plus the final sign-off. Submitted, verified and expired records count as fully completed. */
export function trainingProgress(status, path) {
  const total = Number(path?.total || 0) + 1;
  const done = ['COMPLETED', 'VERIFIED', 'EXPIRED'].includes(status) ? total : Number(path?.done || 0);
  return { percent: Math.round((done / total) * 100), done, total };
}

/** One score for a course with several quizzes: every question counts the same. Rounded down, like a single quiz. */
export function combinedQuizScore(quizzes) {
  const questions = quizzes.reduce((sum, q) => sum + Number(q.questionCount || 0), 0);
  return questions ? Math.floor((quizzes.reduce((sum, q) => sum + Number(q.correctCount || 0), 0) * 100) / questions) : null;
}

/**
 * Is this person in a group of people who must take a training? Every kind of condition that is filled in must match;
 * within job types, locations and roles any one is enough. Equipment matches ANY or ALL as the group says.
 * A group with no conditions covers nobody: training for everyone says so itself.
 *
 * group:  { jobTypeIds, facilityIds, equipmentIds, equipmentMatch, roles, hazards }
 * person: { role, jobTypeId, primaryFacilityId, grantedFacilityIds (null = all), equipmentIds, hazards }
 */
export function groupIncludesPerson(group, person) {
  if (![group.roles, group.jobTypeIds, group.facilityIds, group.equipmentIds, group.hazards].some((list) => list.length)) return false;
  if (group.roles.length && !group.roles.includes(person.role)) return false;
  if (group.jobTypeIds.length && !group.jobTypeIds.includes(person.jobTypeId)) return false;
  // A person works at their primary facility. Without one, use the specific facilities they were given access to;
  // access to every site says nothing about where someone works.
  if (group.facilityIds.length && !(person.primaryFacilityId ? group.facilityIds.includes(person.primaryFacilityId) : (person.grantedFacilityIds || []).some((id) => group.facilityIds.includes(id)))) return false;
  const uses = (id) => person.equipmentIds.includes(id);
  if (group.equipmentIds.length && !(group.equipmentMatch === 'ALL' ? group.equipmentIds.every(uses) : group.equipmentIds.some(uses))) return false;
  const hazards = new Set(person.hazards.map((h) => String(h).trim().toLowerCase()));
  return group.hazards.every((h) => hazards.has(String(h).trim().toLowerCase()));
}

/**
 * Combines the parts of a file someone has seen. ranges: [[start, end]], clipped to 0..total.
 * Gaps smaller than tolerance are closed, because scroll and playback positions arrive in small steps.
 */
export function mergeViewRanges(ranges, total, tolerance = total * 0.004) {
  const clean = (Array.isArray(ranges) ? ranges : []).filter((r) => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite))
    .map(([a, b]) => [Math.max(0, Math.min(a, total)), Math.max(0, Math.min(b, total))]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const [a, b] of clean) {
    const last = merged.at(-1);
    if (last && a <= last[1] + tolerance) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged.slice(0, 200);
}

export const viewedAmount = (ranges) => ranges.reduce((sum, [a, b]) => sum + (b - a), 0);
export const viewedPercent = (ranges, total) => (total > 0 ? Math.min(100, Math.floor((viewedAmount(ranges) / total) * 100 + 1e-6)) : 0);

/** All of a document, or all but the last moment of a video (players often stop just short of the stated length). */
export const isFullyViewed = (ranges, total, isVideo) => total > 0 && viewedAmount(ranges) >= (isVideo ? Math.max(total - 2, total * 0.97) : 0.985);

/** Parses one HTTP byte range. null = no usable range header, false = cannot be satisfied. */
export function parseByteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start < size && start <= end ? { start, end } : false;
}
