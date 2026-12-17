import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { EMPLOYEE_COLUMNS, employeesFromTable, entryKey, parseCsv, readTable, sheetNames, toPerson } from '../src/employee-sync.js';
import { IMPORTS, columnsToRemember, headingKey, listKey, matchColumns, readListRows, sampleValues, splitCell } from '../src/list-import.js';

const bytes = (text) => new TextEncoder().encode(text);
const table = (text, options = {}) => readTable(typeof text === 'string' ? bytes(text) : text, { fields: IMPORTS.EQUIPMENT.fields, ...options });
const names = async (text, type = 'DEPARTMENT', options = {}) => {
  const t = await table(text, { fields: IMPORTS[type].fields, ...options }), { columns } = matchColumns(t, IMPORTS[type].fields, { header: options.header });
  return readListRows(t, columns);
};

test('a CSV file reads the same however it was written', async () => {
  const expected = [['Equipment', 'Department'], ['Press, large', 'Say "Fab"'], ['Saw', 'Ship']];
  const plain = 'Equipment,Department\n"Press, large","Say ""Fab"""\nSaw,Ship\n';
  const ways = {
    'plain': plain, 'Windows line ends': plain.replaceAll('\n', '\r\n'), 'old Mac line ends': plain.replaceAll('\n', '\r'), 'no line end at the end': plain.trimEnd(), 'semicolons': 'Equipment;Department\n"Press, large";"Say ""Fab"""\nSaw;Ship',
    'tabs': 'Equipment\tDepartment\nPress, large\t"Say ""Fab"""\nSaw\tShip', 'bars': 'Equipment|Department\nPress, large|"Say ""Fab"""\nSaw|Ship', 'a line that names the separator': 'sep=;\nEquipment;Department\n"Press, large";"Say ""Fab"""\nSaw;Ship', 'spaces before quotes': 'Equipment,Department\n "Press, large", "Say ""Fab"""\nSaw,Ship'
  };
  for (const [what, text] of Object.entries(ways)) assert.deepEqual(parseCsv(text), expected, what);
  // A separator inside quotes says nothing about the file, however often it is there.
  assert.deepEqual(parseCsv('"a;b;c;d",x\n"e;f;g;h",y'), [['a;b;c;d', 'x'], ['e;f;g;h', 'y']]);
  assert.deepEqual(parseCsv('Name,Note\nA,"two\nlines"\nB,x'), [['Name', 'Note'], ['A', 'two\nlines'], ['B', 'x']]);
  assert.throws(() => parseCsv('Name,Note\nA,"never closed\nB,x\nC,y'), /opens in row 2 is never closed/);
  // Alphabets and encodings.
  const word = 'Department\nMontaje Ñandú\n';
  const utf16 = (little) => { const out = new Uint8Array(2 + word.length * 2), view = new DataView(out.buffer); out.set(little ? [0xff, 0xfe] : [0xfe, 0xff]); [...word].forEach((c, i) => view.setUint16(2 + i * 2, c.charCodeAt(0), little)); return out; };
  const latin = Uint8Array.from([...word], (c) => c.charCodeAt(0));
  for (const [what, data] of Object.entries({ 'UTF-8': bytes(word), 'UTF-8 with a mark': bytes(`\ufeff${word}`), 'UTF-16 LE': utf16(true), 'UTF-16 BE': utf16(false), 'Windows-1252': latin })) assert.deepEqual((await names(data)).entries.map((e) => e.name), ['Montaje Ñandú'], what);
  assert.deepEqual((await names('部門\n製造\n', 'DEPARTMENT', { header: false })).entries, [], 'without a choice nothing is taken for granted');
});

test('the row with the column names is found, and files that are no lists are refused', async () => {
  const t = await table('Equipment list 2026,,\n\n,,\nMachine,Dept,Notes\nPress,Fab,old\n\nSaw,Ship,\n');
  assert.deepEqual([t.headings, t.rows.length, t.rowNumbers], [['Machine', 'Dept', 'Notes'], 2, [5, 7]], 'below a title and blank lines');
  assert.deepEqual((await table('Staff of 2026\nApparat;Abteilung\nPresse;Fertigung')).headings, ['Apparat', 'Abteilung'], 'names nobody knows are still below the title');
  assert.deepEqual((await table('x;y\nApparat;Abteilung\nPresse;Fertigung', { knows: (cell) => cell === 'Apparat' })).headings, ['Apparat', 'Abteilung'], 'a name matched before is known');
  assert.deepEqual((await table('Name,Name,,Name\na,b,c,d')).headings, ['Name', 'Name (2)', 'Column 3', 'Name (3)'], 'columns with one name or none are told apart');
  assert.deepEqual((await table('Equipment\nPress,extra,cells')).headings, ['Equipment', 'Column 2', 'Column 3'], 'rows may be longer than the heading');
  const bare = await table('Press,Fab\nSaw,Ship', { header: false });
  assert.deepEqual([bare.headings, bare.rows.length, bare.rowNumbers], [['Column 1', 'Column 2'], 2, [1, 2]]);
  assert.equal((await table('Equipment,Department\n')).rows.length, 0);
  await assert.rejects(table(''), /empty/);
  await assert.rejects(table('<!doctype html><html><body>Sign in</body></html>'), /web page/);
  await assert.rejects(table('%PDF-1.7 something'), /not a spreadsheet/);
  await assert.rejects(table(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0])), /not a spreadsheet/);
  await assert.rejects(table(Uint8Array.from([65, 0, 0, 7, 66, 44, 0, 9, 1, 2])), /not a spreadsheet/);
  await assert.rejects(table(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0])), /old \.xls/);
  await assert.rejects(table(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0])), /damaged/);
  const excel = new Uint8Array(await readFile(new URL('./fixtures/employees.xlsx', import.meta.url)));
  assert.ok((await sheetNames(excel)).length >= 1);
  assert.deepEqual(await sheetNames(bytes('a,b')), []);
});

