// The training window: the list of steps on one side, and the current step (a file, a quiz, the sign-off) in a
// scrollable window on the other. Used by signed-in employees inside the app and by people who scan a sign-in code.
// It owns its DOM, so the surrounding page can re-render and re-attach player.element without losing typed answers.

import { writable } from './writing.js?v=20261230-training-v13';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// --- What someone has seen ---
// Kept as [start, end] ranges: fractions of a document, or seconds of a video. The server adds them up again.

/** Adds a range. Ranges that overlap, or nearly touch, become one. */
export function addRange(ranges, [start, end], slack = 0) {
  if (!(end > start)) return ranges;
  const merged = [];
  for (const range of [...ranges, [start, end]].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1] + slack) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

export const seenAmount = (ranges) => ranges.reduce((sum, [start, end]) => sum + end - start, 0);

/** Where the first part that has not been seen begins, or null when there is none. */
export function firstGap(ranges, total, slack = 0) {
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at + slack) return at;
    at = Math.max(at, end);
  }
  return at < total - slack ? at : null;
}

/** The part of a stack of blocks (the pages of a PDF, or one long document) between top and bottom, as fractions of the stack. */
export function visiblePart(blocks, top, bottom) {
  let start = null, end = null;
  blocks.forEach((block, i) => {
    const height = block.bottom - block.top;
    if (height <= 0 || block.bottom <= top || block.top >= bottom) return;
    start ??= (i + Math.max(0, top - block.top) / height) / blocks.length;
    end = (i + Math.min(height, bottom - block.top) / height) / blocks.length;
  });
  return start === null ? null : [start, end];
}

const readAll = (ranges) => seenAmount(ranges) >= 0.985 && ranges.at(-1)[1] >= 0.995;
const watchedAll = (ranges, total) => total > 0 && seenAmount(ranges) >= Math.max(total - 2, total * 0.97);

// Something counts as read when it stays in the window for a moment, so flinging the page to the end does not count.
const LOOK_EVERY_MS = 150;

function trackReading(view, blocks, onRead, signal) {
  let before = null;
  const timer = window.setInterval(() => {
    const area = view.getBoundingClientRect();
    const now = document.hidden ? null : visiblePart(blocks.map((b) => b.getBoundingClientRect()), Math.max(0, area.top), Math.min(window.innerHeight, area.bottom));
    if (now && before) onRead([Math.max(now[0], before[0]), Math.min(now[1], before[1])]);
    before = now;
  }, LOOK_EVERY_MS);
  signal.addEventListener('abort', () => window.clearInterval(timer));
}

// Only playing counts. Until a part has been watched it cannot be skipped to, and playback stays at normal speed.
function trackWatching(video, seen, { onWatched, onSkip, signal }) {
  let last = null;
  const reachable = (time) => time <= 1 || seen.ranges.some(([start, end]) => time >= start - 1 && time <= end + 1);
  const on = (type, handler) => video.addEventListener(type, handler, { signal });
  video.disablePictureInPicture = true;
  video.setAttribute('controlslist', 'noplaybackrate nodownload');
  on('loadedmetadata', () => { const resume = firstGap(seen.ranges, seen.total || video.duration, 1.5); if (resume > 2) video.currentTime = resume; });
  on('playing', () => { last = video.currentTime; });
  on('seeking', () => {
    last = null;
    if (seen.complete || reachable(video.currentTime)) return;
    video.currentTime = firstGap(seen.ranges, Infinity, 1.5);
    onSkip();
  });
  on('seeked', () => { last = video.currentTime; });
  on('ratechange', () => { if (!seen.complete && video.playbackRate > 1) video.playbackRate = 1; });
  const count = () => {
    const now = video.currentTime;
    if (last !== null && !video.seeking && now > last && now - last < 3) onWatched([last, now]);
    last = now;
  };
  on('timeupdate', count);
  on('ended', () => { if (!seen.total) seen.total = video.currentTime; count(); onWatched([Math.max(0, video.currentTime - 0.01), Math.min(seen.total, video.currentTime + 3)], { ended: true }); });
  const leaving = () => { if (document.hidden && !seen.complete) video.pause(); };
  document.addEventListener('visibilitychange', leaving, { signal });
}

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** How a quiz answer did: right, wrong, or part of a "select all". */
export const creditBadge = (credit) => (credit === 1 ? '<span class="badge green">Correct</span>' : credit ? '<span class="badge amber">Partly correct</span>' : '<span class="badge red">Incorrect</span>');

// --- Quiz attempts ---

/**
 * One graded attempt: the score, the passing score at the time, what it was about, and every answer that was given.
 * Before passing there is only the score: what was right and wrong would give away the answers for the next try.
 */
