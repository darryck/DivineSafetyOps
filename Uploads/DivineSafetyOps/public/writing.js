// Writing help: spelling is checked wherever people write, and long text gets the room it needs.
//
// Free text is written in text areas, also when it is one line: that is where misspelled words can be underlined (spelling.js).
// A one-line text area behaves like an input in every other way: one line of text, and Enter sends the form.
import { checkSpelling } from './spelling.js?v=20261230-training-v13';

// Everything somebody types is checked, without a list of fields anywhere. A field says for itself when it is different, with the
// standard attributes: spellcheck="false" for IDs, codes and the like, and autocapitalize="words" for names of people.
const attribute = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** Turns the free-text inputs in a piece of markup into one-line text areas. */
export function writable(markup) {
  return markup.replace(/<input\b((?:"[^"]*"|[^">])*)>/g, (tag, all) => {
    const attributes = all.replace(/\s*\/?\s*$/, '');
    const type = attribute(tag, 'type') || 'text';
    // What browsers fill in by themselves, choices from a list, and fields with a fixed pattern stay inputs.
    if (type !== 'text' || attribute(tag, 'spellcheck') === 'false' || /\s(list|pattern|readonly|disabled|data-plain)\b/.test(attributes) || !['off', undefined].includes(attribute(tag, 'autocomplete'))) return tag;
    return `<textarea rows="1" data-one-line${attributes.replace(/\s(?:type|value)="[^"]*"/g, '')}>${attribute(tag, 'value') || ''}</textarea>`;
  });
}

function helpWriting(field) {
  if (field.dataset.writing) return;
  field.dataset.writing = 'on';
  if (field.tagName !== 'TEXTAREA' && !(field.tagName === 'INPUT' && ['text', 'search'].includes(field.type))) return;
  const words = field.getAttribute('spellcheck') !== 'false', people = field.getAttribute('autocapitalize') === 'words' || /name|organization/.test(field.autocomplete), line = 'oneLine' in field.dataset || field.tagName === 'INPUT';
  field.spellcheck = words;
  field.setAttribute('autocorrect', words && !line ? 'on' : 'off'); // Names and titles are not changed while typing.
  if (words && !field.hasAttribute('autocapitalize')) field.setAttribute('autocapitalize', field.type === 'search' ? 'none' : 'sentences');
  if ('oneLine' in field.dataset) { field.setAttribute('aria-multiline', 'false'); field.setAttribute('enterkeyhint', 'done'); }
  if (field.tagName === 'TEXTAREA') growToFit(field);
  if (words && field.type !== 'search' && !field.readOnly && !field.disabled) checkSpelling(field, { people });
}

// Text boxes get taller as the text does, instead of scrolling inside a small window.
function growToFit(box) {
  if (!box.isConnected || !box.offsetParent) return; // Hidden for now; measured when it is used.
  const edges = box.offsetHeight - box.clientHeight;
  box.style.height = 'auto';
  box.style.height = `${box.scrollHeight + edges}px`;
}

export function watchWriting() {
  const look = (node) => { if (node.nodeType !== 1) return; if (node.matches('input, textarea')) helpWriting(node); node.querySelectorAll('input, textarea').forEach(helpWriting); };
  new MutationObserver((changes) => { for (const { addedNodes } of changes) addedNodes.forEach(look); }).observe(document.documentElement, { childList: true, subtree: true });
  look(document.documentElement);
  const isBox = ({ target }) => target.tagName === 'TEXTAREA', isLine = ({ target }) => target.tagName === 'TEXTAREA' && 'oneLine' in target.dataset;
  document.addEventListener('input', (event) => {
    if (!isBox(event)) return;
    // Text pasted into one line stays one line.
    if (isLine(event) && /[\r\n]/.test(event.target.value)) { const at = event.target.selectionEnd; event.target.value = event.target.value.replace(/\s*[\r\n]+\s*/g, ' '); event.target.setSelectionRange(at, at); }
    growToFit(event.target);
  });
  document.addEventListener('focusin', (event) => {
    if (!isBox(event)) return;
    growToFit(event.target);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || !isLine(event)) return;
    event.preventDefault();
    const { form } = event.target;
    if (event.target.closest('[data-keep-open]')) return; // Long, and sent with its button only.
    const button = form?.querySelector('button:not([type]), [type="submit"]') || (form?.id && document.querySelector(`[type="submit"][form="${form.id}"]`));
    if (button && !button.disabled) form.requestSubmit(button);
  });
  // A section that was just opened has boxes that could not be measured before.
  document.addEventListener('toggle', (event) => { if (event.target.open) event.target.querySelectorAll('textarea').forEach(growToFit); }, true);
  window.addEventListener('resize', () => document.querySelectorAll('textarea').forEach(growToFit));
}