test('columns are matched by what was chosen, then by what was chosen before, then by their name', async () => {
  const { fields } = IMPORTS.EQUIPMENT, t = await table('Machine,Dept,Wer,Kurs\nPress,Fab,Operator,LOTO\nSaw,Fab,Clerk,\n');
  const auto = matchColumns(t, fields);
  assert.deepEqual(auto, { columns: { name: 'Machine', department: 'Dept' }, from: { name: 'GUESSED', department: 'GUESSED' } });
  const chosen = matchColumns(t, fields, { chosen: { name: 'Machine', department: '', jobType: 'Wer', training: 'Kurs' } });
  assert.deepEqual(chosen.columns, { name: 'Machine', jobType: 'Wer', training: 'Kurs' });
  const keep = columnsToRemember(t, chosen.columns, auto.columns);
  assert.deepEqual(keep, [{ key: 'machine', field: 'name' }, { key: 'dept', field: '' }, { key: 'wer', field: 'jobType' }, { key: 'kurs', field: 'training' }], 'also that Dept was left out on purpose');
  // Another file with those columns, in another order and written differently.
  const remembered = new Map(keep.map(({ key, field }) => [key, field])), later = await table('KURS,Dept,WER,Machine,Department\na,b,c,d,e\n', { knows: (cell) => remembered.has(cell.toLowerCase()) });
  assert.deepEqual(matchColumns(later, fields, { remembered }), { columns: { name: 'Machine', jobType: 'WER', training: 'KURS', department: 'Department' }, from: { name: 'REMEMBERED', jobType: 'REMEMBERED', training: 'REMEMBERED', department: 'GUESSED' } });
  // Two columns remembered for one field: the latest choice wins, and the other is free for its own name.
  const both = new Map([['anlage', 'name'], ['machine', 'name']]);
  assert.equal(matchColumns(await table('Machine,Anlage\na,b'), fields, { remembered: both }).columns.name, 'Anlage');
  // A column that lost its place to a better one is not remembered as unwanted.
  const ids = await table('ID,Employee ID,First name,Last name\n1,2,a,b', { fields: EMPLOYEE_COLUMNS }), before = matchColumns(ids, EMPLOYEE_COLUMNS).columns;
  assert.equal(before.employeeId, 'Employee ID');
  assert.deepEqual(columnsToRemember(ids, { ...before, employeeId: 'ID' }, before).find((x) => x.key === 'employee id'), undefined);
  assert.equal(matchColumns(ids, EMPLOYEE_COLUMNS, { remembered: new Map([['id', 'employeeId']]) }).columns.employeeId, 'ID');
  assert.throws(() => matchColumns(t, fields, { chosen: { name: 'Machine', training: 'Machine' } }), /chosen twice/);
  assert.throws(() => matchColumns(t, fields, { chosen: { name: 'Gone' } }), /no column “Gone”/);
  assert.deepEqual(matchColumns(t, fields, { chosen: { name: 'Machine', role: 'Wer', __proto__: null } }).columns, { name: 'Machine' }, 'only fields there are');
  // Without names, columns are remembered by their place in a file of the same shape.
  const bare = await table('Press,Fab\nSaw,Ship', { header: false });
  assert.deepEqual(matchColumns(bare, fields, { header: false }).columns, {});
  const places = columnsToRemember(bare, { name: 'Column 1', department: 'Column 2' }, {}, false);
  assert.deepEqual(places, [{ key: '#1 of 2', field: 'name' }, { key: '#2 of 2', field: 'department' }]);
  assert.deepEqual(matchColumns(bare, fields, { header: false, remembered: new Map(places.map((p) => [p.key, p.field])) }).columns, { name: 'Column 1', department: 'Column 2' });
  assert.equal(headingKey(await table('Equipment,\nPress,x'), 'Column 2'), null, 'a column without a name is not remembered');
  assert.deepEqual(sampleValues(t, 'Dept'), ['Fab'], 'each example once');
});