export function attemptReviewMarkup(a, { formatTimestamp, own = true } = {}) {
  const list = (q, indexes) => indexes.map((o) => q.options[o]).join('; ') || 'No answer';
  const about = [a.number ? `Attempt ${a.number}` : '', a.quizVersion ? `quiz version ${a.quizVersion}` : '', ...(a.materials || []).map((m) => `${m.title}, revision ${m.revision}`), a.submittedAt && formatTimestamp ? `submitted ${formatTimestamp(a.submittedAt)}` : ''].filter(Boolean).join(' · ');
  const then = a.passingScoreThen ?? a.passingScore, changed = then !== a.passingScore;
  return `<div class="quiz-score ${a.passed ? 'passed' : 'failed'}" role="status"><strong>${a.score}%</strong><div><b>${a.passed ? 'Passed' : 'Not passed'}</b><span>${a.correctCount} of ${a.questionCount} points. ${changed ? `The passing score was ${then}% at the time and is ${a.passingScore}% now.` : `${then}% was needed to pass.`}</span>${about ? `<small>${escapeHtml(about)}</small>` : ''}</div></div>
    ${a.questions.map((q, i) => `<div class="quiz-question quiz-review"><div class="quiz-review-head"><strong>Question ${i + 1}</strong>${creditBadge(q.credit)}</div><p class="quiz-prompt">${escapeHtml(q.prompt)}</p><p><span class="muted">${own ? 'You answered:' : 'Answered:'}</span> ${escapeHtml(list(q, q.chosen))}</p>${q.correct && q.credit < 1 ? `<p><span class="muted">Correct answer:</span> ${escapeHtml(list(q, q.correct))}</p>` : ''}${q.explanation ? `<p class="muted">${escapeHtml(q.explanation)}</p>` : ''}</div>`).join('')}`;
}

/** Every attempt, under the version of the quiz it was taken on, with the passing score and file revisions of that time. */
export function attemptListMarkup(attempts, { formatTimestamp, current = null }) {
  const groups = new Map();
  for (const a of attempts.filter((x) => x.status === 'SUBMITTED')) {
    const about = (a.materials || []).map((m) => `${m.title}, revision ${m.revision}`).join('; '), key = JSON.stringify([a.courseQuizId, a.quizVersion, a.passingScoreThen, about]);
    if (!groups.has(key)) groups.set(key, { title: `${a.quizTitle}, version ${a.quizVersion}`, about: [`Passing score ${a.passingScoreThen}%`, about].filter(Boolean).join(' · '), attempts: [] });
    groups.get(key).attempts.push(a);
  }
  return [...groups.values()].map((g) => `<section class="attempt-group"><h5>${escapeHtml(g.title)}</h5><p class="muted">${escapeHtml(g.about)}</p><ul>${g.attempts.map((a) => `<li><span class="badge ${a.passed ? 'green' : 'red'}">${a.score}% ${a.passed ? 'Passed' : 'Not passed'}</span><span>Attempt ${a.number}${a.currentCycle ? '' : ', before the training was reopened'}<small>${escapeHtml(formatTimestamp(a.submittedAt))}${a.passedBefore ? `. Passed at the time; ${a.passingScore}% is needed now` : ''}</small></span>${a.id === current ? '<span class="muted">Shown above</span>' : `<button type="button" class="ghost" data-quiz-attempt="${escapeHtml(a.id)}">See answers</button>`}</li>`).join('')}</ul></section>`).join('');
}

// --- Showing files ---

let pdfLibrary = null;
const loadPdfLibrary = () => (pdfLibrary ||= import('/vendor/pdfjs/pdf.js').then((pdfjs) => { pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.js'; return pdfjs; }).catch((err) => { pdfLibrary = null; throw err; }));

let wordLibrary = null;
const loadWordLibrary = () => (wordLibrary ||= new Promise((resolve, reject) => {
  const script = document.createElement('script');
  script.src = '/vendor/mammoth/mammoth.js';
  script.onload = () => resolve(window.mammoth);
  script.onerror = () => { wordLibrary = null; reject(new Error('The Word viewer could not be loaded.')); };
  document.head.append(script);
}));

async function fetchFile(url) {
  const response = await fetch(url, { credentials: 'same-origin' });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'The file could not be loaded.');
  return response;
}

async function showPdf(box, url, signal) {
  const pdfjs = await loadPdfLibrary();
  const data = await (await fetchFile(url)).arrayBuffer();
  const pdf = await pdfjs.getDocument({ data, isEvalSupported: false, standardFontDataUrl: '/vendor/pdfjs/standard_fonts/' }).promise;
  if (signal.aborted) { pdf.destroy(); return null; }
  let zoom = 1;
  box.innerHTML = `<div class="viewer-tools"><span>${pdf.numPages} page${pdf.numPages === 1 ? '' : 's'}</span><button type="button" class="ghost" data-zoom="-1" aria-label="Zoom out">−</button><button type="button" class="ghost" data-zoom="1" aria-label="Zoom in">+</button></div><div class="viewer-pages"></div>`;
  const pages = box.querySelector('.viewer-pages');
  const first = await pdf.getPage(1);
  const ratio = (page) => { const v = page.getViewport({ scale: 1 }); return v.height / v.width; };
  const holders = Array.from({ length: pdf.numPages }, (_, i) => {
    const holder = document.createElement('div');
    holder.className = 'viewer-page';
    holder.dataset.page = String(i + 1);
    holder.setAttribute('role', 'img');
    holder.setAttribute('aria-label', `Page ${i + 1} of ${pdf.numPages}`);
    pages.append(holder);
    return holder;
  });
  const draw = async (holder) => {
    const width = holder.clientWidth;
    if (!width || holder.dataset.drawn === String(width)) return;
    holder.dataset.drawn = String(width);
    const page = await pdf.getPage(Number(holder.dataset.page));
    holder.style.aspectRatio = `1 / ${ratio(page)}`;
    const canvas = document.createElement('canvas');
    const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * Math.min(window.devicePixelRatio || 1, 2) });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    if (holder.dataset.drawn !== String(width)) return;
    const text = document.createElement('div');
    text.className = 'sr-only';
    text.textContent = (await page.getTextContent()).items.map((t) => t.str).join(' ');
    holder.replaceChildren(canvas, text);
  };
  // Only pages near the screen are drawn, so a long manual does not exhaust a phone's memory.
  const near = new Set();
  const seen = new IntersectionObserver((entries) => entries.forEach((entry) => {
    if (entry.isIntersecting) { near.add(entry.target); draw(entry.target).catch(() => {}); }
    else { near.delete(entry.target); if (entry.target.querySelector('canvas')) { entry.target.replaceChildren(); entry.target.dataset.drawn = ''; } }
  }), { root: box.closest('.viewer-window'), rootMargin: '1200px 0px' });
  const layout = () => holders.forEach((holder) => { holder.style.width = `${zoom * 100}%`; if (!holder.style.aspectRatio) holder.style.aspectRatio = `1 / ${ratio(first)}`; });
  layout();
  holders.forEach((holder) => seen.observe(holder));
  const resized = new ResizeObserver(() => near.forEach((holder) => draw(holder).catch(() => {})));
  resized.observe(pages);
  box.querySelectorAll('[data-zoom]').forEach((button) => button.addEventListener('click', () => {
    zoom = Math.min(3, Math.max(1, zoom + Number(button.dataset.zoom) * 0.5));
    layout();
    near.forEach((holder) => draw(holder).catch(() => {}));
  }));
  signal.addEventListener('abort', () => { seen.disconnect(); resized.disconnect(); pdf.destroy(); });
  return { blocks: holders };
}

