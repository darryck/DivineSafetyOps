// Reads employee lists from HR platforms and shared spreadsheets. No database here: the worker passes in `request`,
// which checks every address, follows redirects, limits the size and returns { bytes, type, headers }.
//
// Every source ends up as the same list of people:
//   { externalId, employeeId, firstName, middleName, lastName, email, jobTitle, department, location, manager,
//     startDate, lastDay, active }
// manager is whatever the source gives: an employee id, an internal id, an email address or a name.

export class EmployeeSourceError extends Error {}

// --- Columns ---

/** What a spreadsheet or report can contain, and the headings HR systems commonly use for it. Order is preference. */
export const EMPLOYEE_COLUMNS = [
  { field: 'employeeId', label: 'Employee ID', names: ['employeeid', 'employeenumber', 'employeeno', 'employeeidnumber', 'empid', 'empno', 'emplid', 'eeid', 'personnelnumber', 'workerid', 'associateid', 'filenumber', 'payrollid', 'badgenumber', 'externalid', 'id'] },
  { field: 'firstName', label: 'First name', names: ['firstname', 'legalfirstname', 'givenname', 'preferredfirstname', 'first'] },
  { field: 'middleName', label: 'Middle name', names: ['middlename', 'legalmiddlename', 'middleinitial', 'middle', 'mi'] },
  { field: 'lastName', label: 'Last name', names: ['lastname', 'legallastname', 'surname', 'familyname', 'last'] },
  { field: 'fullName', label: 'Full name (if first and last are not separate)', names: ['fullname', 'employeename', 'workername', 'displayname', 'legalname', 'name', 'employee', 'worker'] },
  { field: 'email', label: 'Work email', names: ['workemail', 'workemailaddress', 'businessemail', 'companyemail', 'primaryworkemail', 'emailaddress', 'email', 'mail', 'userprincipalname'] },
  { field: 'jobTitle', label: 'Job type', names: ['jobtype', 'jobtitle', 'positiontitle', 'businesstitle', 'position', 'title', 'job', 'jobname', 'jobprofile', 'jobdescription', 'role'] },
  { field: 'department', label: 'Department', names: ['department', 'departmentname', 'homedepartment', 'homedepartmentdescription', 'dept', 'division', 'team', 'orgunit', 'costcenter'] },
  { field: 'location', label: 'Location', names: ['location', 'worklocation', 'locationname', 'facility', 'plant', 'site', 'branch', 'office', 'officelocation', 'locationdescription'] },
  { field: 'manager', label: 'Reports to', names: ['managerid', 'manageremployeeid', 'managersemployeeid', 'supervisorid', 'supervisoreid', 'reportstoid', 'manageremail', 'supervisoremail', 'reportsto', 'manager', 'managername', 'supervisor', 'supervisorname', 'reportstoname'] },
  { field: 'startDate', label: 'Start date', names: ['startdate', 'hiredate', 'dateofhire', 'datehired', 'originalhiredate', 'joindate', 'hired'] },
  { field: 'lastDay', label: 'Last day', names: ['lastday', 'lastdaywithcompany', 'lastdayofwork', 'lastdayworked', 'lastworkingday', 'terminationdate', 'termdate', 'dateterminated', 'separationdate', 'leavedate', 'leavingdate', 'enddate'] }
];

// A file needs no status: somebody is active from their start date until their last day. HR platforms do say it themselves,
// because some of them switch an account off without a last day.
const STATUS_NAMES = ['employmentstatus', 'employeestatus', 'workerstatus', 'status', 'active', 'isactive'];

