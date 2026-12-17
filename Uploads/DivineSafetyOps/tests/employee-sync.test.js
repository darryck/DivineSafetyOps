import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { EMPLOYEE_SOURCES, EmployeeSourceError, downloadLink, guessColumns, loadEmployees, parseCsv, readDate, readTable, resolveManagers, toPerson } from '../src/employee-sync.js';

const bytes = (text) => new TextEncoder().encode(text);
const answer = (body, headers = {}) => ({ bytes: typeof body === 'string' ? bytes(body) : body instanceof Uint8Array ? body : bytes(JSON.stringify(body)), headers: new Headers(headers) });
const fakeNetwork = (routes) => {
  const calls = [];
  return { calls, request: async (url, init = {}) => { calls.push({ url, init }); const found = Object.entries(routes).find(([part]) => url.includes(part)); if (!found) throw new Error(`unexpected ${url}`); return typeof found[1] === 'function' ? found[1](url, init) : answer(found[1]); } };
};

test('headings from different HR systems are matched to the right fields', () => {
  assert.deepEqual(guessColumns(['Emp ID', 'Legal First Name', 'Last_Name', 'Work E-mail Address', 'Position Title', 'Home Department', 'Plant', 'Supervisor', 'Date of Hire', 'Term Date', 'Shirt size']), {
    employeeId: 'Emp ID', firstName: 'Legal First Name', lastName: 'Last_Name', email: 'Work E-mail Address', jobTitle: 'Position Title', department: 'Home Department', location: 'Plant', manager: 'Supervisor', startDate: 'Date of Hire', lastDay: 'Term Date' });
  assert.deepEqual([guessColumns(['Manager Name', 'Manager ID']).manager, guessColumns(['Employee Name']).fullName], ['Manager ID', 'Employee Name']);
});

test('dates are read however the spreadsheet writes them', () => {
  for (const [input, output] of [['2026-12-20', '2026-12-20'], ['2026-12-20T00:00:00.000Z', '2026-12-20'], ['12/20/2026', '2026-12-20'], ['1/5/26', '2026-01-05'], ['20.12.2026', '2026-12-20'], ['20261220', '2026-12-20'], ['46376', '2026-12-20'], ['Dec 20, 2026', '2026-12-20'], ['20-Dec-2026', '2026-12-20'], ['', ''], ['0000-00-00', ''], ['02/30/2026', null], ['soon', null]]) assert.equal(readDate(input), output, input);
});

test('names, status and last day become one clean person', () => {
  const one = (raw) => toPerson(raw).person;
  assert.deepEqual((({ firstName, middleName, lastName }) => [firstName, middleName, lastName])(one({ fullName: 'Lopez, Maria Elena' })), ['Maria', 'Elena', 'Lopez']);
  assert.deepEqual((({ firstName, middleName, lastName }) => [firstName, middleName, lastName])(one({ fullName: 'Maria Elena Lopez' })), ['Maria', 'Elena', 'Lopez']);
  const status = (value) => one({ firstName: 'A', lastName: 'B', status: value }).active;
  assert.deepEqual(['Active', 'A', '', 'Leave of absence', 'n/a', 'TRUE'].map(status), [true, true, true, true, true, true]);
  assert.deepEqual(['Terminated', 'T', 'Inactive', 'FALSE', 'No', 'Retired'].map(status), [false, false, false, false, false, false]);
  assert.match(toPerson({ firstName: 'A', lastName: 'B', lastDay: 'next week' }).problem, /last day that cannot be read/, 'an unreadable last day is reported, never ignored');
  assert.match(toPerson({ firstName: 'Cher' }).problem, /no last name/);
});