async function showWord(box, url, downloadLink, signal) {
  const mammoth = await loadWordLibrary();
  const { value } = await mammoth.convertToHtml({ arrayBuffer: await (await fetchFile(url)).arrayBuffer() }, { styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"] });
  if (signal.aborted) return null;
  const parsed = new DOMParser().parseFromString(value, 'text/html');
  parsed.querySelectorAll('script,style,iframe,object,embed,form').forEach((el) => el.remove());
  parsed.querySelectorAll('*').forEach((el) => [...el.attributes].forEach((attribute) => {
    const safe = (attribute.name === 'href' && /^https?:/i.test(attribute.value)) || (attribute.name === 'src' && /^data:image\//i.test(attribute.value)) || ['alt', 'colspan', 'rowspan'].includes(attribute.name);
    if (!safe) el.removeAttribute(attribute.name);
  }));
  parsed.querySelectorAll('a[href]').forEach((a) => { a.target = '_blank'; a.rel = 'noopener noreferrer'; });
  box.innerHTML = `<p class="viewer-note">Shown in a simplified layout. ${downloadLink('Download the original Word document')}</p><div class="viewer-document"></div>`;
  box.querySelector('.viewer-document').append(...parsed.body.childNodes);
  return { blocks: [box.querySelector('.viewer-document')] };
}

/**
 * Shows a training file inside box, which sits in a scrolling .viewer-window. item: { title, fileName, contentType }.
 * Resolves to what can be tracked: { blocks } for documents, { video }, {} for a file that cannot be measured,
 * or null when it could not be shown (the reason is on screen).
 */
export async function showTrainingFile(box, item, url, { signal = new AbortController().signal, onRetry = null } = {}) {
  const downloadLink = (text) => `<a href="${escapeHtml(url)}" download="${escapeHtml(item.fileName || 'training-file')}">${escapeHtml(text)}</a>`;
  const type = item.contentType || '';
  const failed = (message) => {
    box.innerHTML = `<div class="viewer-fallback" role="alert"><strong>${escapeHtml(message)}</strong><p>${navigator.onLine === false ? 'You are offline. Reconnect, then try again.' : `If this keeps happening, ask your trainer to replace the file. ${downloadLink(`Download ${item.fileName || 'the file'}`)}`}</p>${onRetry ? '<button type="button" class="secondary" data-viewer-retry>Try again</button>' : ''}</div>`;
    box.querySelector('[data-viewer-retry]')?.addEventListener('click', onRetry);
    return null;
  };
  box.innerHTML = '<div class="viewer-loading" role="status"><div class="spinner"></div><span>Loading…</span></div>';
  try {
    if (type.startsWith('video/')) {
      const video = document.createElement('video');
      Object.assign(video, { controls: true, playsInline: true, preload: 'metadata', src: url });
      video.className = 'training-video';
      video.setAttribute('aria-label', item.title);
      video.addEventListener('error', () => { if (!signal.aborted) failed('This browser cannot play this video. An MP4 (H.264) version plays everywhere.'); });
      signal.addEventListener('abort', () => video.pause());
      box.replaceChildren(video);
      return { video };
    }
    if (type.startsWith('image/')) {
      const image = document.createElement('img');
      image.className = 'viewer-image';
      image.alt = item.title;
      image.src = url;
      await image.decode();
      if (signal.aborted) return null;
      box.replaceChildren(image);
      return { blocks: [image] };
    }
    if (type === 'application/pdf') return await showPdf(box, url, signal);
    if (type === 'text/plain') {
      const text = await (await fetchFile(url)).text();
      if (signal.aborted) return null;
      const pre = document.createElement('pre');
      pre.className = 'viewer-document viewer-text';
      pre.textContent = text;
      box.replaceChildren(pre);
      return { blocks: [pre] };
    }
    if (type.includes('wordprocessingml')) return await showWord(box, url, downloadLink, signal);
    box.innerHTML = `<div class="viewer-fallback"><strong>PowerPoint files cannot be shown here.</strong><p>${downloadLink(`Download ${item.fileName || 'the file'}`)} and read it, then continue.</p></div>`;
    return {};
  } catch (err) {
    if (signal.aborted) return null;
    console.error('Training file could not be shown', err);
    return failed('This file could not be shown.');
  }
}

// --- The player ---

const fileKind = (item) => (item.contentType.startsWith('video/') ? 'Video' : item.contentType.startsWith('image/') ? 'Picture' : 'Document');

/**
 * client: load(), fileUrl(item), track(id, action, revisionId, { viewed, duration, acknowledged }), startQuiz(id), saveAnswers(attemptId, answers),
 *         submitQuiz(attemptId, answers), complete(body), uploadEvidence(file) or null.
 *         attempt(id): one graded attempt with its answers.
 *         To try a training as someone else: readOnly true, previewQuiz(id) and checkQuiz(id, answers). Everything works the same, quizzes are graded the same, but nothing is recorded.
 * options: formatTimestamp, certificateMarkup, exitLabel, onExit(), doneLabel, onDone(), onSessionEnded(message),
 *          onNotMe(name, finished): someone signed in by name was taken for somebody else (optional), emptyNote(data): markup explaining why there is nothing to read (optional)
 */
export function createTrainingPlayer(client, options) {
  const element = document.createElement('div');
  element.className = 'training-player';
  const wide = window.matchMedia('(min-width: 900px)');
  let data = null, pages = [], index = 0, pageWork = null, quiz = null, seen = null, busy = false;

  const $ = (selector) => element.querySelector(selector);
  const open = () => ['ASSIGNED', 'IN_PROGRESS'].includes(data.assignment.status);
  const fail = (err) => {
    if (err.code === 'TRAINING_SESSION_ENDED' || err.code === 'TRAINING_LINK_CLOSED') return options.onSessionEnded?.(err.message);
    const box = $('.player-error');
    if (!box) return undefined;
    box.innerHTML = `<div class="alert error" role="alert">${escapeHtml(err.status ? err.message : 'That did not go through. Check your connection and try again.')}</div>`;
    box.scrollIntoView({ block: 'nearest' });
    return undefined;
  };
  const CHANGED = ['QUIZ_PASS_REQUIRED', 'MATERIALS_NOT_REVIEWED', 'TRAINING_STEP_LOCKED', 'TRAINING_ASSIGNMENT_CLOSED'];
  // One action at a time; buttons come back if it fails.
  const run = async (work) => {
    if (busy) return;
    busy = true;
    const buttons = [...element.querySelectorAll('.player-foot button')].filter((b) => !b.disabled);
    buttons.forEach((b) => { b.disabled = true; });
    try { await work(); }
    catch (err) {
      buttons.forEach((b) => { b.disabled = false; });
      // The training changed since this page was opened, for example with a higher passing score: go to what is missing now.
      if (CHANGED.includes(err.code)) { try { await reload(); await go(open() ? firstUnfinished() : 0); } catch { /* The first message says enough. */ } }
      if (!CHANGED.includes(err.code) || !$('.player-body .alert.warning')) fail(err);
    } finally { busy = false; }
  };

  async function reload() {
    if (!client.readOnly || !data) data = await client.load();
    const current = pages[index];
    const steps = data.path.map((item) => ({ kind: item.kind, item }));
    // The last page is also where people sign. Without any files or quizzes, signing is all there is.
    pages = !open() ? [{ kind: 'DONE' }] : steps.length ? steps : [{ kind: 'SIGN' }];
    if (current) index = Math.max(0, pages.findIndex((p) => p.kind === current.kind && p.item?.id === current.item?.id));
  }
  // Trying a training out: the step counts here, so the next one opens, and is forgotten afterwards.
  function pretendDone(item) {
    item.done = true;
    let unlocked = true;
    for (const step of data.path) { step.unlocked = unlocked; if (step.step && !step.done) unlocked = false; }
  }

  const unfinished = (except) => data.path.filter((item) => item.step && !item.done && item !== except);
  const firstUnfinished = () => { const i = pages.findIndex((p) => p.item && p.item.step && !p.item.done); return i < 0 ? pages.length - 1 : i; };
  const reachable = ({ item }) => item.unlocked || item.done;

  // --- The list of steps ---
  function stepMarkup(page, i) {
    const { item } = page, { done } = item, can = reachable(page);
    const progress = done ? '' : item.kind === 'MATERIAL' && item.viewedPercent ? `${item.viewedPercent}%` : item.step ? '' : 'Optional';
    return `<li class="${done ? 'done' : ''}${i === index ? ' current' : ''}"><button type="button" data-go="${i}" ${can ? '' : 'disabled'} ${i === index ? 'aria-current="step"' : ''}><span class="player-step-mark" aria-hidden="true">${done ? '✓' : i + 1}</span><span class="player-step-text"><strong>${escapeHtml(item.title)}</strong><small>${[item.kind === 'QUIZ' ? 'Quiz' : fileKind(item), progress].filter(Boolean).join(' · ')}${done ? '<span class="sr-only">Done</span>' : can ? '' : '<span class="sr-only">Locked</span>'}</small></span></button></li>`;
  }
  function drawSteps() {
    const list = $('.player-steps ol');
    if (!list) return;
    $('.player-steps').hidden = pages.length < 2;
    $('[data-player-exit]').hidden = !open(); // Finished: the one button at the bottom is enough.
    if ($('[data-not-me]')) $('[data-not-me]').hidden = !open(); // Too late to take back; a manager corrects it.
    if (pages.length < 2) return;
    list.innerHTML = pages.map(stepMarkup).join('');
    $('.player-steps summary').textContent = `Step ${index + 1} of ${pages.length}`;
    list.querySelectorAll('[data-go]').forEach((button) => button.addEventListener('click', () => run(async () => {
      if (!wide.matches) $('.player-steps').open = false;
      if (Number(button.dataset.go) !== index) { await flush(); await go(Number(button.dataset.go)); }
    })));
    list.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
  }
  const showStepsWhenWide = () => { const steps = $('.player-steps'); if (steps) steps.open = wide.matches; };
  wide.addEventListener('change', showStepsWhenWide);

  function build() {
    element.innerHTML = `
      <header class="player-head"><div><h2>${escapeHtml(data.course.title)}</h2>${options.onNotMe && data.signedInAs ? `<p class="player-who">${escapeHtml(data.signedInAs)} <button type="button" class="link-button" data-not-me>Not you?</button></p>` : ''}</div><button type="button" class="secondary" data-player-exit>${escapeHtml(options.exitLabel)}</button></header>
      <div class="player-columns"><details class="player-steps"><summary></summary><ol aria-label="Training steps"></ol></details><div class="player-main"></div></div>`;
    $('[data-player-exit]').addEventListener('click', exit);
    $('[data-not-me]')?.addEventListener('click', () => run(async () => { stop(); await options.onNotMe(data.signedInAs, !open()); }));
    showStepsWhenWide();
  }

  function frame(title, body, { back = index > 0, next = '' } = {}) {
    if (!$('.player-main')) build();
    $('.player-main').innerHTML = writable(`
      <h3 tabindex="-1" ${title === data.course.title ? 'class="sr-only"' : ''}>${escapeHtml(title)}</h3>
      <div class="player-body viewer-window" tabindex="0" role="region" aria-label="${escapeHtml(title)}"><div class="player-error"></div>${body}</div>
      <footer class="player-foot"><button type="button" class="secondary" data-player-back ${back ? '' : 'hidden'}>Back</button><span class="player-note" role="status"></span><button type="button" class="secondary" data-player-gap hidden>Go to the part you skipped</button>${next}</footer>`);
    $('[data-player-back]').addEventListener('click', () => run(async () => { await flush(); await go(index - 1); }));
    $('h3').focus({ preventScroll: true });
    drawSteps();
  }
  const note = (text) => { const el = $('.player-note'); if (el && el.textContent !== text) el.textContent = text; };

  async function go(to) {
    pageWork?.abort();
    pageWork = new AbortController();
    quiz = null;
    seen = null;
    index = Math.min(Math.max(to, 0), pages.length - 1);
    const page = pages[index];
    if (page.kind === 'MATERIAL') return showMaterial(page.item, pageWork.signal);
    if (page.kind === 'QUIZ') return showQuiz(page.item);
    return page.kind === 'SIGN' ? showSignOff() : showDone();
  }

  // --- Acknowledging and signing, at the bottom of the page it is about ---
  const isLast = () => index === pages.length - 1;

  // item: the file or quiz this sits under, or null. A file is acknowledged on its own page; the last page also signs the training.
  function signMarkup(item, statement) {
    const a = data.assignment, last = isLast();
    const others = last ? unfinished(item) : [];
    if (others.length) return `<div class="player-sign"><p>Finish “${escapeHtml(others[0].title)}” to complete this training.</p></div>`;
    const typeName = last && a.inPerson && !data.signedInAs, proof = last && a.evidenceRequired && client.uploadEvidence && !data.evidenceCount;
    return `<form id="player-sign" class="player-sign">
      ${a.acknowledgmentRequired ? `<label class="check-row"><input type="checkbox" name="acknowledged" required /><span>${escapeHtml(statement)}</span></label>` : ''}
      ${typeName ? '<div class="form-grid"><div class="field"><label>Your first name<input name="firstName" autocapitalize="words" autocomplete="off" maxlength="80" required /></label></div><div class="field"><label>Your last name<input name="lastName" autocapitalize="words" autocomplete="off" maxlength="80" required /></label></div></div>' : ''}
      ${proof ? '<div class="field"><label>Proof of completion<input type="file" name="evidence" accept="image/jpeg,image/png,image/webp,application/pdf" required /></label><small>A photo or PDF, such as a signed evaluation. Up to 10 MB.</small></div>' : ''}</form>`;
  }
  const signButton = () => `<button type="submit" form="player-sign" class="primary">${isLast() ? (data.assignment.verificationRequired ? 'Sign and submit' : 'Complete training') : 'Next'}</button>`;

  // Nothing can be checked or typed until the page has been read or watched.
  function lockSign(locked) {
    const sign = $('#player-sign');
    if (!sign) return;
    for (const field of sign.elements) field.disabled = locked;
    sign.classList.toggle('is-locked', locked);
    const button = $('[form="player-sign"]');
    if (button) button.disabled = locked;
  }

  // record(): what to save about this page before moving on.
  function bindSign(item, record = async () => {}) {
    $('#player-sign')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget), last = isLast();
      run(async () => {
        await record();
        if (client.readOnly) {
          if (last) { note('This is where their training would be completed. Nothing was recorded.'); lockSign(true); return; }
          if (item) pretendDone(item);
          await go(index + 1);
          return;
        }
        if (last) {
          const proof = fields.get('evidence');
          if (proof?.size) { await client.uploadEvidence(proof); data.evidenceCount = 1; }
          await client.complete({ acknowledged: fields.get('acknowledged') === 'on', firstName: fields.get('firstName') || '', lastName: fields.get('lastName') || '' });
        }
        await reload();
        await go(open() ? index + 1 : 0);
      });
    });
  }

  // --- A file ---
  async function showMaterial(item, signal) {
    const isVideo = item.contentType.startsWith('video/');
    const tracked = !item.done;
    const last = isLast();
    // An optional file can be passed by without reading it, so only required ones are acknowledged.
    const signs = last || (item.step && !item.done);
    const statement = last && (item.done || !item.step) ? 'I completed this training and understand it.' : `I have ${isVideo ? 'watched this video' : 'read this'} and understand it.`;
    const next = signs ? (last && unfinished(item).length ? '' : signButton()) : '<button type="button" class="primary" data-player-next>Next</button>';
    frame(item.title, `<div class="player-file"></div>${signs ? signMarkup(item, statement) : ''}`, { next });
    const gap = $('[data-player-gap]'), view = $('.player-body');
    const work = { item, ranges: [], total: isVideo ? 0 : 1, complete: !tracked, unsaved: false, savedAt: 0 };
    $('[data-player-next]')?.addEventListener('click', () => run(async () => { await flush(); await go(index + 1); }));
    bindSign(item, async () => {
      if (!tracked || !work.complete || client.readOnly) return;
      work.unsaved = false;
      await client.track(item.id, 'REVIEWED', item.revisionId, { viewed: work.ranges, duration: work.total || undefined, acknowledged: Boolean($('#player-sign [name="acknowledged"]')?.checked) });
      item.done = true;
    });
    lockSign(item.step && tracked);
    if (tracked && !client.readOnly) {
      try {
        const start = await client.track(item.id, 'OPENED', item.revisionId);
        Object.assign(work, { ranges: start.viewed || [], total: start.total || work.total });
      } catch (err) {
        // A newer revision was uploaded since this page was built.
        if (err.code === 'MATERIAL_REVISED') { await reload(); return go(index); }
        $('.player-file').innerHTML = '<div class="viewer-fallback"><button type="button" class="secondary" data-viewer-retry>Try again</button></div>';
        $('[data-viewer-retry]').addEventListener('click', () => run(() => go(index)));
        return fail(err);
      }
      if (signal.aborted) return undefined;
    }
    if (tracked) seen = work;
    const shown = await showTrainingFile($('.player-file'), item, client.fileUrl(item), { signal, onRetry: () => run(() => go(index)) });
    if (signal.aborted || !tracked || !shown) return undefined;

    const update = (skipped = false) => {
      const percent = Math.min(100, Math.floor((seenAmount(work.ranges) / (work.total || Infinity)) * 100));
      const had = work.complete;
      work.complete = !shown.blocks && !shown.video ? true : isVideo ? watchedAll(work.ranges, work.total) : work.ranges.length > 0 && readAll(work.ranges);
      item.viewedPercent = work.complete ? 100 : percent;
      if (work.complete) {
        gap.hidden = true;
        note('');
        if (!had) { lockSign(false); save(work).catch(() => {}); drawSteps(); }
        return;
      }
      const reachedEnd = !isVideo && work.ranges.some(([, end]) => end >= 0.995);
      gap.hidden = !reachedEnd;
      const label = $(`[data-go="${index}"] small`);
      if (label && percent) label.textContent = `${fileKind(item)} · ${percent}%`;
      note(skipped ? 'Watch this part first. You can go back, but not ahead.' : isVideo ? (work.total ? `Watched ${clock(seenAmount(work.ranges))} of ${clock(work.total)}` : 'Watch the whole video to continue') : reachedEnd ? `${percent}% read. Some parts went by too quickly.` : `${percent}% read`);
    };
    const saw = (range, { ended = false } = {}) => {
      const ranges = addRange(work.ranges, range, isVideo ? 1.5 : 0.002);
      if (!ended && seenAmount(ranges) <= seenAmount(work.ranges) + 1e-4) return;
      work.ranges = ranges;
      work.unsaved = true;
      update();
      if (Date.now() - work.savedAt > (isVideo ? 10000 : 4000)) save(work).catch(() => {});
    };
    if (shown.blocks) {
      trackReading(view, shown.blocks, saw, signal);
      gap.addEventListener('click', () => {
        const at = firstGap(work.ranges, 1, 0.002) * shown.blocks.length, block = shown.blocks[Math.min(Math.floor(at), shown.blocks.length - 1)].getBoundingClientRect();
        view.scrollTo({ top: view.scrollTop + block.top + (at % 1) * block.height - view.getBoundingClientRect().top - 60 });
        view.focus({ preventScroll: true });
      });
    } else if (shown.video) {
      shown.video.addEventListener('loadedmetadata', () => { if (!work.total && Number.isFinite(shown.video.duration)) work.total = shown.video.duration; update(); });
      shown.video.addEventListener('pause', () => save(work).catch(() => {}));
      trackWatching(shown.video, work, { onWatched: saw, onSkip: () => update(true), signal });
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden) save(work).catch(() => {}); }, { signal });
    update();
    return undefined;
  }

  // How far someone has got is saved as they go, so they can stop and pick up at the same place.
  async function save(work) {
    if (!work?.unsaved || client.readOnly) return;
    work.unsaved = false;
    work.savedAt = Date.now();
    try { await client.track(work.item.id, 'PROGRESS', work.item.revisionId, { viewed: work.ranges, duration: work.total || undefined }); }
    catch (err) { work.unsaved = true; throw err; }
  }
  // Answers have to be safe before leaving a quiz. Reading progress is kept when it can be.
  async function flush() { await save(seen).catch(() => {}); await flushAnswers(); }

  // --- A quiz ---
  async function flushAnswers() {
    if (!quiz?.unsaved) return;
    window.clearTimeout(quiz.timer);
    quiz.unsaved = false;
    try { await client.saveAnswers(quiz.attempt.id, quiz.answers); note(`${answered()} of ${quiz.attempt.questionCount} answered. Saved.`); }
    catch (err) { quiz.unsaved = true; note('Not saved. Check your connection; your answers are still here.'); throw err; }
  }
  const answered = () => quiz.answers.filter((a) => a.length).length;

  // After a quiz is passed: on to the next step, or sign right here when it was the last one.
  function afterQuiz(item) {
    return isLast() ? { sign: signMarkup(item, 'I completed this training and understand it.'), next: unfinished(item).length ? '' : signButton() } : { sign: '', next: '<button type="button" class="primary" data-player-next>Next</button>' };
  }

  async function showQuiz(item) {
    const toNext = () => { $('[data-player-next]')?.addEventListener('click', () => run(() => go(index + 1))); bindSign(item); };
    if (item.done) {
      const after = afterQuiz(item);
      frame(item.title, `${item.bestScore == null ? '' : `<div class="quiz-score passed"><strong>${item.bestScore}%</strong><div><b>Passed</b></div></div>`}${after.sign}${pastAttempts(item)}`, { next: after.next });
      toNext();
      bindHistory(item);
      return;
    }
    if (client.readOnly) {
      if (item.attemptsLeft === 0) { frame(item.title, `<div class="alert warning">They would have used every attempt now. Close and open the training again to start over.</div>${pastAttempts(item)}`); bindHistory(item); return; }
      const preview = await client.previewQuiz(item.id);
      askQuiz(item, preview, preview.answers, '<div class="alert info">Your answers are graded like theirs, and not recorded.</div>', async (answers) => {
        const graded = await client.checkQuiz(item.id, answers);
        item.bestScore = Math.max(item.bestScore ?? 0, graded.score);
        if (item.attemptsLeft !== null) item.attemptsLeft -= 1;
        if (graded.passed) pretendDone(item);
        return graded;
      }, toNext);
      return;
    }
    const raised = item.passMarkRaised ? `<div class="alert warning">You now need ${item.passingScore}% to pass this quiz. Your best score is ${item.bestScore}%, so please take it again.</div>` : '';
    if (item.attemptsLeft === 0 && !item.inProgress) {
      frame(item.title, `${raised}<div class="alert warning">You have used every attempt at this quiz. Ask your trainer to allow another.</div>`);
      return;
    }
    let attempt;
    try { attempt = await client.startQuiz(item.id); } catch (err) { frame(item.title, ''); fail(err); return; }
    askQuiz(item, attempt, attempt.answers, raised, async (answers) => {
      const graded = await client.submitQuiz(attempt.id, answers);
      await reload();
      return graded;
    }, toNext);
  }

  // The questions, and what to do with the answers. submit() returns the graded attempt.
  function askQuiz(item, attempt, answers, before, submit, toNext) {
    quiz = { attempt, answers, unsaved: false, timer: null };
    frame(item.title, before + quizMarkup(item, attempt, quiz.answers), { next: '<button type="submit" form="player-quiz" class="primary">Submit answers</button>' });
    note(`${answered()} of ${attempt.questionCount} answered`);
    const form = $('#player-quiz');
    form.addEventListener('change', (event) => {
      const question = Number(event.target.closest('[data-question]').dataset.question);
      quiz.answers[question] = [...form.querySelectorAll(`input[name="q${question}"]:checked`)].map((el) => Number(el.value));
      note(`${answered()} of ${attempt.questionCount} answered`);
      if (client.readOnly) return;
      quiz.unsaved = true;
      window.clearTimeout(quiz.timer);
      quiz.timer = window.setTimeout(() => flushAnswers().catch(() => {}), 700);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const missing = quiz.answers.flatMap((a, i) => (a.length ? [] : [i]));
      if (missing.length) {
        fail({ status: 400, message: `Answer every question first. Still blank: ${missing.map((i) => i + 1).join(', ')}.` });
        form.querySelector(`[data-question="${missing[0]}"] input`)?.focus();
        return;
      }
      run(async () => {
        window.clearTimeout(quiz.timer);
        const graded = await submit(quiz.answers);
        quiz = null;
        if (!open()) { await go(0); return; } // The last quiz finished a training that needs no sign-off.
        showQuizResult(graded, pages[index].item, toNext);
      });
    });
  }

  function quizMarkup(item, attempt, answers) {
    return `
      <p class="player-meta">You need ${attempt.passingScore}% to pass.${item.attemptsLeft === null ? '' : ` ${item.attemptsLeft} attempt${item.attemptsLeft === 1 ? '' : 's'} left.`}</p>
      ${attempt.instructions ? `<p class="quiz-instructions">${escapeHtml(attempt.instructions)}</p>` : ''}
      <form id="player-quiz">${attempt.questions.map((q, i) => `<fieldset class="quiz-question" data-question="${i}"><legend>Question ${i + 1}</legend><p class="quiz-prompt">${escapeHtml(q.prompt)}</p>${q.type === 'MULTIPLE' ? '<small class="muted">Select all that apply.</small>' : ''}
        ${q.options.map((option, o) => `<label class="quiz-choice"><input type="${q.type === 'MULTIPLE' ? 'checkbox' : 'radio'}" name="q${i}" value="${o}" ${answers[i]?.includes(o) ? 'checked' : ''} /><span>${escapeHtml(option)}</span></label>`).join('')}</fieldset>`).join('')}</form>`;
  }

  function showQuizResult(result, item, toNext) {
    const canRetry = !result.passed && item.attemptsLeft !== 0;
    const after = result.passed ? afterQuiz(item) : { sign: '', next: canRetry ? '<button type="button" class="primary" data-player-retry>Try again</button>' : '' };
    frame(item.title, `${attemptReviewMarkup(result, { formatTimestamp: options.formatTimestamp })}
      ${result.passed ? '' : '<p class="player-meta">Go back over the training before you try again. What was right and wrong is shown once you pass.</p>'}
      ${!result.passed && !canRetry ? `<div class="alert warning">${client.readOnly ? 'They would have used every attempt now.' : 'You have used every attempt. Ask your trainer to allow another.'}</div>` : ''}${pastAttempts(item, result.id)}${after.sign}`, { next: after.next });
    $('[data-player-retry]')?.addEventListener('click', () => run(() => go(index)));
    bindHistory(item);
    toNext();
  }

  // --- Earlier attempts at this quiz, with the answers given then. Only once it is passed: the server sends none before. ---
  const earlier = (item) => (data.quizAttempts || []).filter((a) => a.courseQuizId === item.id && a.status === 'SUBMITTED');
  const pastAttempts = (item, shown = null) => {
    const list = earlier(item).filter((a) => a.id !== shown);
    return list.length && client.attempt ? `<details class="player-attempts"><summary>Previous attempts (${list.length})</summary>${attemptListMarkup(list, { formatTimestamp: options.formatTimestamp })}</details>` : '';
  };
  function bindHistory(item) {
    element.querySelectorAll('[data-quiz-attempt]').forEach((button) => button.addEventListener('click', () => run(async () => {
      await flush();
      const attempt = await client.attempt(button.dataset.quizAttempt);
      quiz = null;
      frame(item.title, `${attemptReviewMarkup(attempt, { formatTimestamp: options.formatTimestamp })}${pastAttempts(item, attempt.id)}`, { next: '<button type="button" class="primary" data-player-retry>Back to the quiz</button>' });
      $('[data-player-retry]').addEventListener('click', () => run(() => go(index)));
      bindHistory(item);
    })));
  }

  // --- In-person training without any files ---
  function showSignOff() {
    frame(data.course.title, `${options.emptyNote?.(data) || ''}${signMarkup(null, 'I completed this training and understand it.')}`, { next: signButton() });
    bindSign(null);
  }

  function showDone() {
    const a = data.assignment, approved = a.status === 'VERIFIED';
    frame('Training complete', `
      ${data.certificate ? options.certificateMarkup(data.certificate) : `<div class="quiz-score passed" role="status"><div><b>${approved ? 'You are done.' : 'Waiting for your trainer to approve it.'}</b><span>Completed ${escapeHtml(options.formatTimestamp(a.completedAt))}</span></div></div>`}`,
    { back: false, next: `${data.certificate ? '<button type="button" class="secondary" data-player-print>Print or save as PDF</button>' : ''}<button type="button" class="primary" data-player-done>${escapeHtml(options.doneLabel)}</button>` });
    $('[data-player-print]')?.addEventListener('click', () => window.print());
    $('[data-player-done]').addEventListener('click', () => options.onDone());
  }

  function stop() {
    pageWork?.abort();
    wide.removeEventListener('change', showStepsWhenWide);
  }

  async function exit() {
    try { await flush(); } catch { if (!window.confirm('Your latest answers could not be saved. Close anyway?')) return; }
    stop();
    options.onExit();
  }

  return {
    element,
    // The page is going away by itself, for example through the menu: save what can be saved without asking.
    async leave() { await flush().catch(() => {}); stop(); },
    async start() {
      element.innerHTML = '<div class="viewer-loading" role="status"><div class="spinner"></div><span>Loading training…</span></div>';
      try { await reload(); await go(firstUnfinished()); }
      catch (err) {
        if (err.code === 'TRAINING_SESSION_ENDED' || err.code === 'TRAINING_LINK_CLOSED') { options.onSessionEnded?.(err.message); return; }
        element.innerHTML = `<div class="player-body"><div class="alert error" role="alert">${escapeHtml(err.status ? err.message : 'The training could not be loaded. Check your connection and try again.')}</div></div><footer class="player-foot"><button type="button" class="secondary" data-player-close>Close</button></footer>`;
        $('[data-player-close]').addEventListener('click', () => options.onExit());
      }
    }
  };
}