// A cell as people read it: no invisible characters, one space between words.
export const said = (value) => String(value ?? '').replace(/[\u200b-\u200d\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();

const key = (text) => String(text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Matches headings to fields. Each heading is used once. { field: heading } */
export function guessColumns(headings, fields = EMPLOYEE_COLUMNS) {
  const free = new Map(headings.filter((h) => key(h)).reverse().map((h) => [key(h), h]));
  const mapping = {};
  for (const { field, names } of fields) {
    const name = names.find((n) => free.has(n));
    if (name) { mapping[field] = free.get(name); free.delete(name); }
  }
  return mapping;
}

/** "12/20/2026", "2026-12-20", "Dec 20, 2026" and Excel day numbers become 2026-12-20. '' when empty, null when unreadable. */
export function readDate(value) {
  const text = String(value ?? '').trim();
  if (!text || /^0{4}-0{2}-0{2}/.test(text)) return '';
  const iso = (y, m, d) => { const date = new Date(Date.UTC(y, m - 1, d)); return date.getUTCMonth() === m - 1 && date.getUTCDate() === d && y > 1900 && y < 2200 ? date.toISOString().slice(0, 10) : null; };
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text) || /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(text);
  if (m) { const year = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return +m[1] > 12 ? iso(year, +m[2], +m[1]) : iso(year, +m[1], +m[2]); }
  if (/^\d{5}(\.\d+)?$/.test(text)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+text) * 86400000).toISOString().slice(0, 10);
  const parsed = /[a-z]{3}/i.test(text) ? Date.parse(`${text.replace(/\s+\d{1,2}:.*$/, '')} UTC`) : NaN;
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString().slice(0, 10);
}

// What people write in a cell that has nothing to say.
const NOTHING = /^(n\/?a|#n\/a|-+|none|null|nil|tbd|unknown|\?)$/i;

const LEFT = /^(terminated|term|inactive|left|leaver|former|separated|resigned|retired|dismissed|deceased|deprovisioned|disabled|suspended)\b|^(t|i|n|no|false|0)$/i;

function splitName(fullName) {
  const text = String(fullName || '').trim().replace(/\s+/g, ' ');
  if (text.includes(',')) { const [last, rest = ''] = text.split(',').map((p) => p.trim()); const [first = '', ...middle] = rest.split(' '); return { firstName: first, middleName: middle.join(' '), lastName: last }; }
  const words = text.split(' ').filter(Boolean);
  return { firstName: words[0] || '', middleName: words.slice(1, -1).join(' '), lastName: words.length > 1 ? words.at(-1) : '' };
}

/** Cleans one entry from any source. Returns { person } or { problem }. */
export function toPerson(raw) {
  const text = (value, max = 160) => said(value).slice(0, max);
  const fact = (value, max) => (NOTHING.test(said(value)) ? '' : text(value, max));
  const split = raw.firstName && raw.lastName ? {} : splitName(raw.fullName);
  const firstName = text(raw.firstName || split.firstName, 80), lastName = text(raw.lastName || split.lastName, 80), middleName = text(raw.middleName || (raw.firstName ? '' : split.middleName), 80);
  if (!firstName || !lastName) return { problem: `has no ${firstName ? 'last name' : lastName ? 'first name' : 'first and last name'}` };
  const employeeId = fact(raw.employeeId, 100);
  if (/^\d(\.\d+)?e\+\d+$/i.test(employeeId)) return { problem: `has an employee ID that Excel shortened: ${employeeId}` };
  const startDate = readDate(fact(raw.startDate)), lastDay = readDate(fact(raw.lastDay));
  if (lastDay === null) return { problem: `has a last day that cannot be read: ${text(raw.lastDay, 40)}` };
  const email = fact(raw.email, 254).toLowerCase();
  const goodEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : '';
  const warnings = [startDate === null ? `the start date “${text(raw.startDate, 40)}” cannot be read` : '', email && !goodEmail ? `“${text(email, 60)}” is not an email address` : ''].filter(Boolean);
  return { warnings, person: {
    // The HR platform's own key for this person never changes. A spreadsheet has none, so its ID, email or name stands in.
    stableKey: Boolean(text(raw.externalId, 200)), externalId: text(raw.externalId, 200) || employeeId || goodEmail || `${firstName} ${middleName} ${lastName}`.replace(/\s+/g, ' ').toLowerCase(), employeeId, firstName, middleName, lastName, email: goodEmail,
    jobTitle: fact(raw.jobTitle, 80), department: fact(raw.department, 80), location: fact(raw.location), manager: fact(raw.manager, 200), startDate: startDate || null, lastDay: lastDay || null, active: raw.active ?? !LEFT.test(text(raw.status))
  } };
}

// --- Files ---

function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

// The sign between the cells, counted outside quotation marks over the first lines. Excel sometimes names it in a line of its own.
function csvSeparator(text) {
  const named = /^sep=(.)\n/i.exec(text);
  if (named) return { separator: named[1], from: named[0].length };
  const counts = new Map([',', ';', '\t', '|'].map((s) => [s, 0]));
  for (let i = 0, lines = 0, quoted = false; i < text.length && lines < 10; i += 1) {
    if (text[i] === '"') quoted = !quoted;
    else if (!quoted && text[i] === '\n') lines += 1;
    else if (!quoted && counts.has(text[i])) counts.set(text[i], counts.get(text[i]) + 1);
  }
  return { separator: [...counts].sort((a, b) => b[1] - a[1])[0][0], from: 0 };
}

export function parseCsv(source) {
  const text = source.replace(/\r\n?/g, '\n'); // Windows, and very old Macs.
  const { separator, from } = csvSeparator(text);
  const rows = [];
  let row = [], cell = '', quoted = false, openedAt = 0;
  for (let i = from; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; openedAt = rows.length + 1; }
    else if (c === separator) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (quoted) throw new EmployeeSourceError(`A quotation mark that opens in row ${openedAt} is never closed, so the rest of the file cannot be read. Correct that row and try again.`);
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const MAX_UNPACKED_BYTES = 80 * 1024 * 1024;

// An .xlsx file is a zip of XML files. Only the parts with cell values are read.
async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new EmployeeSourceError('The spreadsheet is damaged or was not fully downloaded.');
  const files = new Map();
  for (let at = view.getUint32(end + 16, true), n = view.getUint16(end + 10, true); n > 0; n -= 1) {
    const nameLength = view.getUint16(at + 28, true);
    files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), start: view.getUint32(at + 42, true) });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async (name) => {
    const file = files.get(name);
    if (!file) return '';
    const from = file.start + 30 + view.getUint16(file.start + 26, true) + view.getUint16(file.start + 28, true);
    const data = bytes.subarray(from, from + file.size);
    if (file.method === 0) return new TextDecoder().decode(data);
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const decoder = new TextDecoder();
    let text = '', total = 0;
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      total += part.value.length;
      if (total > MAX_UNPACKED_BYTES) throw new EmployeeSourceError('The spreadsheet is too large.');
      text += decoder.decode(part.value, { stream: true });
    }
    return text + decoder.decode();
  };
}