test('CSV files with quotes, other separators and odd encodings are read', async () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, ""y""","1\n2"\r\n'), [['a', 'b'], ['x, "y"', '1\n2']]);
  assert.deepEqual((await readTable(bytes('\ufeffFirst Name;Last Name\nJosé;Núñez\n\n'))).rows, [['José', 'Núñez']]);
  assert.deepEqual((await readTable(Uint8Array.from([...bytes('First Name,Last Name\nJos'), 0xe9, ...bytes(',N')]))).rows, [['José', 'N']]);
});

test('an Excel workbook from an HR export is read by sheet, with titles above the headings', async () => {
  const file = new Uint8Array(await readFile(new URL('./fixtures/employees.xlsx', import.meta.url)));
  const loaded = await loadEmployees('SHARED_LINK', { config: { url: 'https://files.example.com/staff.xlsx', sheet: 'staff' }, secret: '', request: async () => ({ bytes: file, headers: new Headers() }) });
  assert.deepEqual(loaded.problems, []);
  assert.deepEqual(loaded.people.map((p) => [p.employeeId, p.firstName, p.middleName, p.lastName, p.department, p.location, p.startDate, p.lastDay, p.active]), [
    ['1001', 'Sam', '', 'Operator', 'Press & Stamping', 'North', '2020-03-02', null, true], ['1002', 'José', 'María', 'Núñez', 'Fabrication', 'North', '2024-11-18', '2031-01-31', true], ['1003', 'Kim', '', 'Park', 'Shipping', 'Dock 9', '2023-05-01', null, true]]);
  assert.deepEqual([...resolveManagers(loaded.people)], [['1002', '1001'], ['1003', '1001']], 'by employee ID and by "Last, First"');
  await assert.rejects(readTable(file, { sheet: 'Payroll' }), /no sheet named “Payroll”.*Notes, Staff/);
});

test('files that are not what they should be are explained', async () => {
  await assert.rejects(readTable(bytes('<!DOCTYPE html><html>Sign in</html>')), /web page instead of the file/);
  await assert.rejects(readTable(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0])), /old \.xls/);
  await assert.rejects(readTable(bytes('{"total":0}')), /no list of employees/);
  await assert.rejects(readTable(new Uint8Array()), /empty/);
  await assert.rejects(readTable(Uint8Array.from([0x50, 0x4b, 3, 4, ...new Array(40).fill(0)])), EmployeeSourceError);
});

test('share links become download links', () => {
  assert.equal(downloadLink('https://docs.google.com/spreadsheets/d/abc-123/edit?usp=sharing#gid=77'), 'https://docs.google.com/spreadsheets/d/abc-123/export?format=csv&gid=77');
  assert.equal(downloadLink('https://docs.google.com/spreadsheets/d/abc-123/edit', { sheet: 'Staff' }), 'https://docs.google.com/spreadsheets/d/abc-123/export?format=xlsx');
  assert.equal(downloadLink('https://docs.google.com/spreadsheets/d/e/2PACX-x/pub?output=csv'), 'https://docs.google.com/spreadsheets/d/e/2PACX-x/pub?output=csv');
  assert.equal(downloadLink('https://www.dropbox.com/scl/fi/x/staff.xlsx?rlkey=k&dl=0'), 'https://www.dropbox.com/scl/fi/x/staff.xlsx?rlkey=k&dl=1');
  assert.equal(downloadLink('https://acme.sharepoint.com/:x:/s/hr/EabC?e=1'), 'https://acme.sharepoint.com/:x:/s/hr/EabC?e=1&download=1');
  assert.throws(() => downloadLink('staff.xlsx'), /full link/);
});

test('private SharePoint and Google files are opened with the credentials IT provides', async () => {
  const csv = 'First Name,Last Name\nAna,Flores\n';
  let net = fakeNetwork({ 'login.microsoftonline.com/tenant-1/': { access_token: 'ms' }, 'graph.microsoft.com/v1.0/shares/u!': () => answer(csv) });
  let loaded = await loadEmployees('MICROSOFT_FILE', { config: { url: 'https://acme.sharepoint.com/x', tenantId: 'tenant-1', clientId: 'app' }, secret: 's3cret', request: net.request });
  assert.deepEqual([loaded.people.length, net.calls[1].init.headers.authorization, net.calls[1].url.endsWith('/driveItem/content')], [1, 'Bearer ms', true]);
  const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: Uint8Array.from([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64')}\n-----END PRIVATE KEY-----\n`;
  net = fakeNetwork({ 'oauth2.googleapis.com/token': { access_token: 'goog' }, 'googleapis.com/drive/v3/files/FILE_ID_12345/export': () => answer(csv) });
  loaded = await loadEmployees('GOOGLE_FILE', { config: { url: 'https://docs.google.com/spreadsheets/d/FILE_ID_12345/edit' }, secret: JSON.stringify({ client_email: 'sync@x.iam', private_key: pem }), request: net.request });
  assert.deepEqual([loaded.people[0].lastName, net.calls[1].init.headers.authorization], ['Flores', 'Bearer goog']);
  await assert.rejects(loadEmployees('GOOGLE_FILE', { config: { url: 'https://docs.google.com/spreadsheets/d/FILE_ID_12345/edit' }, secret: 'oops', request: net.request }), /whole key file/);
});

test('each HR platform is read into the same fields', async () => {
  const load = (source, config, routes, secret = 'key') => { const net = fakeNetwork(routes); return loadEmployees(source, { config, secret, request: net.request }).then((loaded) => ({ ...loaded, calls: net.calls })); };
  const brief = (p) => [p.externalId, p.employeeId, `${p.firstName} ${p.lastName}`, p.email, p.jobTitle, p.department, p.location, p.manager, p.startDate, p.lastDay, p.active];
  let r = await load('BAMBOOHR', { company: 'acme' }, { '/gateway.php/acme/v1/reports/custom': { fields: [], employees: [{ id: '7', employeeNumber: '1007', firstName: 'Ana', lastName: 'Flores', workEmail: 'Ana@Acme.com', jobTitle: 'Welder', department: 'Fab', location: 'North', supervisorEId: '1001', hireDate: '2024-01-02', terminationDate: '0000-00-00', status: 'Active' }] } });
  assert.deepEqual(brief(r.people[0]), ['7', '1007', 'Ana Flores', 'ana@acme.com', 'Welder', 'Fab', 'North', '1001', '2024-01-02', null, true]);
  assert.equal(r.calls[0].init.headers.authorization, `Basic ${btoa('key:x')}`);
  assert.equal(r.columns, null, 'there is nothing to match by hand');
  r = await load('RIPPLING', {}, { 'employees/include_terminated?limit=100&offset=0': [{ id: 'r1', name: 'Bo Reed', workEmail: 'bo@acme.com', title: 'Packer', department: 'Ship', workLocation: { city: 'Joplin' }, manager: 'r2', startDate: '2023-02-03', endDate: '2026-01-31', roleState: 'TERMINATED' }] });
  assert.deepEqual(brief(r.people[0]), ['r1', '', 'Bo Reed', 'bo@acme.com', 'Packer', 'Ship', 'Joplin', 'r2', '2023-02-03', '2026-01-31', false]);
  r = await load('HIBOB', { username: 'svc' }, { 'hibob.com/v1/people/search': { employees: [{ id: 'h1', firstName: 'Cy', surname: 'Dee', email: 'cy@acme.com', work: { employeeIdInCompany: 12, title: 'Clerk', department: 'Office', site: 'HQ', startDate: '2022-01-01', reportsTo: { id: 'h2' } }, internal: { status: 'Active' } }] } });
  assert.deepEqual(brief(r.people[0]), ['h1', '12', 'Cy Dee', 'cy@acme.com', 'Clerk', 'Office', 'HQ', 'h2', '2022-01-01', null, true]);
  const okta = (id) => [{ id, status: id === 'o2' ? 'SUSPENDED' : 'ACTIVE', profile: { firstName: 'Di', lastName: id, email: `${id}@acme.com`, employeeNumber: id } }];
  r = await load('OKTA', { domain: 'https://acme.okta.com/' }, { 'after=2': () => answer(okta('o2')), 'acme.okta.com/api/v1/users?limit=200': () => answer(okta('o1'), { link: '<https://acme.okta.com/api/v1/users?after=2>; rel="next"' }) });
  assert.deepEqual(r.people.map((p) => [p.externalId, p.active]), [['o1', true], ['o2', false]]);
  r = await load('MICROSOFT_ENTRA', { tenantId: 't', clientId: 'c' }, { 'login.microsoftonline.com': { access_token: 'x' }, 'graph.microsoft.com/v1.0/users': { value: [{ id: 'e1', givenName: 'Ed', surname: 'Fox', mail: 'ed@acme.com', manager: { id: 'e2' }, accountEnabled: false }, { id: 'room', displayName: 'Meeting room 1' }] } });
  assert.deepEqual(r.people.map((p) => [p.externalId, p.manager, p.active]), [['e1', 'e2', false]], 'rooms are not people');
  r = await load('REPORT', { url: 'https://hr.acme.com/report', auth: 'BASIC', username: 'isu' }, { 'hr.acme.com': { Report_Entry: [{ Employee_ID: '5', Worker: { First_Name: 'Gil' }, 'Last Name': 'Hay', Position: 'Lead' }] } }, 'pw');
  assert.deepEqual([r.headings, r.calls[0].init.headers.authorization], [['Employee_ID', 'Worker.First_Name', 'Last Name', 'Position'], `Basic ${btoa('isu:pw')}`]);
  const matched = await load('REPORT', { url: 'https://hr.acme.com/report', auth: 'NONE', columns: { firstName: 'Worker.First_Name', jobTitle: '' } }, { 'hr.acme.com': { Report_Entry: [{ Employee_ID: '5', Worker: { First_Name: 'Gil' }, 'Last Name': 'Hay', Position: 'Lead' }] } });
  assert.deepEqual([matched.people[0].firstName, matched.people[0].jobTitle], ['Gil', ''], 'columns can be matched, or left out, by hand');
  for (const [id, source] of Object.entries(EMPLOYEE_SOURCES)) assert.ok(source.label && source.help && source.fields.length && source.load, id);
});

test('someone listed twice is reported once and synced once', async () => {
  const loaded = await loadEmployees('SHARED_LINK', { config: { url: 'https://x.example.com/a.csv' }, request: async () => answer('Employee ID,First Name,Last Name\n1,Ana,Flores\n1,Ana,Flores\n,,\n2,Bo,\n') });
  assert.equal(loaded.people.length, 1);
  assert.deepEqual(loaded.rejected.map((x) => [x.key, x.problem]), [['id:2|bo', 'Row 5 has no last name.']], 'a row that cannot be used waits for a person');
  assert.deepEqual(loaded.problems, ['Ana Flores is listed 2 times with employee ID 1. The first row was used.']);
});
