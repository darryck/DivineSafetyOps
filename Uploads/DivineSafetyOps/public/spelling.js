// Spell check in text fields. Browsers have one too, but only when a dictionary was downloaded for the right language, which is
// often not so on work computers, and then nothing is ever underlined. So the app uses CSpell, the spell checker of many code
// editors, with its dictionaries of English and of people's names (see scripts/build-spelling.mjs). There is no word list to look
// after: what a dictionary does not have is judged by how the word is made (isMadeOfWords).

const FOLDER = './vendor/spelling/', IGNORED = 'safety.spelling.ignored', VERSION = '20261230-training-v13';
const read = async (file) => { const response = await fetch(new URL(`${FOLDER}${file}?v=${VERSION}`, import.meta.url)); if (!response.ok) throw new Error('No dictionary'); return new Uint8Array(await response.arrayBuffer()); };
const plain = (word) => word.replace(/’/g, "'").toLowerCase();

let english = null, names = null, weightMap = null, editDistance = null, loading = null;
// What somebody chose to ignore, on this device only.
const ignored = new Set((() => { try { return JSON.parse(localStorage.getItem(IGNORED)) || []; } catch { return []; } })());

/** Loads the dictionaries once. Resolves to false when that does not work; the browser's own check stays on then. */
export function loadDictionary() {
  loading ||= Promise.all([import(`${FOLDER}engine.js`), read('english.bin'), read('names.bin')])
    .then(([engine, words, people]) => { names = engine.openDictionary(people); ({ weightMap, editDistance } = engine); english = engine.openDictionary(words); return true; })
    .catch(() => { loading = null; return false; });
  return loading;
}

