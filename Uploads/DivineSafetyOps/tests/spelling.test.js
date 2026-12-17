import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The dictionaries, as the browser gets them. `npm test` makes them first.
globalThis.fetch = async (url) => new Response(await readFile(new URL(url.pathname, 'file://')));
const { loadDictionary, findMistakes, suggestWords } = await import('../public/spelling.js');
assert.equal(await loadDictionary(), true);
const wrong = (text, options) => findMistakes(text, options).map((m) => m.word);

test('misspelled words are found, and only those', () => {
  assert.deepEqual(findMistakes('Hydralic Press'), [{ from: 0, to: 8, word: 'Hydralic' }]);
  assert.deepEqual(wrong('Band Saw, Lathe and the Oprator’s forklfit'), ['Oprator’s', 'forklfit']);
  for (const fine of ['Lockout/Tagout Authorized Employee', 'OSHA 1910.147 LOTO on press #4', 'See a.b@example.com or https://example.com/wrng', 'Deburr the workpiece; don’t remove the guard.', "The operator's PPE", 'Haas CNC mill AB-120x', 'Powered Industrial Truck Operator', '']) assert.deepEqual(wrong(fine), [], fine);
  assert.deepEqual(wrong('HYDRALIC PRESS'), ['HYDRALIC']);
  assert.deepEqual(wrong('El operador debe llevar gafas y guantes'), [], 'another language is not a row of mistakes');
});

test('words made of other words are fine without anybody keeping a list, and misspelled ones still are not', () => {
  for (const fine of ['tagout', 'Recordkeeping', 'facepieces', 'bloodborne', 'onboarding', 'walkthrough', 'reinspection', 'jobsite', 'crewmember', 'deburr', 'retorque', 'Toeboard', 'stormwater']) assert.deepEqual(wrong(`the ${fine} of it`), [], fine);
  for (const bad of ['forklfit', 'maintenence', 'equiptment', 'bandsaww', 'retrainng', 'Lathee', 'grider', 'weldor']) assert.deepEqual(wrong(`the ${bad} of it`), [bad]);
});

test('names are fine in a name field, and misspelled ones are not', () => {
  for (const name of ['Ana', 'Florez', 'Diaz', "O'Brien", 'Garcia-Lopez', 'b', 'Park']) assert.deepEqual(wrong(name, { people: true }), [], name);
  assert.deepEqual(['Jonnathan', 'Smithh'].flatMap((name) => wrong(name, { people: true })), ['Jonnathan', 'Smithh']);
  assert.deepEqual(wrong('Ask Diaz about it'), []);
});

test('suggestions start with what was most likely meant, written the same way', () => {
  assert.deepEqual(['Hydralic', 'OPRATOR', 'recieve', 'saftey', 'Machien'].map((word) => suggestWords(word)[0]), ['Hydraulic', 'OPERATOR', 'receive', 'safety', 'Machine']);
  assert.equal(suggestWords('Jonnathan', { people: true })[0], 'Jonathan');
  assert.deepEqual(suggestWords('qqqqxzv'), []);
});