const unescapeXml = (text) => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (_, hex, dec, name) => (name ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[name.toLowerCase()] : String.fromCodePoint(parseInt(hex || dec, hex ? 16 : 10))));
const attribute = (tag, name) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag); return m ? unescapeXml(m[1]) : ''; };
// Rich text is split into runs; the pronunciation guides in <rPh> are not part of the value.
const xmlText = (xml) => [...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g)].map((m) => unescapeXml(m[1] || '')).join('');

const workbookSheets = async (read) => [...(await read('xl/workbook.xml')).matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)].map(([tag]) => ({ name: attribute(tag, 'name'), id: attribute(tag, 'r:id') || attribute(tag, '\\w+:id'), hidden: /hidden/i.test(attribute(tag, 'state')) }));

/** The sheets of an Excel file, to choose from. Empty for any other file. */
export async function sheetNames(bytes) {
  return bytes[0] === 0x50 && bytes[1] === 0x4b ? (await workbookSheets(await unzip(bytes))).filter((s) => !s.hidden).map((s) => s.name) : [];
}

export async function parseXlsx(bytes, sheetName = '') {
  const read = await unzip(bytes);
  const sheets = await workbookSheets(read);
  const sheet = sheetName ? sheets.find((s) => s.name.trim().toLowerCase() === sheetName.trim().toLowerCase()) : sheets.find((s) => !s.hidden) || sheets[0];
  if (!sheet) throw new EmployeeSourceError(sheetName ? `There is no sheet named “${sheetName}”. The file has: ${sheets.map((s) => s.name).join(', ')}.` : 'The file has no sheets in it.');
  const link = [...(await read('xl/_rels/workbook.xml.rels')).matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)].map(([tag]) => tag).find((tag) => attribute(tag, 'Id') === sheet.id);
  const target = link ? attribute(link, 'Target') : 'worksheets/sheet1.xml';
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => xmlText(m[1] || ''));
  const rows = [];
  for (const [, rowTag, body] of (await read(target.startsWith('/') ? target.slice(1) : `xl/${target}`)).matchAll(/<(?:\w+:)?row\b((?:[^>]*[^>/])?)>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const row = [];
    for (const [, tag, inner = ''] of body.matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const column = [...(/[A-Z]+/.exec(attribute(tag, 'r'))?.[0] || '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
      const type = attribute(tag, 't'), value = unescapeXml(/<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner)?.[1] || '');
      row[column >= 0 ? column : row.length] = type === 's' ? shared[Number(value)] ?? '' : type === 'inlineStr' ? xmlText(inner) : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE') : type === 'e' ? '' : value;
    }
    rows[(Number(attribute(rowTag, 'r')) || rows.length + 1) - 1] = Array.from(row, (cell) => cell ?? '');
  }
  return Array.from(rows, (row) => row || []);
}

function flatten(value, prefix = '', out = {}) {
  for (const [name, v] of Object.entries(value || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, `${prefix}${name}.`, out);
    else out[`${prefix}${name}`] = Array.isArray(v) ? v.filter((x) => typeof x !== 'object').join(', ') : v ?? '';
  }
  return out;
}

function tableFromJson(data) {
  const list = Array.isArray(data) ? data : Object.values(data || {}).find((v) => Array.isArray(v) && v.some((x) => x && typeof x === 'object'));
  if (!list) throw new EmployeeSourceError('The answer has no list of employees in it.');
  const entries = list.map((entry) => flatten(entry));
  const headings = [...new Set(entries.flatMap((entry) => Object.keys(entry)))];
  return [headings, ...entries.map((entry) => headings.map((h) => entry[h] ?? ''))];
}

/** Turns a downloaded CSV, Excel or JSON file into { headings, rows, rowNumbers }. The heading row may have titles above it. */
export async function readTable(bytes, { sheet = '', fields = EMPLOYEE_COLUMNS, knows = () => false, header = true } = {}) {
  const start = new TextDecoder('windows-1252').decode(bytes.subarray(0, 400)).replace(/^\W*(?=[<{[])/, '').trimStart();
  if (!bytes.length) throw new EmployeeSourceError('The file is empty.');
  if (/^<(!doctype|html|\?xml[^>]*>\s*<html|head|script)/i.test(start)) throw new EmployeeSourceError('The link opens a web page instead of the file, usually because it asks people to sign in. Share the file with anyone who has the link, or choose the Microsoft 365 or Google option and connect it there.');
  if (/^(%PDF|\x89PNG|GIF8|\xff\xd8\xff|Rar!|\x1f\x8b)/.test(start)) throw new EmployeeSourceError('This is not a spreadsheet or CSV file.');
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new EmployeeSourceError('This is an old .xls file, or it is protected with a password. Save it as .xlsx or .csv.');
  let table;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) table = await parseXlsx(bytes, sheet);
  else if (/^[{[]/.test(start)) { try { table = tableFromJson(JSON.parse(decodeText(bytes))); } catch (err) { throw err instanceof EmployeeSourceError ? err : new EmployeeSourceError('The answer is not valid JSON.'); } }
  else table = parseCsv(decodeText(bytes).replace(/^\ufeff/, ''));
  if (table.some((row) => row.some((cell) => String(cell).includes('\0')))) throw new EmployeeSourceError('This is not a spreadsheet or CSV file.');
  const cells = (row) => row.filter((cell) => String(cell ?? '').trim()).length, top = table.slice(0, 10);
  // The row with the most names we know is the heading. If none is known, it is the first of the fullest rows, below any title.
  const score = (row) => Object.keys(guessColumns(row, fields)).length + row.filter((cell) => knows(String(cell ?? '').trim())).length;
  const most = Math.max(0, ...top.map(score)), widest = Math.max(0, ...top.map(cells));
  const at = header ? Math.max(0, top.findIndex((row) => (most ? score(row) === most : widest && cells(row) === widest))) : -1;
  const width = table.reduce((n, row) => Math.max(n, row.length), 0), taken = new Map();
  // Columns without a name are called by their place, and two with the same name are told apart.
  const headings = Array.from({ length: header ? Math.max((table[at] || []).length, width) : width }, (_, i) => {
    const name = (header && String(table[at]?.[i] ?? '').trim().replace(/\s+/g, ' ')) || `Column ${i + 1}`, n = (taken.get(name.toLowerCase()) || 0) + 1;
    taken.set(name.toLowerCase(), n);
    return n > 1 ? `${name} (${n})` : name;
  });
  const filled = table.map((row, i) => ({ row, number: i + 1 })).slice(at + 1).filter(({ row }) => row.some((cell) => String(cell).trim()));
  return { headings, rows: filled.map(({ row }) => row), rowNumbers: filled.map(({ number }) => number) };
}

// --- Where the list comes from ---

/** The address that downloads a file, for the links people get from a Share button. */
export function downloadLink(link, { sheet = '' } = {}) {
  let url;
  try { url = new URL(String(link || '').trim()); } catch { throw new EmployeeSourceError('Paste the full link, starting with https://.'); }
  const sheets = /^\/spreadsheets\/d\/([\w-]+)/.exec(url.pathname);
  if (url.hostname === 'docs.google.com' && sheets && sheets[1] !== 'e') {
    const gid = /gid=(\d+)/.exec(url.hash + url.search)?.[1];
    return `https://docs.google.com/spreadsheets/d/${sheets[1]}/export?format=${sheet ? 'xlsx' : 'csv'}${gid && !sheet ? `&gid=${gid}` : ''}`;
  }
  const drive = /^\/file\/d\/([\w-]+)/.exec(url.pathname);
  if (url.hostname === 'drive.google.com' && drive) return `https://drive.google.com/uc?export=download&id=${drive[1]}`;
  if (/(^|\.)dropbox\.com$/.test(url.hostname)) url.searchParams.set('dl', '1');
  else if (/(^|\.)sharepoint\.com$/.test(url.hostname) || url.hostname === 'onedrive.live.com') url.searchParams.set('download', '1');
  return url.toString();
}

const base64 = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const base64Url = (bytes) => btoa(String.fromCharCode(...(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const readJson = (response) => { try { return JSON.parse(decodeText(response.bytes)); } catch { throw new EmployeeSourceError('The answer was not in the expected format.'); } };
const form = (fields) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(fields).toString() });
const postJson = (headers, body) => ({ method: 'POST', headers: { ...headers, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
const bare = (value, what) => { const name = String(value || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); if (!/^[A-Za-z0-9][A-Za-z0-9.-]{0,200}$/.test(name)) throw new EmployeeSourceError(`Enter the ${what}.`); return name; };

async function microsoftToken(request, { tenantId, clientId }, secret) {
  const answer = readJson(await request(`https://login.microsoftonline.com/${bare(tenantId, 'directory (tenant) ID')}/oauth2/v2.0/token`, form({ client_id: String(clientId || ''), client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' })));
  if (!answer.access_token) throw new EmployeeSourceError('Microsoft did not accept the client ID and secret.');
  return { authorization: `Bearer ${answer.access_token}`, accept: 'application/json' };
}

async function googleToken(request, keyFile) {
  let key_;
  try { key_ = JSON.parse(keyFile); } catch { throw new EmployeeSourceError('Paste the whole key file (JSON) of the Google service account.'); }
  if (!key_.client_email || !key_.private_key) throw new EmployeeSourceError('That is not a Google service account key. It needs client_email and private_key.');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64Url(JSON.stringify({ iss: key_.client_email, scope: 'https://www.googleapis.com/auth/drive.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))}`;
  let signature;
  try {
    const der = Uint8Array.from(atob(key_.private_key.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
    const signer = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signer, new TextEncoder().encode(unsigned)));
  } catch { throw new EmployeeSourceError('The private key in the Google key file cannot be read.'); }
  const answer = readJson(await request('https://oauth2.googleapis.com/token', form({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${base64Url(signature)}` })));
  return { authorization: `Bearer ${answer.access_token}` };
}

const MAX_PAGES = 100;
const secretField = (label, extra = {}) => ({ name: 'secret', label, secret: true, required: true, ...extra });
const linkField = { name: 'url', label: 'Link to the file', required: true, placeholder: 'https://' };
const sheetField = { name: 'sheet', label: 'Sheet name', placeholder: 'Optional. The first sheet is used.' };

// A file or report at an address of its own, with whatever protects it.
const protectedAddress = {
  fields: [{ ...linkField, label: 'Address' }, { name: 'auth', label: 'How it is protected', options: [['BASIC', 'User name and password'], ['BEARER', 'Access token'], ['HEADER', 'API key in a header'], ['NONE', 'Not protected']] },
    { name: 'username', label: 'User name', when: { auth: ['BASIC'] } }, { name: 'header', label: 'Header name', placeholder: 'X-Api-Key', when: { auth: ['HEADER'] } }, secretField('Password, token or key', { required: false, when: { auth: ['BASIC', 'BEARER', 'HEADER'] } }), sheetField],
  load: async ({ config, secret, request }) => {
    const headers = { accept: 'application/json, text/csv, */*' };
    if (config.auth === 'BASIC') headers.authorization = `Basic ${base64(`${config.username || ''}:${secret}`)}`;
    else if (config.auth === 'BEARER') headers.authorization = `Bearer ${secret}`;
    else if (config.auth === 'HEADER') { if (!/^[A-Za-z0-9-]{1,80}$/.test(config.header || '')) throw new EmployeeSourceError('Enter the name of the header for the API key.'); headers[config.header] = secret; }
    return { table: await readTable((await request(String(config.url || ''), { headers, privateHeader: config.auth === 'HEADER' ? config.header : null })).bytes, { sheet: config.sheet }) };
  }
};

/**
 * Where employees can come from. load() gets { config, secret, request } and returns { table } for files and reports,
 * whose columns an admin can match, or { people } for platforms that always use the same fields.
 */
export const EMPLOYEE_SOURCES = {
  SHARED_LINK: {
    group: 'Shared spreadsheet', label: 'Spreadsheet, shared link', help: 'Google Sheets, OneDrive, SharePoint, Dropbox or any other https link to an Excel or CSV file. The link must open for anyone who has it, so only use this if your company allows it for this data.',
    fields: [linkField, sheetField],
    load: async ({ config, request }) => ({ table: await readTable((await request(downloadLink(config.url, config))).bytes, { sheet: config.sheet }) })
  },
  MICROSOFT_FILE: {
    group: 'Shared spreadsheet', label: 'Spreadsheet in SharePoint or OneDrive (private)', help: 'The file stays private. Your IT team registers an app in Microsoft Entra ID with the application permission Files.Read.All, or Sites.Selected for one site.',
    fields: [linkField, { name: 'tenantId', label: 'Directory (tenant) ID', required: true }, { name: 'clientId', label: 'Application (client) ID', required: true }, secretField('Client secret'), sheetField],
    load: async ({ config, secret, request }) => {
      const headers = await microsoftToken(request, config, secret);
      const file = await request(`https://graph.microsoft.com/v1.0/shares/u!${base64Url(String(config.url || '').trim())}/driveItem/content`, { headers: { authorization: headers.authorization } });
      return { table: await readTable(file.bytes, { sheet: config.sheet }) };
    }
  },
  GOOGLE_FILE: {
    group: 'Shared spreadsheet', label: 'Spreadsheet in Google Drive (private)', help: 'The file stays private. Create a service account in Google Cloud, turn on the Google Drive API, and share the file with the service account’s email address as a viewer.',
    fields: [linkField, secretField('Service account key file (JSON)', { multiline: true }), sheetField],
    load: async ({ config, secret, request }) => {
      const id = /\/d\/([\w-]{10,})/.exec(String(config.url || ''))?.[1];
      if (!id) throw new EmployeeSourceError('Paste the link from the Share button in Google Drive.');
      // A Google Sheet is converted on the way; an Excel or CSV file kept in Drive is downloaded as it is.
      const path = /\/spreadsheets\//.test(config.url) ? '/export?mimeType=application%2Fvnd.openxmlformats-officedocument.spreadsheetml.sheet' : '?alt=media&supportsAllDrives=true';
      const file = await request(`https://www.googleapis.com/drive/v3/files/${id}${path}`, { headers: await googleToken(request, secret) });
      return { table: await readTable(file.bytes, { sheet: config.sheet }) };
    }
  },
  BAMBOOHR: {
    group: 'HR platform', label: 'BambooHR', help: 'In BambooHR, open your profile menu and choose API Keys. The key sees what its owner can see, so use someone with access to every employee.',
    fields: [{ name: 'company', label: 'Company domain', required: true, placeholder: 'The “acme” in acme.bamboohr.com' }, secretField('API key')],
    load: async ({ config, secret, request }) => {
      const company = bare(config.company, 'company domain').replace(/\.bamboohr\.com$/, '');
      const fields = ['id', 'employeeNumber', 'firstName', 'middleName', 'lastName', 'workEmail', 'jobTitle', 'department', 'location', 'supervisorEId', 'supervisorId', 'hireDate', 'terminationDate', 'status'];
      const answer = readJson(await request(`https://api.bamboohr.com/api/gateway.php/${company}/v1/reports/custom?format=JSON&onlyCurrent=false`, postJson({ authorization: `Basic ${base64(`${secret}:x`)}` }, { title: 'Employee sync', fields })));
      return { people: (answer.employees || []).map((e) => ({ externalId: e.id, employeeId: e.employeeNumber, firstName: e.firstName, middleName: e.middleName, lastName: e.lastName, email: e.workEmail, jobTitle: e.jobTitle, department: e.department, location: e.location, manager: e.supervisorEId || e.supervisorId, startDate: e.hireDate, lastDay: e.terminationDate, status: e.status })) };
    }
  },
  RIPPLING: {
    group: 'HR platform', label: 'Rippling', help: 'Create an API token in Rippling that can read employees, including former employees.',
    fields: [secretField('API token')],
    load: async ({ secret, request }) => {
      const people = [];
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const list = readJson(await request(`https://api.rippling.com/platform/api/employees/include_terminated?limit=100&offset=${page * 100}`, { headers: { authorization: `Bearer ${secret}`, accept: 'application/json' } }));
        if (!Array.isArray(list)) throw new EmployeeSourceError('Rippling did not return a list of employees.');
        for (const e of list) people.push({ externalId: e.id, employeeId: e.employeeNumber, fullName: e.name, firstName: e.firstName, lastName: e.lastName, email: e.workEmail, jobTitle: e.title, department: e.department, location: e.workLocation?.nickname || e.workLocation?.name || e.workLocation?.city, manager: e.manager, startDate: e.startDate, lastDay: e.endDate, status: e.roleState });
        if (list.length < 100) break;
      }
      return { people };
    }
  },
  HIBOB: {
    group: 'HR platform', label: 'HiBob', help: 'In Bob, add a service user that can read people’s names, work, and lifecycle fields.',
    fields: [{ name: 'username', label: 'Service user ID', required: true }, secretField('Service user token')],
    load: async ({ config, secret, request }) => {
      const answer = readJson(await request('https://api.hibob.com/v1/people/search', postJson({ authorization: `Basic ${base64(`${config.username || ''}:${secret}`)}` }, { showInactive: true, humanReadable: 'REPLACE', fields: ['root.id', 'root.firstName', 'root.surname', 'root.email', 'work.employeeIdInCompany', 'work.title', 'work.department', 'work.site', 'work.startDate', 'work.reportsTo', 'internal.status', 'internal.terminationDate'] })));
      return { people: (answer.employees || []).map((e) => ({ externalId: e.id, employeeId: e.work?.employeeIdInCompany, firstName: e.firstName, lastName: e.surname, email: e.email, jobTitle: e.work?.title, department: e.work?.department, location: e.work?.site, manager: e.work?.reportsTo?.id, startDate: e.work?.startDate, lastDay: e.internal?.terminationDate, status: e.internal?.status })) };
    }
  },
  OKTA: {
    group: 'HR platform', label: 'Okta', help: 'Create an API token in Okta under Security, API. Choose what happens when someone is no longer listed, because Okta leaves out deactivated people.',
    fields: [{ name: 'domain', label: 'Okta domain', required: true, placeholder: 'acme.okta.com' }, secretField('API token')],
    load: async ({ config, secret, request }) => {
      const domain = bare(config.domain, 'Okta domain');
      const people = [];
      let url = `https://${domain}/api/v1/users?limit=200`;
      for (let page = 0; url && page < MAX_PAGES; page += 1) {
        const response = await request(url, { headers: { authorization: `SSWS ${secret}`, accept: 'application/json' } });
        for (const { id, status, profile = {} } of readJson(response)) people.push({ externalId: id, employeeId: profile.employeeNumber, firstName: profile.firstName, middleName: profile.middleName, lastName: profile.lastName, email: profile.email, jobTitle: profile.title, department: profile.department, location: profile.city, manager: profile.managerId || profile.manager, status });
        const next = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get('link') || '')?.[1];
        url = next && new URL(next).hostname === domain ? next : null;
      }
      return { people };
    }
  },
  MICROSOFT_ENTRA: {
    group: 'HR platform', label: 'Microsoft Entra ID', help: 'Your IT team registers an app in Microsoft Entra ID with the application permission User.Read.All.',
    fields: [{ name: 'tenantId', label: 'Directory (tenant) ID', required: true }, { name: 'clientId', label: 'Application (client) ID', required: true }, secretField('Client secret')],
    load: async ({ config, secret, request }) => {
      const headers = await microsoftToken(request, config, secret);
      const people = [];
      let url = 'https://graph.microsoft.com/v1.0/users?$select=id,displayName,givenName,surname,employeeId,employeeHireDate,officeLocation,mail,userPrincipalName,jobTitle,department,accountEnabled&$expand=manager($select=id)&$top=999';
      for (let page = 0; url && page < MAX_PAGES; page += 1) {
        const answer = readJson(await request(url, { headers }));
        // Shared mailboxes and meeting rooms are in the directory too, but have no first and last name.
        for (const e of answer.value || []) if (e.givenName && e.surname) people.push({ externalId: e.id, employeeId: e.employeeId, firstName: e.givenName, lastName: e.surname, email: e.mail || e.userPrincipalName, jobTitle: e.jobTitle, department: e.department, location: e.officeLocation, manager: e.manager?.id, startDate: e.employeeHireDate, active: e.accountEnabled !== false });
        url = String(answer['@odata.nextLink'] || '').startsWith('https://graph.microsoft.com/') ? answer['@odata.nextLink'] : null;
      }
      return { people };
    }
  },
  WEB_FILE: {
    group: 'Shared spreadsheet', label: 'Spreadsheet at another web address', help: 'Any https address that returns the Excel or CSV file, open or protected: a company file server, Box, Amazon S3, Azure or a web folder. A drive that only opens inside your network cannot be reached; have it copied to one of these places.',
    ...protectedAddress
  },
  REPORT: {
    group: 'HR platform', label: 'Another HR system (report link)', help: 'For Workday, ADP, UKG, Paylocity, Paycom, Dayforce and others: a report address that returns CSV, Excel or JSON. If your system cannot give you one, schedule its employee report to a shared spreadsheet and connect that instead.',
    ...protectedAddress
  }
};

export const ENTRY_FIELDS = [...EMPLOYEE_COLUMNS.map(({ field }) => field), 'externalId', 'status'];

/** What the list calls this entry: its ID or email, and its name. Stays the same when somebody moves to another job. */
export function entryKey(raw) {
  const id = said(raw.externalId) || said(raw.employeeId), name = said([raw.firstName, raw.middleName, raw.lastName].filter(Boolean).join(' ') || raw.fullName);
  return [id ? `id:${id}` : said(raw.email) ? `email:${said(raw.email)}` : '', name].join('|').toLowerCase();
}

/**
 * Reads a source and returns
 *   people:   entries that can be used, each with `row`: { key, raw } as the list has it
 *   rejected: entries that cannot, [{ key, raw, problem }], for a person to correct
 *   held:     ids of rejected entries, which are on the list all the same
 *   problems: notes about the list as a whole
 *   headings, columns: null when there is nothing to match
 * corrections: Map of entry key to { field: { from, to } }, applied for as long as the list still says `from`.
 * edits: Map of entry key to { field: value }, what somebody is changing right now.
 */
export async function loadEmployees(source, { config, secret, request, corrections = new Map(), edits = new Map() }) {
  const { table, people: raw } = await EMPLOYEE_SOURCES[source].load({ config, secret, request });
  if (!table) return employeesFrom(raw, { corrections, edits });
  const known = new Set(table.headings), fields = new Set(EMPLOYEE_COLUMNS.map(({ field }) => field));
  const columns = { ...guessColumns(table.headings), ...Object.fromEntries(Object.entries(config.columns || {}).filter(([field, heading]) => fields.has(field) && (!heading || known.has(heading)))) };
  return employeesFromTable(table, columns, { corrections, edits });
}

export function employeesFromTable(table, columns, { corrections = new Map(), edits = new Map() } = {}) {
  const at = Object.entries(columns).filter(([, heading]) => heading).map(([field, heading]) => [field, table.headings.indexOf(heading)]);
  const loaded = employeesFrom(table.rows.map((row) => Object.fromEntries(at.map(([field, i]) => [field, row[i]]))), { corrections, edits, rowNumbers: table.rowNumbers });
  // Said out loud, because nobody loses access over a status alone.
  const status = table.headings.findIndex((heading) => STATUS_NAMES.includes(key(heading)) && !Object.values(columns).includes(heading)), lastDay = table.headings.indexOf(columns.lastDay);
  const gone = status < 0 ? 0 : table.rows.filter((row) => LEFT.test(said(row[status])) && (lastDay < 0 || !said(row[lastDay]))).length;
  if (gone) loaded.problems.unshift(`${gone} ${gone === 1 ? 'row says' : 'rows say'} in “${table.headings[status]}” that the person is not active, but ${gone === 1 ? 'has' : 'have'} no last day. That column is not used: add a last day for people who left.`);
  if (!columns.employeeId) loaded.problems.unshift('The list has no employee ID column. Without one, somebody who changes their name or email may have to be matched by hand.');
  return { ...loaded, headings: table.headings, columns };
}

function employeesFrom(entries, { corrections, edits, rowNumbers = null }) {
  const problems = [], rejected = [], rows = [], keys = new Map();
  entries.forEach((entry, i) => {
    const raw = Object.fromEntries(ENTRY_FIELDS.filter((field) => said(entry[field])).map((field) => [field, said(entry[field])]));
    if (entry.active !== undefined) raw.status = entry.active ? 'Active' : 'Inactive';
    if (!Object.keys(raw).length) return;
    const same = entryKey(raw), n = (keys.get(same) || 0) + 1;
    keys.set(same, n);
    const row = { key: n > 1 ? `${same}|${n}` : same, raw };
    const fixed = { ...raw };
    for (const [field, { from, to }] of Object.entries(corrections.get(row.key) || {})) if ((raw[field] || '') === from) fixed[field] = to;
    Object.assign(fixed, edits.get(row.key));
    row.corrections = Object.fromEntries(ENTRY_FIELDS.filter((field) => (raw[field] || '') !== (fixed[field] || '')).map((field) => [field, { from: raw[field] || '', to: fixed[field] || '' }]));
    const { person, problem, warnings = [] } = toPerson(fixed);
    for (const warning of warnings) problems.push(`${rowNumbers ? `Row ${rowNumbers[i]}, ` : ''}${[person.firstName, person.lastName].join(' ')}: ${warning}, so it was left out.`);
    if (problem) rejected.push({ ...row, problem: `${rowNumbers ? `Row ${rowNumbers[i]}` : 'This entry'} ${problem}.` });
    else rows.push(Object.assign(person, { row, line: rowNumbers?.[i] ?? null }));
  });
  const nameOf = (p) => [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ');
  const group = () => { const map = new Map(); for (const p of rows) map.set(p.externalId, [...(map.get(p.externalId) || []), p]); return map; };
  // People without an ID who share a mailbox are told apart by name.
  for (const [shared, list] of group()) if (new Set(list.map((p) => nameOf(p).toLowerCase())).size > 1) for (const p of list) if (!p.stableKey && !p.employeeId && p.email === shared) p.externalId = `${shared} ${nameOf(p).toLowerCase()}`;
  const people = [], held = rejected.flatMap(({ raw }) => [raw.externalId, raw.employeeId, raw.email].filter(Boolean).flatMap((id) => [id, id.toLowerCase()]));
  for (const [externalId, list] of group()) {
    const [first] = list;
    if (list.length === 1) { people.push(first); continue; }
    const names = [...new Set(list.map(nameOf))], what = first.employeeId ? `with employee ID ${first.employeeId}` : first.email ? `with ${first.email}` : '';
    // The same row twice is harmless. Rows that contradict each other, or cannot be told apart, are left for a person to correct.
    if (names.length === 1 && (first.employeeId || first.email)) { people.push(first); problems.push(`${names[0]} is listed ${list.length} times ${what}. The first row was used.`); continue; }
    held.push(externalId);
    const problem = names.length > 1 ? `${names.join(' and ')} are listed ${what}. Correct the ones that are wrong.` : `${names[0]} is listed ${list.length} times without an employee ID or email to tell them apart.`;
    for (const p of list) rejected.push({ ...p.row, problem });
  }
  return { people, rejected, problems, held, headings: null, columns: null };
}

/** Finds who each person reports to, by employee id, the platform's own id, email, or a name only one person has. Map of externalId to externalId. */
export function resolveManagers(people) {
  const names = new Map();
  const index = new Map();
  for (const p of people) {
    for (const name of [`${p.firstName} ${p.lastName}`, `${p.lastName}, ${p.firstName}`]) names.set(name.toLowerCase(), names.has(name.toLowerCase()) ? null : p.externalId);
  }
  for (const field of ['email', 'externalId', 'employeeId']) for (const p of people) if (p[field]) index.set(String(p[field]).toLowerCase(), p.externalId);
  return new Map(people.flatMap((p) => {
    const wanted = p.manager.toLowerCase(), found = wanted && (index.get(wanted) || names.get(wanted));
    return found && found !== p.externalId ? [[p.externalId, found]] : [];
  }));
}