test('a list takes each name once, and says what it could not use', async () => {
  const r = await names('Department\n Manufacturing \nmanufacturing\nMANUFACTURING\n\n"Shipping, Receiving"\nQuality\u00a0 Control\n\u200bQuality Control\n=SUM(A1)\n' + 'x'.repeat(81) + '\n');
  assert.deepEqual(r.entries.map((e) => e.name), ['Manufacturing', 'Shipping, Receiving', 'Quality Control', '=SUM(A1)']);
  assert.equal(r.repeated, 3);
  assert.match(r.problems.join(), /Row 10 was left out: “x+…” is longer than 80/);
  assert.equal(listKey('ÉCOLE  Nord'), listKey('école nord'), 'also outside English');
  const t = await table('Equipment,Department,Job type,Training\nPress,Fab; Tool room,Operator,LOTO|Press safety\nPRESS,Fab,"Clerk\nLead",\nPress,Fab,Operator,loto\n,Fab,,\nSaw,n/a,-,None\n');
  const e = readListRows(t, matchColumns(t, IMPORTS.EQUIPMENT.fields).columns);
  assert.deepEqual(e.entries, [{ name: 'Press', users: [{ department: 'Fab', jobType: 'Operator' }, { department: 'Tool room', jobType: 'Operator' }, { department: 'Fab', jobType: 'Clerk' }, { department: 'Fab', jobType: 'Lead' }], trainings: ['LOTO', 'Press safety'] }, { name: 'Saw', users: [], trainings: [] }]);
  assert.match(e.problems.join(), /has no equipment name/);
  const known = new Set(['shipping, receiving', 'fab', 'paint'].map(listKey));
  assert.deepEqual([splitCell('Shipping, Receiving', known), splitCell('Fab, Paint', known), splitCell('Fab, Unknown', known), splitCell('Fab;Fab; ', known), splitCell(undefined)], [['Shipping, Receiving'], ['Fab', 'Paint'], ['Fab, Unknown'], ['Fab'], []], 'a comma only separates what is known to be separate');
});

test('employee rows: cells that say nothing, values Excel changed, and rows that need a person', async () => {
  const one = (raw) => toPerson({ firstName: 'Ana', lastName: 'Flores', ...raw });
  assert.deepEqual((({ employeeId, email, department, manager, startDate, lastDay }) => [employeeId, email, department, manager, startDate, lastDay])(one({ employeeId: '#N/A', email: 'none', department: 'N/A', manager: '-', startDate: 'n/a', lastDay: 'TBD' }).person), ['', '', '', '', null, null]);
  assert.equal(toPerson({ firstName: 'Zed', lastName: 'Null' }).person.lastName, 'Null', 'but it can be a name');
  assert.match(one({ employeeId: '1.23457E+11' }).problem, /Excel shortened/);
  assert.deepEqual(one({ startDate: 'spring', email: 'ana at x' }).warnings, ['the start date “spring” cannot be read', '“ana at x” is not an email address']);
  assert.deepEqual([toPerson({ firstName: 'Ana' }).problem, toPerson({ lastName: 'Flores' }).problem, toPerson({ email: 'a@x.com' }).problem], ['has no last name', 'has no first name', 'has no first and last name']);
  const t = await table('Employee ID,First name,Last name,Email,Dept\n1,Ana,Flores,ana@x.com,Fab\n2,Bo,,bo@x.com,Fab\n3,Cy,Dee,,\n3,Di,Ng,,\n,Pat,Doe,,Fab\n,Pat,Doe,,Ship\n,,,,\n', { fields: EMPLOYEE_COLUMNS });
  const { columns } = matchColumns(t, EMPLOYEE_COLUMNS);
  let r = employeesFromTable(t, columns);
  assert.deepEqual([r.people.map((p) => p.firstName), r.rejected.map((x) => x.key)], [['Ana'], ['id:2|bo', 'id:3|cy dee', 'id:3|di ng', '|pat doe', '|pat doe|2']]);
  assert.ok(r.held.includes('2') && r.held.includes('3'), 'they are on the list all the same');
  // Corrections apply to that entry only, and only while the list still says the same.
  const corrections = new Map([['id:2|bo', { lastName: { from: '', to: 'Reed' } }], ['id:3|di ng', { employeeId: { from: '3', to: '4' } }], ['|pat doe', { employeeId: { from: '', to: '50' } }], ['|pat doe|2', { employeeId: { from: '', to: '51' } }]]);
  r = employeesFromTable(t, columns, { corrections });
  assert.deepEqual([r.people.map((p) => [p.employeeId, p.firstName, p.lastName]), r.rejected.length], [[['1', 'Ana', 'Flores'], ['2', 'Bo', 'Reed'], ['3', 'Cy', 'Dee'], ['4', 'Di', 'Ng'], ['50', 'Pat', 'Doe'], ['51', 'Pat', 'Doe']], 0]);
  const changed = await table('Employee ID,First name,Last name\n2,Bo,Carter\n', { fields: EMPLOYEE_COLUMNS });
  assert.equal(employeesFromTable(changed, matchColumns(changed, EMPLOYEE_COLUMNS).columns, { corrections }).people[0].lastName, 'Carter');
  assert.equal(entryKey({ employeeId: ' 7 ', firstName: 'ANA', lastName: ' Flores' }), 'id:7|ana flores');
});