const inDictionary = (word) => [word, word.toLowerCase(), word.toUpperCase()].some((w) => english.has(w));
const flat = (word) => word.toLowerCase().replace(/[-' ]/g, '');
const near = new Map(); // Looking for close words takes a moment, so each word is looked up once.

/** Is there a word that differs in one letter? Then that is what was meant. The same word with a hyphen is not another one. */
function isNearlyAWord(word) {
  if (!near.has(word)) {
    const close = english.suggest(word, { numSuggestions: 4, includeTies: true, changeLimit: 1 }).map(flat);
    near.set(word, !close.includes(word) && close.some((w) => w !== `${word}s` && `${w}s` !== word && editDistance(word, w) <= 100));
  }
  return near.get(word);
}

/** "Tagout", "jobsite", "deburr", "facepiece": trades make words out of words faster than dictionaries take them up. */
function isMadeOfWords(word) {
  const text = word.toLowerCase(), has = (w) => w.length > 1 && english.has(w);
  for (let i = 2; i <= text.length - 3; i += 1) if ((i > 2 || text.length - i > 3) && has(text.slice(0, i)) && has(text.slice(i))) return !isNearlyAWord(text);
  return false;
}

const nameCase = (word) => word.toLowerCase().replace(/(^|')\p{L}/gu, (c) => c.toUpperCase());

// people: the field is for somebody's name, so names are fine however they are written. Elsewhere they need their capital.
function isKnown(text, people) {
  const word = text.replace(/’/g, "'"), bare = word.replace(/'s?$/i, '');
  if (bare.length < 3 || (bare.length < 6 && bare === bare.toUpperCase())) return true; // Initials and abbreviations: LOTO, PPE.
  if (ignored.has(plain(bare)) || inDictionary(bare) || inDictionary(word)) return true;
  if (!people && isMadeOfWords(bare)) return true;
  if (!people && word[0] !== word[0].toUpperCase()) return false;
  return [bare, nameCase(bare)].some((w) => names.has(w)) || (bare.includes("'") && bare.split("'").every((part) => part.length < 3 || names.has(nameCase(part)) || inDictionary(part)));
}

/** The words in a text that are not spelled right: [{ from, to, word }]. */
export function findMistakes(text, { people = false } = {}) {
  if (!english) return [];
  const found = [];
  let count = 0;
  for (const { 0: token, index } of text.matchAll(/\S+/g)) {
    if (/[@\\_]|:\/\/|\w\.\w/.test(token)) continue; // Addresses, files and codes.
    for (const part of token.matchAll(/[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}'’]*/gu)) {
      const word = part[0].replace(/['’]+$/, '');
      if (/\p{N}/u.test(word)) continue;
      count += 1;
      if (!isKnown(word, people)) found.push({ from: index + part.index, to: index + part.index + word.length, word });
    }
  }
  // Mostly unknown words: that is another language, not a row of mistakes.
  return count >= 5 && found.length > count * 0.6 ? [] : found;
}

/** The closest words, best first, written the way the word was. */
export function suggestWords(text, { people = false } = {}) {
  const word = plain(text).replace(/'s$/, ''), upper = text.length > 1 && text === text.toUpperCase(), capital = text[0] !== text[0].toLowerCase();
  const from = (dictionary, typed) => dictionary.suggest(typed, { numSuggestions: 4, weightMap, includeTies: false }).filter((w) => !w.includes(' '));
  const found = people ? [...from(names, nameCase(word)), ...from(english, word)] : from(english, word);
  return [...new Set(found.map((w) => (upper ? w.toUpperCase() : capital || people ? w[0].toUpperCase() + w.slice(1) : w)))].slice(0, 4);
}

// ---- In a text box ----

const escape = (text) => text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const COPIED = ['width', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontKerning', 'letterSpacing', 'wordSpacing', 'lineHeight', 'textAlign', 'textIndent', 'textTransform', 'tabSize', 'overflowWrap', 'wordBreak', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'];
const boxes = new WeakMap(); // Text box → { people, text, mistakes, spots, typedAt, timer }

// Where each mistake is inside the text box: the same text in a copy that nobody sees, because a text box does not tell.
function measure(box, { mistakes }) {
  const style = getComputedStyle(box), copy = document.createElement('div');
  copy.className = 'spelling-copy';
  for (const name of COPIED) copy.style[name] = style[name];
  const line = box.tagName === 'INPUT'; // One line in the middle, which scrolls sideways.
  Object.assign(copy.style, line ? { width: 'auto', whiteSpace: 'pre', paddingTop: '0px', paddingBottom: '0px' } : { width: `${box.clientWidth}px` });
  let at = 0, marked = '';
  for (const { from, to } of mistakes) { marked += `${escape(box.value.slice(at, from))}<mark>${escape(box.value.slice(from, to))}</mark>`; at = to; }
  copy.innerHTML = `${marked}${escape(box.value.slice(at))}${line ? '' : '\n'}`;
  document.body.append(copy);
  const rect = copy.getBoundingClientRect(), origin = line ? { left: rect.left + box.scrollLeft, top: rect.top - (box.clientHeight - rect.height) / 2 } : rect;
  const spots = [...copy.querySelectorAll('mark')].map((mark) => [...mark.getClientRects()].map((r) => ({ left: r.left - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top, width: r.width })));
  copy.remove();
  return spots;
}

const wave = (width) => { const n = Math.max(2, Math.round(width / 3)); return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${n * 3}" height="4"><path d="M0 3q1.5-3 3 0${'t3 0'.repeat(n - 1)}" fill="none" stroke="#d92d20" stroke-width="1.3"/></svg>`)}")`; };

// The lines are drawn as the background of the text box, so they move, scroll and disappear together with it.
function draw(box) {
  const own = boxes.get(box);
  own.spots = own.mistakes.length && box.clientWidth ? measure(box, own) : [];
  const lines = own.spots.flat().slice(0, 150);
  box.classList.toggle('has-mistakes', lines.length > 0);
  // Set on the field itself, so no other style for fields can get in between.
  Object.assign(box.style, lines.length ? { backgroundImage: lines.map((l) => wave(l.width)).join(','), backgroundPosition: lines.map((l) => `${l.left}px ${l.bottom - 3}px`).join(','), backgroundRepeat: 'no-repeat', backgroundOrigin: 'padding-box', backgroundAttachment: box.tagName === 'INPUT' ? 'scroll' : 'local' }
    : { backgroundImage: '', backgroundPosition: '', backgroundRepeat: '', backgroundOrigin: '', backgroundAttachment: '' });
}

let resized = null;

function check(box) {
  const own = boxes.get(box);
  if (!box.isConnected || !english) return;
  own.text = box.value;
  const typing = document.activeElement === box && Date.now() - own.typedAt < 600 ? box.selectionEnd : -1;
  own.mistakes = findMistakes(own.text, own).filter(({ to }) => to !== typing); // Not yet the word somebody is in the middle of.
  if (typing >= 0) { clearTimeout(own.timer); own.timer = setTimeout(() => check(box), 650); }
  if (own.mistakes.length) box.setAttribute('aria-invalid', 'spelling');
  else if (box.getAttribute('aria-invalid') === 'spelling') box.removeAttribute('aria-invalid');
  draw(box);
}

// All boxes again, for example after a word was ignored.
function checkAll() { if (typeof document !== 'undefined') document.querySelectorAll('textarea, input').forEach((box) => { if (boxes.has(box)) check(box); }); }

let menu = null;
const closeMenu = () => { menu?.remove(); menu = null; };

// Suggestions for the word the cursor is in.
function openMenu(box) {
  closeMenu();
  const own = boxes.get(box), at = box.selectionStart;
  if (!own?.spots?.length || at !== box.selectionEnd) return;
  const i = own.mistakes.findIndex(({ from, to }) => from <= at && at <= to), mistake = own.mistakes[i];
  if (!mistake) return;
  menu = document.createElement('div');
  menu.className = 'spelling-menu';
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', `Spelling of ${mistake.word}`);
  const add = (label, work, className = '') => { const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label, className }); button.addEventListener('click', () => { closeMenu(); box.focus(); work(); }); menu.append(button); };
  const offered = suggestWords(mistake.word, own);
  for (const word of offered) add(word, () => {
    box.setSelectionRange(mistake.from, mistake.to);
    if (!document.execCommand('insertText', false, word)) { box.setRangeText(word, mistake.from, mistake.to, 'end'); box.dispatchEvent(new Event('input', { bubbles: true })); }
    check(box);
  });
  if (!offered.length) menu.append(Object.assign(document.createElement('span'), { textContent: 'No suggestions' }));
  add('Ignore', () => { ignored.add(plain(mistake.word).replace(/'s?$/, '')); try { localStorage.setItem(IGNORED, JSON.stringify([...ignored])); } catch {} checkAll(); }, 'spelling-ignore');
  menu.addEventListener('pointerdown', (event) => event.preventDefault()); // The text box keeps the cursor.
  document.body.append(menu);
  const edge = box.getBoundingClientRect(), spot = own.spots[i].at(-1), size = menu.getBoundingClientRect();
  const word = { left: edge.left + box.clientLeft + spot.left, top: edge.top + box.clientTop + spot.top - (box.tagName === 'INPUT' ? 0 : box.scrollTop), bottom: edge.top + box.clientTop + spot.bottom - (box.tagName === 'INPUT' ? 0 : box.scrollTop) };
  menu.style.left = `${Math.max(8, Math.min(word.left, innerWidth - size.width - 8))}px`;
  menu.style.top = `${word.bottom + size.height + 8 > innerHeight ? word.top - size.height - 6 : word.bottom + 6}px`;
}

/** Checks what is in a text box now and from now on. */
export function checkSpelling(box, { people = false } = {}) {
  if (!resized) watch();
  boxes.set(box, { people, text: '', mistakes: [], spots: [], width: box.clientWidth, typedAt: 0, timer: null });
  box.addEventListener('input', () => { boxes.get(box).typedAt = Date.now(); closeMenu(); start(box); });
  box.addEventListener('blur', () => { check(box); closeMenu(); });
  if (box.tagName === 'INPUT') box.addEventListener('scroll', () => { if (boxes.get(box).mistakes.length) draw(box); });
  box.addEventListener('click', () => openMenu(box));
  box.addEventListener('keyup', (event) => { if (event.key === 'Escape') closeMenu(); else if (/^(Arrow|Home|End)/.test(event.key)) openMenu(box); });
  resized.observe(box);
  if (box.value.trim()) start(box);
}

// The word list is fetched when there is something to check, not on every page.
async function start(box) {
  if (!english && !(await loadDictionary())) return;
  box.spellcheck = false; // One red line is enough.
  check(box);
}

// Set up with the first text box.
function watch() {
  resized = new ResizeObserver((entries) => { for (const { target } of entries) { const own = boxes.get(target); if (own.width !== target.clientWidth) { own.width = target.clientWidth; draw(target); } } });
  document.fonts?.addEventListener('loadingdone', () => document.querySelectorAll('.has-mistakes').forEach(draw));
  // Some boxes are filled in from another one, such as a training that is named after its equipment.
  document.addEventListener('input', ({ target }) => { for (const box of target.closest('form')?.querySelectorAll('textarea, input') || []) if (boxes.has(box) && boxes.get(box).text !== box.value) start(box); });
  document.addEventListener('scroll', closeMenu, true);
  document.addEventListener('pointerdown', (event) => { if (menu && !menu.contains(event.target)) closeMenu(); }, true);
}
