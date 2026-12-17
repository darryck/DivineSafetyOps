import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { createMigratedDatabase } from './helpers/migrations.js';

class D1StatementMock {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) { return new D1StatementMock(this.db, this.sql, params); }
  first() {
    const stmt = this.db.prepare(this.sql);
    return stmt.get(...this.params) ?? null;
  }
  all() {
    const stmt = this.db.prepare(this.sql);
    return { results: stmt.all(...this.params) };
  }
  run() {
    const stmt = this.db.prepare(this.sql);
    const result = stmt.run(...this.params);
    return { success: true, meta: { changes: result.changes } };
  }
}

class D1Mock {
  constructor(db) { this.db = db; }
  prepare(sql) { return new D1StatementMock(this.db, sql); }
  // Like D1, a batch is all or nothing.
  async batch(statements) {
    this.db.exec('BEGIN');
    try { const results = statements.map((statement) => statement.run()); this.db.exec('COMMIT'); return results; }
    catch (err) { this.db.exec('ROLLBACK'); throw err; }
  }
}

class R2Mock {
  constructor() { this.objects = new Map(); }
  async put(key, value, options = {}) {
    let bytes;
    if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
    else if (ArrayBuffer.isView(value)) bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    else if (value instanceof ReadableStream) bytes = new Uint8Array(await new Response(value).arrayBuffer());
    else if (value instanceof Blob) bytes = new Uint8Array(await value.arrayBuffer());
    else bytes = new TextEncoder().encode(String(value));
    this.objects.set(key, { bytes, options });
  }
  async get(key) {
    const found = this.objects.get(key);
    if (!found) return null;
    return { body: found.bytes, httpMetadata: found.options?.httpMetadata || {} };
  }
}


class KVMock {
  constructor() { this.objects = new Map(); }
  async put(key, value, options = {}) {
    let bytes;
    if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
    else if (ArrayBuffer.isView(value)) bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    else if (value instanceof ReadableStream) bytes = new Uint8Array(await new Response(value).arrayBuffer());
    else if (value instanceof Blob) bytes = new Uint8Array(await value.arrayBuffer());
    else bytes = new TextEncoder().encode(String(value));
    this.objects.set(key, { bytes, metadata: options?.metadata || null });
  }
  async getWithMetadata(key, options = {}) {
    const found = this.objects.get(key);
    if (!found) return { value: null, metadata: null };
    const value = options?.type === 'arrayBuffer'
      ? found.bytes.buffer.slice(found.bytes.byteOffset, found.bytes.byteOffset + found.bytes.byteLength)
      : new TextDecoder().decode(found.bytes);
    return { value, metadata: found.metadata };
  }
}

function jsonRequest(path, method = 'GET', body = null, cookie = '', orgId = '') {
  const headers = new Headers({ origin: 'http://local.test' });
  if (body !== null) headers.set('content-type', 'application/json');
  if (cookie) headers.set('cookie', cookie);
  if (orgId) headers.set('x-organization-id', orgId);
  return new Request(`http://local.test${path}`, {
    method,
    headers,
    body: body === null ? undefined : JSON.stringify(body)
  });
}

function formRequest(path, form, cookie = '', orgId = '') {
  const headers = new Headers({ origin: 'http://local.test' });
  if (cookie) headers.set('cookie', cookie);
  if (orgId) headers.set('x-organization-id', orgId);
  return new Request(`http://local.test${path}`, { method: 'POST', headers, body: form });
}


function offlineJsonRequest(path, method, body, cookie, orgId, mutationId, baseRevision = null) {
  const headers = new Headers({ origin: 'http://local.test', 'content-type': 'application/json', 'x-offline-mutation-id': mutationId });
  if (cookie) headers.set('cookie', cookie);
  if (orgId) headers.set('x-organization-id', orgId);
  if (baseRevision != null) headers.set('x-offline-base-revision', String(baseRevision));
  return new Request(`http://local.test${path}`, { method, headers, body: JSON.stringify(body ?? {}) });
}

function offlineFormRequest(path, form, cookie, orgId, mutationId) {
  const headers = new Headers({ origin: 'http://local.test', 'x-offline-mutation-id': mutationId });
  if (cookie) headers.set('cookie', cookie);
  if (orgId) headers.set('x-organization-id', orgId);
  return new Request(`http://local.test${path}`, { method: 'POST', headers, body: form });
}

const nameParts = (name) => { const words = name.split(' '); return { firstName: words[0], middleName: words.slice(1, -1).join(' '), lastName: words.at(-1) }; };

function cookieFrom(response) {
  const setCookie = response.headers.get('set-cookie');
  return setCookie ? setCookie.split(';')[0] : '';
}

async function responseJson(response) {
  const body = await response.json();
  return { response, body };
}

async function makeEnv() {
  const db = await createMigratedDatabase();
  return { DB: new D1Mock(db), EVIDENCE: new R2Mock(), SESSION_DAYS: '7', SESSION_IDLE_MINUTES: '720', MFA_ENCRYPTION_KEY: 'test-only-mfa-encryption-key-32-chars', TEST_INTEGRATION_SECRET: 'super-secret-test-value', APP_ENV: 'test', NOTIFICATION_EMAIL_PROVIDER: 'TEST', NOTIFICATION_FROM_EMAIL: 'safety@test.invalid', NOTIFICATION_FROM_NAME: 'Safety Platform', PUBLIC_APP_URL: 'http://local.test', OIDC_STATE_KEY: 'test-only-oidc-state-encryption-key-32-plus', PASSWORD_PEPPER: 'test-only-password-pepper-secret-32-plus-chars' };
}


function countD1Queries(env) {
  const original = env.DB;
  let count = 0;

  function wrapStatement(statement) {
    return {
      bind(...params) { return wrapStatement(statement.bind(...params)); },
      first() { count += 1; return statement.first(); },
      all() { count += 1; return statement.all(); },
      run() { count += 1; return statement.run(); }
    };
  }

  env.DB = {
    prepare(sql) { return wrapStatement(original.prepare(sql)); },
    async batch(statements) { return original.batch(statements); }
  };
  return () => count;
}

test('new-organization registration stays within the Cloudflare D1 Free per-invocation query ceiling', async () => {
  const env = await makeEnv();
  const getQueryCount = countD1Queries(env);

  const result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Free Tier Owner',
    organizationName: 'Free Tier Manufacturing',
    email: 'free-tier-owner@example.com',
    password: 'SecurePassword123'
  }), env));

  assert.equal(result.response.status, 201);
  assert.ok(result.body.organizationId);
  assert.ok(getQueryCount() <= 50, `registration used ${getQueryCount()} D1 queries; Workers Free permits at most 50`);
});


test('organization registration, facility access, invite acceptance, and role denial work end-to-end', async () => {
  const env = await makeEnv();

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Owner User',
    organizationName: 'Acme Manufacturing',
    email: 'owner@example.com',
    password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;
  assert.ok(ownerCookie.startsWith('sp_session='));
  assert.ok(orgId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/me', 'GET', null, ownerCookie), env));
  assert.equal(result.body.authenticated, true);
  assert.equal(result.body.memberships[0].role, 'OWNER');

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Main Plant',
    code: 'MAIN',
    city: 'Kansas City',
    state: 'MO',
    country: 'US'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Employee', lastName: 'User',
    email: 'employee@example.com',
    role: 'EMPLOYEE',
    facilityScope: 'LIMITED',
    facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const inviteUrl = new URL(result.body.inviteUrl);
  const token = inviteUrl.searchParams.get('invite');
  assert.ok(token);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/invitations/preview?token=${encodeURIComponent(token)}`), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.invitation.role, 'EMPLOYEE');
  assert.equal(result.body.invitation.existingAccount, false);

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token,
    name: 'Employee User',
    password: 'EmployeePassword123'
  }), env));
  assert.equal(result.response.status, 200);
  const employeeCookie = cookieFrom(result.response);
  assert.ok(employeeCookie.startsWith('sp_session='));

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.facilities.length, 1);
  assert.equal(result.body.facilities[0].id, facilityId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Unauthorized Plant'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 403);
  assert.equal(result.body.code, 'PERMISSION_DENIED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/audit', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.ok(result.body.events.some((event) => event.action === 'invitation.accepted'));
  assert.ok(result.body.events.some((event) => event.action === 'facility.created'));
});


test('phase 2 task workflow enforces assignment, comments, completion, verification, reminders, and tenant access', async () => {
  const env = await makeEnv();

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Safety Owner',
    organizationName: 'Phase Two Manufacturing',
    email: 'owner2@example.com',
    password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Plant One', city: 'Springfield', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Plant', lastName: 'Worker',
    email: 'worker2@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  const token = new URL(result.body.inviteUrl).searchParams.get('invite');

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Plant Worker', password: 'EmployeePassword123'
  }), env));
  assert.equal(result.response.status, 200);
  const employeeCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/task-assignees', 'GET', null, ownerCookie, orgId), env));
  const workerPerson = result.body.assignees.find((person) => person.name === 'Plant Worker');
  assert.ok(workerPerson?.userId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/tasks', 'POST', {
    title: 'Inspect machine guard',
    description: 'Verify guard is secure and document the result.',
    category: 'INSPECTION',
    priority: 'HIGH',
    facilityId,
    assignedToUserId: workerPerson.userId,
    dueDate: '2099-12-31'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const taskId = result.body.task.id;
  assert.equal(result.body.task.assignedToName, 'Plant Worker');

  const reminderRows = await env.DB.prepare('SELECT reminder_type FROM task_reminders WHERE task_id = ? AND status = ? ORDER BY reminder_type').bind(taskId, 'PENDING').all();
  assert.deepEqual(reminderRows.results.map((r) => r.reminder_type).sort(), ['DUE_SOON','DUE_TODAY','OVERDUE_ESCALATION'].sort());

  result = await responseJson(await worker.fetch(jsonRequest('/api/tasks', 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.tasks.length, 1);
  assert.equal(result.body.tasks[0].id, taskId);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${taskId}/comments`, 'POST', {
    body: 'Guard checked; completion evidence is ready for supervisor review.'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${taskId}`, 'PATCH', {
    status: 'COMPLETED'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.task.status, 'COMPLETED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${taskId}`, 'PATCH', {
    status: 'VERIFIED'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 403);
  assert.equal(result.body.code, 'PERMISSION_DENIED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${taskId}`, 'PATCH', {
    status: 'VERIFIED'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.task.status, 'VERIFIED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${taskId}`, 'PATCH', {
    status: 'OPEN'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${taskId}`, 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.comments.length, 1);
  assert.ok(result.body.events.some((event) => event.eventType === 'task.created'));
  assert.ok(result.body.events.some((event) => event.eventType === 'task.comment_added'));
  assert.ok(result.body.events.filter((event) => event.eventType === 'task.updated').length >= 2);

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.counts.tasks.open, 0);

  result = await responseJson(await worker.fetch(jsonRequest('/api/tasks', 'POST', {
    title: 'Employee should not create this'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Owner',
    organizationName: 'Other Organization',
    email: 'other-owner@example.com',
    password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response);
  const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${taskId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});

test('phase 3 safety reporting supports employee reports, anonymous tracking, triage, linked work, evidence, and tenant isolation', async () => {
  const env = await makeEnv();

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Safety Owner Three',
    organizationName: 'Phase Three Manufacturing',
    email: 'owner3@example.com',
    password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Main Production Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Reporting', lastName: 'Employee',
    email: 'reporter3@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  const inviteToken = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token: inviteToken, name: 'Reporting Employee', password: 'EmployeePassword123'
  }), env));
  assert.equal(result.response.status, 200);
  const employeeCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/reports', 'POST', {
    reportType: 'UNSAFE_CONDITION',
    facilityId,
    description: 'The guard on press line four is loose and shifts when the machine vibrates.',
    locationText: 'Press line 4',
    equipmentText: 'Hydraulic press 4',
    immediateDanger: true,
    injuryOccurred: false,
    suggestedFix: 'Stop and secure the guard before the next production run.'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const employeeReportId = result.body.report.id;
  assert.ok(result.body.report.publicId.startsWith('HZ-'));
  assert.equal(result.body.report.status, 'RECEIVED');
  assert.equal(result.body.report.immediateDanger, true);

  result = await responseJson(await worker.fetch(jsonRequest('/api/reports', 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.reports.length, 1);
  assert.equal(result.body.reports[0].id, employeeReportId);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/reports/${employeeReportId}`, 'PATCH', {
    status: 'UNDER_REVIEW', severity: 5, likelihood: 4, exposure: 4
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 403);
  assert.equal(result.body.code, 'PERMISSION_DENIED');

  const evidence = new FormData();
  evidence.set('file', new Blob(['fake-png-bytes'], { type: 'image/png' }), 'guard.png');
  result = await responseJson(await worker.fetch(formRequest(`/api/reports/${employeeReportId}/attachments`, evidence, employeeCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const attachmentId = result.body.attachment.id;

  const attachmentResponse = await worker.fetch(jsonRequest(`/api/report-attachments/${attachmentId}`, 'GET', null, employeeCookie, orgId), env);
  assert.equal(attachmentResponse.status, 200);
  assert.equal(attachmentResponse.headers.get('content-type'), 'image/png');
  assert.equal(await attachmentResponse.text(), 'fake-png-bytes');

  result = await responseJson(await worker.fetch(jsonRequest('/api/task-assignees', 'GET', null, ownerCookie, orgId), env));
  const reporter = result.body.assignees.find((p) => p.name === 'Reporting Employee');
  assert.ok(reporter?.userId);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/reports/${employeeReportId}`, 'PATCH', {
    status: 'ACTION_ASSIGNED',
    severity: 5,
    likelihood: 4,
    exposure: 4,
    assignedToUserId: reporter.userId
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.report.riskScore, 80);
  assert.equal(result.body.report.riskLevel, 'CRITICAL');
  assert.equal(result.body.report.status, 'ACTION_ASSIGNED');
  assert.ok(result.body.report.followupTaskId);

  const linkedTask = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(result.body.report.followupTaskId).first();
  assert.equal(linkedTask.source_type, 'SAFETY_REPORT');
  assert.equal(linkedTask.source_id, employeeReportId);
  assert.equal(linkedTask.priority, 'CRITICAL');
  assert.equal(linkedTask.assigned_to_user_id, reporter.userId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.counts.reports.open, 1);
  assert.equal(result.body.counts.reports.highRisk, 1);
  assert.equal(result.body.recentReports.length, 1);

  result = await responseJson(await worker.fetch(jsonRequest('/api/organization', 'GET', null, ownerCookie, orgId), env));
  const orgSlug = result.body.organization.slug;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/public/reporting/${encodeURIComponent(orgSlug)}`, 'GET'), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.facilities.length, 1);

  result = await responseJson(await worker.fetch(jsonRequest('/api/public/reports', 'POST', {
    organizationSlug: orgSlug,
    reportType: 'NEAR_MISS',
    facilityId,
    description: 'A pallet nearly fell from the upper rack while an employee was walking underneath.',
    locationText: 'Warehouse aisle B',
    immediateDanger: false,
    injuryOccurred: false
  }), env));
  assert.equal(result.response.status, 201);
  const anonymousPublicId = result.body.publicId;
  const anonymousCode = result.body.trackingCode;
  assert.match(anonymousCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

  const anonEvidence = new FormData();
  anonEvidence.set('trackingCode', anonymousCode);
  anonEvidence.set('file', new Blob(['anon-evidence'], { type: 'image/jpeg' }), 'rack.jpg');
  result = await responseJson(await worker.fetch(formRequest(`/api/public/reports/${encodeURIComponent(anonymousPublicId)}/attachments`, anonEvidence), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/public/reports/track?reportId=${encodeURIComponent(anonymousPublicId)}&code=${encodeURIComponent(anonymousCode)}`, 'GET'), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.report.status, 'RECEIVED');
  assert.equal(result.body.report.riskLevel, 'UNASSESSED');
  assert.ok(result.body.events.some((e) => e.details?.status === 'RECEIVED'));
  assert.equal(result.body.events.some((e) => e.details?.description), false);

  result = await responseJson(await worker.fetch(jsonRequest('/api/reports', 'GET', null, ownerCookie, orgId), env));
  const anonymousReport = result.body.reports.find((r) => r.publicId === anonymousPublicId);
  assert.ok(anonymousReport);
  assert.equal(anonymousReport.anonymous, true);
  assert.equal(anonymousReport.reporterName, null);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/reports/${anonymousReport.id}`, 'PATCH', {
    status: 'UNDER_REVIEW', severity: 4, likelihood: 3, exposure: 3
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.report.riskScore, 36);
  assert.equal(result.body.report.riskLevel, 'HIGH');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/public/reports/track?reportId=${encodeURIComponent(anonymousPublicId)}&code=${encodeURIComponent(anonymousCode)}`, 'GET'), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.report.status, 'UNDER_REVIEW');
  assert.equal(result.body.report.riskLevel, 'HIGH');
  assert.ok(result.body.events.some((e) => e.details?.status === 'UNDER_REVIEW' && e.details?.riskLevel === 'HIGH'));

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Separate Owner', organizationName: 'Separate Tenant', email: 'separate3@example.com', password: 'SeparatePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response);
  const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/reports/${employeeReportId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});

test('phase 4 corrective actions enforce evidence, hierarchy controls, verification, reinspection, recurrence, sync, and tenant isolation', async () => {
  const env = await makeEnv();

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Corrective Owner', organizationName: 'Phase Four Manufacturing', email: 'owner4@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Press Plant', city: 'Independence', state: 'MO'
  }, ownerCookie, orgId), env));
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Corrective', lastName: 'Worker',
    email: 'worker4@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  const inviteToken = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token: inviteToken, name: 'Corrective Worker', password: 'EmployeePassword123'
  }), env));
  const employeeCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/task-assignees', 'GET', null, ownerCookie, orgId), env));
  const employee = result.body.assignees.find((person) => person.name === 'Corrective Worker');
  assert.ok(employee?.userId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/reports', 'POST', {
    reportType: 'EQUIPMENT', facilityId,
    description: 'The fixed guard on hydraulic press 7 is loose and can shift into the operating area.',
    locationText: 'Press line 2', equipmentText: 'Hydraulic press 7', immediateDanger: true
  }, employeeCookie, orgId), env));
  const reportId = result.body.report.id;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/reports/${reportId}`, 'PATCH', {
    status: 'ACTION_ASSIGNED', severity: 5, likelihood: 4, exposure: 4, assignedToUserId: employee.userId
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  const taskId = result.body.report.followupTaskId;
  assert.ok(taskId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/corrective-actions', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.correctiveActions.length, 1);
  const action = result.body.correctiveActions[0];
  assert.ok(action.publicId.startsWith('CA-'));
  assert.equal(action.reportId, reportId);
  assert.equal(action.taskId, taskId);
  assert.equal(action.priority, 'CRITICAL');
  assert.equal(action.assignedToUserId, employee.userId);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/reports/${reportId}`, 'PATCH', {
    status: 'CORRECTED'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'USE_CORRECTIVE_ACTION');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${taskId}`, 'PATCH', {
    status: 'COMPLETED'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'CORRECTIVE_ACTION_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/corrective-actions/${action.id}`, 'PATCH', {
    status: 'IN_PROGRESS',
    targetDate: '2099-06-15',
    rootCause: 'Mounting hardware loosened under repeated vibration and inspection criteria did not specify torque verification.',
    reinspectionRequired: true,
    reinspectionDueDate: '2099-06-22'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.correctiveAction.reinspectionRequired, true);
  assert.equal(result.body.correctiveAction.reinspectionResult, 'PENDING');

  const correctionEvidence = new FormData();
  correctionEvidence.set('evidenceStage', 'IMPLEMENTATION');
  correctionEvidence.set('file', new Blob(['guard-repair-photo'], { type: 'image/jpeg' }), 'guard-fixed.jpg');
  result = await responseJson(await worker.fetch(formRequest(`/api/corrective-actions/${action.id}/attachments`, correctionEvidence, employeeCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const correctiveAttachmentId = result.body.attachment.id;

  const evidenceResponse = await worker.fetch(jsonRequest(`/api/corrective-action-attachments/${correctiveAttachmentId}`, 'GET', null, employeeCookie, orgId), env);
  assert.equal(evidenceResponse.status, 200);
  assert.equal(await evidenceResponse.text(), 'guard-repair-photo');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/corrective-actions/${action.id}`, 'PATCH', {
    interimControls: 'Press was tagged out until the guard mounting could be repaired.',
    controlType: 'ENGINEERING',
    permanentAction: 'Replaced damaged mounting hardware, torqued fasteners to specification, and added torque verification to the preventive inspection.',
    implementationDate: '2099-06-10',
    status: 'READY_FOR_VERIFICATION'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.correctiveAction.status, 'READY_FOR_VERIFICATION');

  let linkedTask = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(taskId).first();
  assert.equal(linkedTask.status, 'COMPLETED');
  assert.equal(linkedTask.due_date, '2099-06-15');
  let linkedReport = await env.DB.prepare('SELECT * FROM safety_reports WHERE id = ?').bind(reportId).first();
  assert.equal(linkedReport.status, 'CORRECTED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/corrective-actions/${action.id}`, 'PATCH', {
    status: 'VERIFIED'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/corrective-actions/${action.id}`, 'PATCH', {
    verificationNotes: 'Guard is secure, clearance is correct, and the press was function-tested after repair.',
    status: 'VERIFIED'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.correctiveAction.status, 'VERIFIED');
  assert.equal(result.body.correctiveAction.reinspectionResult, 'PENDING');
  assert.ok(result.body.correctiveAction.verifiedAt);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/corrective-actions/${action.id}`, 'PATCH', {
    status: 'CLOSED'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 400);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/corrective-actions/${action.id}`, 'PATCH', {
    reinspectionResult: 'PASS', status: 'CLOSED'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.correctiveAction.status, 'CLOSED');
  assert.equal(result.body.correctiveAction.reinspectionResult, 'PASS');
  assert.ok(result.body.correctiveAction.closedAt);

  linkedTask = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(taskId).first();
  assert.equal(linkedTask.status, 'VERIFIED');
  linkedReport = await env.DB.prepare('SELECT * FROM safety_reports WHERE id = ?').bind(reportId).first();
  assert.equal(linkedReport.status, 'CLOSED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/reports', 'POST', {
    reportType: 'EQUIPMENT', facilityId,
    description: 'The hydraulic press 7 guard is moving again during vibration and needs another inspection.',
    locationText: 'Press line 2', equipmentText: 'Hydraulic press 7'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/reports/${reportId}`, 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.recurrence.count, 1);
  assert.equal(result.body.recurrence.related[0].equipmentText, 'Hydraulic press 7');
  assert.equal(result.body.correctiveAction.id, action.id);

  result = await responseJson(await worker.fetch(jsonRequest('/api/corrective-actions', 'POST', {
    title: 'Replace damaged mezzanine handrail',
    hazardDescription: 'Handrail at the west mezzanine stair landing is bent and no longer rigid.',
    facilityId,
    assignedToUserId: employee.userId,
    targetDate: '2099-07-01',
    priority: 'HIGH',
    controlType: 'ENGINEERING',
    interimControls: 'Area is barricaded until the rail is replaced.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.correctiveAction.reportId, null);
  assert.ok(result.body.correctiveAction.taskId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.counts.correctiveActions.open, 1);
  assert.equal(result.body.counts.correctiveActions.recurringHazards, 1);

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Corrective Owner', organizationName: 'Other Phase Four Tenant', email: 'other4@example.com', password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response);
  const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/corrective-actions/${action.id}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});

test('phase 5 compliance engine supports applicability, generated calendar work, evidence gating, verification, profiles, and tenant isolation', async () => {
  const env = await makeEnv();

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Compliance Owner', organizationName: 'Phase Five Manufacturing', email: 'owner5@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Compliance Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Compliance', lastName: 'Worker',
    email: 'compliance.worker@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  const inviteToken = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token: inviteToken, name: 'Compliance Worker', password: 'EmployeePassword123'
  }), env));
  const employeeCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/task-assignees', 'GET', null, ownerCookie, orgId), env));
  const employee = result.body.assignees.find((person) => person.name === 'Compliance Worker');
  assert.ok(employee?.userId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/compliance', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.requirements.length, 18);
  assert.equal(result.body.profiles.length, 1);
  assert.equal(result.body.applicability.length, 18);
  assert.equal(result.body.summary.pendingReview, 18);
  assert.ok(result.body.requirements.every((r) => r.sourceUrl?.startsWith('https://')));
  assert.ok(result.body.requirements.some((r) => r.agency === 'EPA'));
  assert.ok(result.body.requirements.some((r) => r.agency === 'DOT/PHMSA'));

  result = await responseJson(await worker.fetch(jsonRequest(`/api/compliance/profiles/${facilityId}`, 'PATCH', {
    naicsCode: '332710', employeeCount: 42,
    attributes: { hasPortableExtinguishers: true, hasLockoutTagout: true, hasRequiredRespiratorUse: false, hasPoweredIndustrialTrucks: true },
    notes: 'Machining and maintenance operations.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.profile.attributes.hasLockoutTagout, true);

  result = await responseJson(await worker.fetch(jsonRequest('/api/compliance', 'GET', null, ownerCookie, orgId), env));
  const lotoRequirement = result.body.requirements.find((r) => r.starterKey === 'osha-1910-147-c6i');
  const lotoApplicability = result.body.applicability.find((a) => a.requirementId === lotoRequirement.id && a.facilityId === facilityId);
  assert.equal(lotoApplicability.suggestion, 'LIKELY_APPLICABLE');
  const today = new Date().toISOString().slice(0, 10);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/compliance/applicability/${lotoApplicability.id}`, 'PATCH', {
    status: 'APPLICABLE', rationale: 'Maintenance employees service equipment with hazardous energy sources.',
    startDate: today, assignedToUserId: employee.userId
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);

  result = await responseJson(await worker.fetch(jsonRequest('/api/compliance', 'GET', null, ownerCookie, orgId), env));
  const generated = result.body.instances.filter((i) => i.requirementId === lotoRequirement.id);
  assert.ok(generated.length >= 1);
  const item = generated[0];
  assert.equal(item.assignedToUserId, employee.userId);
  assert.equal(item.citation, '29 CFR 1910.147(c)(6)(i)');

  result = await responseJson(await worker.fetch(jsonRequest('/api/compliance', 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.ok(result.body.instances.some((i) => i.id === item.id));

  result = await responseJson(await worker.fetch(jsonRequest(`/api/compliance/instances/${item.id}`, 'PATCH', {
    status: 'COMPLETED'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'COMPLIANCE_EVIDENCE_REQUIRED');

  const evidence = new FormData();
  evidence.set('file', new Blob(['annual-loto-inspection'], { type: 'application/pdf' }), 'loto-inspection.pdf');
  result = await responseJson(await worker.fetch(formRequest(`/api/compliance/instances/${item.id}/attachments`, evidence, employeeCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const attachmentId = result.body.attachment.id;

  const evidenceResponse = await worker.fetch(jsonRequest(`/api/compliance-attachments/${attachmentId}`, 'GET', null, employeeCookie, orgId), env);
  assert.equal(evidenceResponse.status, 200);
  assert.equal(await evidenceResponse.text(), 'annual-loto-inspection');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/compliance/instances/${item.id}`, 'PATCH', {
    status: 'COMPLETED', evidenceNotes: 'Annual energy-control procedure inspection completed and certification attached.'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.instance.status, 'COMPLETED');

  let task = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(item.taskId).first();
  assert.equal(task.status, 'COMPLETED');
  assert.equal(task.source_type, 'COMPLIANCE_INSTANCE');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${item.taskId}`, 'PATCH', { status: 'OPEN' }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'COMPLIANCE_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/compliance/instances/${item.id}`, 'PATCH', { status: 'VERIFIED' }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/compliance/instances/${item.id}`, 'PATCH', { status: 'VERIFIED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.instance.status, 'VERIFIED');
  task = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(item.taskId).first();
  assert.equal(task.status, 'VERIFIED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/compliance/requirements', 'POST', {
    agency: 'Internal', jurisdiction: 'Company', citation: 'SAFE-001', title: 'Quarterly safety committee review',
    description: 'Internal recurring management review.', recurrenceType: 'QUARTERLY', recurrenceInterval: 1,
    evidenceRequired: true, evidenceDescription: 'Meeting minutes or action list.', applicabilityQuestion: 'Is this internal review required for the facility?', defaultPriority: 'MEDIUM'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.requirement.citation, 'SAFE-001');

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.ok(result.body.counts.compliance);

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Owner Five', organizationName: 'Other Five Tenant', email: 'other5@example.com', password: 'SecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response);
  const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/compliance/instances/${item.id}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});

test('phase 6 training engine supports role/tag requirements, automatic assignments, evidence, acknowledgment, verification, renewals, certifications, and tenant isolation', async () => {
  const env = await makeEnv();

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Training Owner', organizationName: 'Phase Six Manufacturing', email: 'owner6@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Training Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Forklift', lastName: 'Worker',
    email: 'training.worker@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  const inviteToken = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token: inviteToken, name: 'Forklift Worker', password: 'EmployeePassword123'
  }), env));
  assert.equal(result.response.status, 200);
  const employeeCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/training', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.courses.length, 4);
  assert.equal(result.body.profiles.length, 2);
  const employeeProfile = result.body.profiles.find((p) => p.userName === 'Forklift Worker');
  assert.ok(employeeProfile?.userId);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/profiles/${employeeProfile.userId}`, 'PATCH', {
    primaryFacilityId: facilityId,
    jobTitle: 'Warehouse Associate',
    department: 'Shipping',
    equipmentTags: ['forklift', 'pallet jack'],
    hazardTags: ['mobile equipment'],
    notes: 'Operates PITs in the shipping area.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.profile.equipmentIds.length, 2, 'equipment given by name is linked to the equipment list');
  assert.equal(result.body.profile.jobTypeName, 'Warehouse Associate');

  result = await responseJson(await worker.fetch(jsonRequest('/api/training/courses', 'POST', {
    title: 'Site Forklift Refresher',
    description: 'Site-specific refresher and practical evaluation.',
    category: 'Equipment',
    deliveryType: 'ON_THE_JOB',
    durationMinutes: 45,
    passingScore: 80,
    evidenceRequired: true,
    recurrenceMonths: 12,
    dueWithinDays: 14,
    acknowledgmentRequired: true
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const courseId = result.body.course.id;

  const courseMaterial = new FormData();
  courseMaterial.set('title', 'Site Forklift Refresher Training Deck');
  courseMaterial.set('materialType', 'TRAINING_DOCUMENT');
  courseMaterial.set('versionLabel', '2026');
  courseMaterial.set('required', 'true');
  courseMaterial.set('file', new Blob(['documented-forklift-training-content'], { type: 'application/pdf' }), 'forklift-training-material.pdf');
  result = await responseJson(await worker.fetch(formRequest(`/api/training/courses/${courseId}/materials`, courseMaterial, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const courseMaterialId = result.body.material.id;
  const courseMaterialResponse = await worker.fetch(jsonRequest(`/api/training-course-materials/${courseMaterialId}`, 'GET', null, employeeCookie, orgId), env);
  assert.equal(courseMaterialResponse.status, 200);
  assert.equal(await courseMaterialResponse.text(), 'documented-forklift-training-content');

  result = await responseJson(await worker.fetch(jsonRequest('/api/training', 'GET', null, ownerCookie, orgId), env));
  const documentedCourse = result.body.courses.find((c) => c.id === courseId);
  assert.equal(documentedCourse.materialCount, 1);
  assert.equal(documentedCourse.documented, true);

  result = await responseJson(await worker.fetch(jsonRequest('/api/training/requirements', 'POST', {
    courseId,
    requiredRoles: ['EMPLOYEE'],
    facilityId,
    equipmentTags: ['forklift'],
    hazardTags: ['mobile equipment']
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const requirementId = result.body.requirement.id;

  assert.equal(result.body.assigned, 1, 'saving an active rule assigns the people it matches');

  const countAssignments = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM training_assignments').first()).n;
  await worker.scheduled({}, env, null);
  assert.equal(await countAssignments(), 1, 'the schedule does not assign twice');

  result = await responseJson(await worker.fetch(jsonRequest('/api/training', 'GET', null, ownerCookie, orgId), env));
  const assignment = result.body.assignments.find((a) => a.requirementId === requirementId);
  assert.ok(assignment);
  assert.equal(assignment.employeeUserId, employeeProfile.userId);
  assert.equal(assignment.status, 'ASSIGNED');
  assert.equal(assignment.evidenceRequired, true);
  assert.equal(assignment.verificationRequired, true);
  const assignmentId = assignment.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/training', 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.assignments.length, 1);
  assert.equal(result.body.assignments[0].id, assignmentId);
  assert.equal(result.body.profiles.length, 1);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/assignments/${assignmentId}`, 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.courseMaterials.length, 1);
  assert.equal(result.body.courseMaterials[0].id, courseMaterialId);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/assignments/${assignmentId}`, 'PATCH', {
    status: 'COMPLETED', score: 90, acknowledgmentText: 'I acknowledge that I completed this training and practical evaluation.', firstName: 'Forklift', lastName: 'Worker'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'TRAINING_EVIDENCE_REQUIRED');

  const evidence = new FormData();
  evidence.set('file', new Blob(['forklift-training-record'], { type: 'application/pdf' }), 'forklift-training.pdf');
  result = await responseJson(await worker.fetch(formRequest(`/api/training/assignments/${assignmentId}/attachments`, evidence, employeeCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const evidenceId = result.body.attachment.id;

  const evidenceResponse = await worker.fetch(jsonRequest(`/api/training-attachments/${evidenceId}`, 'GET', null, employeeCookie, orgId), env);
  assert.equal(evidenceResponse.status, 200);
  assert.equal(await evidenceResponse.text(), 'forklift-training-record');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/assignments/${assignmentId}`, 'PATCH', {
    status: 'COMPLETED', score: 70, acknowledgmentText: 'I acknowledge this completion attempt.', firstName: 'Forklift', lastName: 'Worker'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'PASSING_SCORE_REQUIRED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/assignments/${assignmentId}`, 'PATCH', {
    status: 'COMPLETED', score: 95,
    acknowledgmentText: 'I acknowledge that I completed this training and practical evaluation.', firstName: 'Forklift', lastName: 'Worker',
    completionNotes: 'Practical evaluation completed on the assigned truck.'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.assignment.status, 'COMPLETED');

  let task = await env.DB.prepare('SELECT * FROM tasks WHERE id=?').bind(assignment.taskId).first();
  assert.equal(task.status, 'COMPLETED');
  assert.equal(task.source_type, 'TRAINING_ASSIGNMENT');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${assignment.taskId}`, 'PATCH', { status: 'OPEN' }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'TRAINING_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${assignment.taskId}`, 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.linkedTrainingAssignment.id, assignmentId);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/assignments/${assignmentId}`, 'PATCH', { status: 'VERIFIED' }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 403);

  // Verification is blocked if the actual training source material is missing,
  // even when completion evidence, score, and acknowledgment are present.
  await env.DB.prepare('DELETE FROM training_course_materials WHERE id=?').bind(courseMaterialId).run();
  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/assignments/${assignmentId}`, 'PATCH', { status: 'VERIFIED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'TRAINING_DOCUMENTATION_REQUIRED');

  const replacementMaterial = new FormData();
  replacementMaterial.set('title', 'Site Forklift Refresher Training Deck');
  replacementMaterial.set('materialType', 'TRAINING_DOCUMENT');
  replacementMaterial.set('versionLabel', '2026');
  replacementMaterial.set('required', 'true');
  replacementMaterial.set('file', new Blob(['documented-forklift-training-content-v2'], { type: 'application/pdf' }), 'forklift-training-material.pdf');
  result = await responseJson(await worker.fetch(formRequest(`/api/training/courses/${courseId}/materials`, replacementMaterial, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/assignments/${assignmentId}`, 'PATCH', { status: 'VERIFIED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.assignment.status, 'VERIFIED');
  assert.ok(result.body.assignment.expiresAt);
  task = await env.DB.prepare('SELECT * FROM tasks WHERE id=?').bind(assignment.taskId).first();
  assert.equal(task.status, 'VERIFIED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/assignments/${assignmentId}`, 'PATCH', { status: 'IN_PROGRESS' }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'TRAINING_ASSIGNMENT_CLOSED');

  await worker.scheduled({}, env, null);
  assert.equal(await countAssignments(), 1, 'current training is not assigned again');

  const inTwoMonths = new Date();
  inTwoMonths.setUTCMonth(inTwoMonths.getUTCMonth() + 2);
  const expirationDate = inTwoMonths.toISOString().slice(0, 10);
  result = await responseJson(await worker.fetch(jsonRequest('/api/training/certifications', 'POST', {
    userId: employeeProfile.userId,
    facilityId,
    title: 'External Equipment Credential',
    issuer: 'Approved Training Provider',
    credentialNumber: 'CERT-6001',
    issuedDate: new Date().toISOString().slice(0, 10),
    expirationDate,
    renewalRequired: true,
    notes: 'Track renewal before expiration.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const certification = result.body.certification;
  assert.ok(certification.renewalTaskId);

  const certTask = await env.DB.prepare('SELECT * FROM tasks WHERE id=?').bind(certification.renewalTaskId).first();
  assert.equal(certTask.category, 'CERTIFICATION');
  assert.equal(certTask.source_type, 'CERTIFICATION_RECORD');
  assert.equal(certTask.assigned_to_user_id, employeeProfile.userId);
  assert.equal(certTask.due_date, expirationDate);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${certification.renewalTaskId}`, 'PATCH', { status: 'COMPLETED' }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'CERTIFICATION_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${certification.renewalTaskId}`, 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.linkedCertification.id, certification.id);

  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/certifications/${certification.id}`, 'PATCH', { expirationDate: yesterday }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 400);

  const certEvidence = new FormData();
  certEvidence.set('file', new Blob(['credential-scan'], { type: 'application/pdf' }), 'credential.pdf');
  result = await responseJson(await worker.fetch(formRequest(`/api/training/certifications/${certification.id}/attachments`, certEvidence, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.ok(result.body.counts.training);
  assert.equal(result.body.counts.training.open, 0);

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Owner Six', organizationName: 'Other Six Tenant', email: 'other6@example.com', password: 'SecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response);
  const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/assignments/${assignmentId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});


test('phase 7 controlled documents support versioning, publication, exact-version acknowledgments, reviews, retraining triggers, evidence, and tenant isolation', async () => {
  const env = await makeEnv();

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Document Owner', organizationName: 'Phase Seven Manufacturing', email: 'owner7@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Document Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Document', lastName: 'Worker',
    email: 'worker7@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  const token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Document Worker', password: 'EmployeePassword123'
  }), env));
  assert.equal(result.response.status, 200);
  const employeeCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/task-assignees', 'GET', null, ownerCookie, orgId), env));
  const employee = result.body.assignees.find((person) => person.name === 'Document Worker');
  assert.ok(employee?.userId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/training/courses', 'POST', {
    title: 'Revised LOTO Procedure Briefing', description: 'Retraining used when the controlled LOTO procedure changes.',
    category: 'Safety', deliveryType: 'DOCUMENT_REVIEW', acknowledgmentRequired: true
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const retrainingCourseId = result.body.course.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/documents', 'POST', {
    title: 'Lockout Tagout Program', documentType: 'SAFETY_PROGRAM', documentNumber: 'EHS-LOTO-001',
    description: 'Controlled hazardous-energy program.', facilityId, ownerUserId: employee.userId,
    reviewIntervalMonths: 12, acknowledgmentRequired: true, acknowledgmentRoles: ['EMPLOYEE'], acknowledgmentDueDays: 10,
    retrainingOnChange: true, linkedTrainingCourseId: retrainingCourseId,
    contentText: 'Version one controlled LOTO content.', changeSummary: 'Initial issue'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const documentId = result.body.document.id;
  const version1Id = result.body.version.id;
  assert.equal(result.body.version.versionNumber, 1);
  assert.equal(result.body.version.status, 'DRAFT');

  result = await responseJson(await worker.fetch(jsonRequest('/api/documents', 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.documents.length, 0, 'employees must not see unpublished controlled content');

  const attachmentForm = new FormData();
  attachmentForm.set('file', new Blob(['controlled-loto-v1'], { type: 'application/pdf' }), 'loto-v1.pdf');
  result = await responseJson(await worker.fetch(formRequest(`/api/document-versions/${version1Id}/attachments`, attachmentForm, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const attachmentId = result.body.attachment.id;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/document-versions/${version1Id}`, 'PATCH', { status: 'IN_REVIEW' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.version.status, 'IN_REVIEW');
  result = await responseJson(await worker.fetch(jsonRequest(`/api/document-versions/${version1Id}`, 'PATCH', { status: 'APPROVED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/document-versions/${version1Id}`, 'PATCH', { status: 'PUBLISHED', effectiveDate: new Date().toISOString().slice(0, 10) }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.version.status, 'PUBLISHED');
  assert.equal(result.body.acknowledgmentsCreated, 1);
  assert.equal(result.body.retrainingTriggersCreated, 0, 'initial issue does not trigger retraining-on-change');

  result = await responseJson(await worker.fetch(jsonRequest('/api/documents', 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.documents.length, 1);
  assert.equal(result.body.acknowledgments.length, 1);
  const ack1 = result.body.acknowledgments[0];
  assert.equal(ack1.status, 'ASSIGNED');
  assert.equal(result.body.summary.myAwaitingAcknowledgment, 1);

  const evidenceResponse = await worker.fetch(jsonRequest(`/api/document-attachments/${attachmentId}`, 'GET', null, employeeCookie, orgId), env);
  assert.equal(evidenceResponse.status, 200);
  assert.equal(await evidenceResponse.text(), 'controlled-loto-v1');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${ack1.taskId}`, 'PATCH', { status: 'COMPLETED' }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'DOCUMENT_ACKNOWLEDGMENT_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/document-acknowledgments/${ack1.id}`, 'PATCH', {
    status: 'ACKNOWLEDGED', acknowledgmentText: 'I reviewed and acknowledge version 1 of this controlled program.'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.acknowledgment.status, 'ACKNOWLEDGED');
  let ackTask = await env.DB.prepare('SELECT * FROM tasks WHERE id=?').bind(ack1.taskId).first();
  assert.equal(ackTask.status, 'VERIFIED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/documents/${documentId}/versions`, 'POST', {
    changeSummary: 'Updated machine-specific verification requirements.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const version2Id = result.body.version.id;
  assert.equal(result.body.version.versionNumber, 2);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/document-versions/${version2Id}`, 'PATCH', {
    contentText: 'Version two controlled LOTO content with revised verification requirements.',
    changeSummary: 'Updated machine-specific verification requirements.', status: 'IN_REVIEW'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/document-versions/${version2Id}`, 'PATCH', { status: 'APPROVED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/document-versions/${version2Id}`, 'PATCH', { status: 'PUBLISHED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.acknowledgmentsCreated, 1);
  assert.equal(result.body.retrainingTriggersCreated, 1);

  const v1 = await env.DB.prepare('SELECT status FROM document_versions WHERE id=?').bind(version1Id).first();
  const v2 = await env.DB.prepare('SELECT status FROM document_versions WHERE id=?').bind(version2Id).first();
  assert.equal(v1.status, 'SUPERSEDED');
  assert.equal(v2.status, 'PUBLISHED');

  const retraining = await env.DB.prepare('SELECT * FROM document_retraining_triggers WHERE version_id=? AND user_id=?').bind(version2Id, employee.userId).first();
  assert.ok(retraining);
  assert.equal(retraining.status, 'ASSIGNED');
  assert.ok(retraining.training_assignment_id);

  result = await responseJson(await worker.fetch(jsonRequest('/api/training', 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.ok(result.body.assignments.some((assignment) => assignment.id === retraining.training_assignment_id));

  result = await responseJson(await worker.fetch(jsonRequest(`/api/documents/${documentId}`, 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.versions[0].versionNumber, 2);
  assert.equal(result.body.retrainingTriggers.length, 1);
  assert.ok(result.body.document.periodicReviewTaskId);
  const reviewTaskId = result.body.document.periodicReviewTaskId;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${reviewTaskId}`, 'PATCH', { status: 'COMPLETED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'DOCUMENT_REVIEW_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/documents/${documentId}/reviews`, 'POST', {
    outcome: 'REVISION_REQUIRED', notes: 'Annual review found a procedure change that must be incorporated.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.outcome, 'REVISION_REQUIRED');
  assert.ok(result.body.createdVersionId);
  const v3 = await env.DB.prepare('SELECT * FROM document_versions WHERE id=?').bind(result.body.createdVersionId).first();
  assert.equal(v3.status, 'DRAFT');
  assert.equal(v3.version_number, 3);
  const reviewTask = await env.DB.prepare('SELECT * FROM tasks WHERE id=?').bind(reviewTaskId).first();
  assert.equal(reviewTask.status, 'VERIFIED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.ok(result.body.counts.documents);
  assert.equal(result.body.counts.documents.active, 1);

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Document Owner', organizationName: 'Other Seven Tenant', email: 'other7@example.com', password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response);
  const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/documents/${documentId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});


test('phase 8 inspections schedule checklists, evidence, findings, corrective actions, verification, and tenant isolation', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Inspection Owner', organizationName: 'Inspection Manufacturing', email: 'owner8@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Inspection Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Assigned', lastName: 'Inspector',
    email: 'inspector8@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  const token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Assigned Inspector', password: 'EmployeePassword123'
  }), env));
  assert.equal(result.response.status, 200);
  const employeeCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/task-assignees', 'GET', null, ownerCookie, orgId), env));
  const inspector = result.body.assignees.find((person) => person.name === 'Assigned Inspector');
  assert.ok(inspector?.userId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/inspections/templates', 'POST', {
    name: 'Monthly Facility Safety Inspection', description: 'Plant walkthrough checklist', category: 'FACILITY', facilityId,
    requiresVerification: true,
    sections: [
      { title: 'Walking surfaces', items: [
        { prompt: 'Aisles and walking surfaces are clear and free of trip hazards.', defaultPriority: 'HIGH' },
        { prompt: 'Floors are dry or appropriately controlled.', defaultPriority: 'MEDIUM' }
      ]},
      { title: 'Electrical', items: [
        { prompt: 'Electrical panels are accessible and covers are installed.', defaultPriority: 'CRITICAL' }
      ]}
    ]
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.itemCount, 3);
  const templateId = result.body.template.id;

  const dueDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  result = await responseJson(await worker.fetch(jsonRequest('/api/inspections/schedules', 'POST', {
    templateId, facilityId, assignedToUserId: inspector.userId, recurrenceType: 'ONE_TIME', recurrenceInterval: 1, nextDueDate: dueDate
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.generated, 1);

  result = await responseJson(await worker.fetch(jsonRequest('/api/inspections', 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.runs.length, 1);
  const runId = result.body.runs[0].id;
  assert.equal(result.body.runs[0].status, 'SCHEDULED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/inspections/runs/${runId}`, 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.sections.length, 2);
  assert.equal(result.body.responses.length, 3);
  const responses = result.body.responses;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/inspections/runs/${runId}`, 'PATCH', {
    status: 'IN_PROGRESS', responses: [
      { itemId: responses[0].itemId, result: 'FINDING', notes: 'Pallet blocks the aisle.', priority: 'HIGH' },
      { itemId: responses[1].itemId, result: 'COMPLIANT', notes: 'Dry and controlled.' },
      { itemId: responses[2].itemId, result: 'COMPLIANT', notes: 'Panel clearance acceptable.' }
    ]
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.run.status, 'IN_PROGRESS');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/inspections/runs/${runId}`, 'GET', null, employeeCookie, orgId), env));
  const findingResponse = result.body.responses.find((r) => r.result === 'FINDING');
  assert.ok(findingResponse);
  const evidenceForm = new FormData();
  evidenceForm.set('file', new Blob(['blocked-aisle-photo'], { type: 'image/jpeg' }), 'aisle.jpg');
  result = await responseJson(await worker.fetch(formRequest(`/api/inspection-responses/${findingResponse.id}/attachments`, evidenceForm, employeeCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const attachmentId = result.body.attachment.id;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/inspections/runs/${runId}`, 'PATCH', {
    status: 'SUBMITTED', notes: 'Walkthrough completed.'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.run.status, 'SUBMITTED');
  assert.equal(result.body.run.findingCount, 1);

  const evidenceResponse = await worker.fetch(jsonRequest(`/api/inspection-attachments/${attachmentId}`, 'GET', null, ownerCookie, orgId), env);
  assert.equal(evidenceResponse.status, 200);
  assert.equal(await evidenceResponse.text(), 'blocked-aisle-photo');

  const correctiveRows = await env.DB.prepare(`SELECT ca.*, t.source_type FROM corrective_actions ca JOIN tasks t ON t.id=ca.task_id WHERE ca.organization_id=?`).bind(orgId).all();
  assert.equal(correctiveRows.results.length, 1);
  assert.equal(correctiveRows.results[0].source_type, 'INSPECTION_FINDING');
  assert.equal(correctiveRows.results[0].priority, 'HIGH');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/inspections/runs/${runId}`, 'PATCH', {
    status: 'VERIFIED', verificationNotes: 'Finding documented and corrective action opened.'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 403, 'employee cannot verify an inspection');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/inspections/runs/${runId}`, 'PATCH', {
    status: 'VERIFIED', verificationNotes: 'Finding documented and corrective action opened.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.run.status, 'VERIFIED');

  const runRow = await env.DB.prepare('SELECT task_id FROM inspection_runs WHERE id=?').bind(runId).first();
  let taskRow = await env.DB.prepare('SELECT status FROM tasks WHERE id=?').bind(runRow.task_id).first();
  assert.equal(taskRow.status, 'VERIFIED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${runRow.task_id}`, 'PATCH', { status: 'OPEN' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'INSPECTION_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.counts.inspections.findings, 1);
  assert.ok(result.body.recentInspections.some((r) => r.id === runId));

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Inspection Owner', organizationName: 'Other Inspection Tenant', email: 'other8@example.com', password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response);
  const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/inspections/runs/${runId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});

test('phase 9 incidents support investigations, severe-event review, OSHA recordkeeping exports, evidence, and tenant isolation', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Incident Owner', organizationName: 'Incident Manufacturing', email: 'owner9@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Incident Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Incident', lastName: 'Supervisor',
    email: 'supervisor9@example.com', role: 'SUPERVISOR', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  const token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Incident Supervisor', password: 'SupervisorPassword123'
  }), env));
  assert.equal(result.response.status, 200);
  const supervisorCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/task-assignees', 'GET', null, ownerCookie, orgId), env));
  const supervisor = result.body.assignees.find((p) => p.name === 'Incident Supervisor');
  assert.ok(supervisor?.userId);

  const occurredAt = '2026-10-01T14:00:00.000Z';
  const learnedAt = '2026-10-01T14:30:00.000Z';
  result = await responseJson(await worker.fetch(jsonRequest('/api/incidents', 'POST', {
    facilityId, incidentType: 'INJURY', title: 'Machine hand injury',
    description: 'Employee hand was injured while clearing material from equipment.',
    locationText: 'Production Line 2', occurredAt, employerLearnedAt: learnedAt,
    affectedPersonName: 'Example Worker', affectedPersonJobTitle: 'Machine Operator',
    injuryIllnessDescription: 'Hand laceration requiring hospital treatment.', bodyPart: 'Right hand',
    inpatientHospitalization: true, assignedToUserId: supervisor.userId, privacyCase: false
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const incidentId = result.body.incident.id;
  assert.equal(result.body.incident.severeReportingStatus, 'PENDING_REVIEW');
  assert.equal(result.body.incident.recordabilityStatus, 'PENDING');
  assert.ok(result.body.incident.severeReportingDeadline);

  const incidentTask = await env.DB.prepare('SELECT * FROM tasks WHERE source_type=? AND source_id=?').bind('INCIDENT_CASE', incidentId).first();
  assert.ok(incidentTask);
  assert.equal(incidentTask.category, 'INCIDENT_FOLLOWUP');
  assert.equal(incidentTask.status, 'IN_PROGRESS');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/incidents/${incidentId}`, 'PATCH', {
    status: 'RECORDABILITY_REVIEW',
    investigation: {
      immediateCauses: 'Guard access occurred during material clearing.',
      rootCauses: 'Procedure did not define a safe clearing method.',
      contributingFactors: 'Production pressure and unclear shutdown trigger.',
      correctiveSummary: 'Revise clearing procedure and retrain affected operators.',
      completed: true
    },
    recordabilityStatus: 'RECORDABLE'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 403, 'supervisor cannot make final OSHA recordability decision');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/incidents/${incidentId}`, 'PATCH', {
    status: 'RECORDABILITY_REVIEW',
    investigation: {
      immediateCauses: 'Guard access occurred during material clearing.',
      rootCauses: 'Procedure did not define a safe clearing method.',
      contributingFactors: 'Production pressure and unclear shutdown trigger.',
      correctiveSummary: 'Revise clearing procedure and retrain affected operators.',
      completed: true
    }
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/incidents/${incidentId}/witnesses`, 'POST', {
    name: 'Witness One', contact: 'Shift A', statement: 'Observed the employee request assistance after the event.'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201);

  const evidenceForm = new FormData();
  evidenceForm.set('file', new Blob(['incident-photo'], { type: 'image/jpeg' }), 'incident.jpg');
  result = await responseJson(await worker.fetch(formRequest(`/api/incidents/${incidentId}/attachments`, evidenceForm, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const attachmentId = result.body.attachment.id;
  const evidenceResponse = await worker.fetch(jsonRequest(`/api/incident-attachments/${attachmentId}`, 'GET', null, ownerCookie, orgId), env);
  assert.equal(evidenceResponse.status, 200);
  assert.equal(await evidenceResponse.text(), 'incident-photo');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/incidents/${incidentId}`, 'PATCH', {
    status: 'RECORDABILITY_REVIEW',
    severeReportingStatus: 'REPORTED', severeReportingNotes: 'Employer representative reviewed and recorded the reporting action.',
    recordabilityStatus: 'RECORDABLE', recordabilityRationale: 'Case involved treatment beyond first aid and restricted work.',
    caseClassification: 'JOB_TRANSFER_RESTRICTION', daysAway: 0, daysRestricted: 4, healthOutcomeType: 'INJURY'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.incident.recordabilityStatus, 'RECORDABLE');
  assert.equal(result.body.incident.severeReportingStatus, 'REPORTED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/incidents/osha-summary?facilityId=${encodeURIComponent(facilityId)}&year=2026`, 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.summary.totalRecordable, 1);
  assert.equal(result.body.summary.jobTransferRestrictionCases, 1);
  assert.equal(result.body.summary.totalDaysRestricted, 4);

  result = await responseJson(await worker.fetch(jsonRequest('/api/incidents/osha-annual', 'PUT', {
    facilityId, year: 2026, annualAverageEmployees: 42, totalHoursWorked: 84200, certify: true, certificationTitle: 'President'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);

  const logExport = await worker.fetch(jsonRequest(`/api/incidents/osha-300.csv?facilityId=${encodeURIComponent(facilityId)}&year=2026`, 'GET', null, ownerCookie, orgId), env);
  assert.equal(logExport.status, 200);
  const logCsv = await logExport.text();
  assert.match(logCsv, /Machine Operator/);
  assert.match(logCsv, /INC-2026-/);

  const detailExport = await worker.fetch(jsonRequest(`/api/incidents/osha-301.csv?incidentId=${encodeURIComponent(incidentId)}`, 'GET', null, ownerCookie, orgId), env);
  assert.equal(detailExport.status, 200);
  assert.match(await detailExport.text(), /Production Line 2/);

  const summaryExport = await worker.fetch(jsonRequest(`/api/incidents/osha-300a.csv?facilityId=${encodeURIComponent(facilityId)}&year=2026`, 'GET', null, ownerCookie, orgId), env);
  assert.equal(summaryExport.status, 200);
  assert.match(await summaryExport.text(), /84200/);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/incidents/${incidentId}`, 'PATCH', { status: 'CLOSED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.incident.status, 'CLOSED');
  const closedTask = await env.DB.prepare('SELECT status FROM tasks WHERE id=?').bind(incidentTask.id).first();
  assert.equal(closedTask.status, 'VERIFIED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${incidentTask.id}`, 'PATCH', { status: 'OPEN' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'INCIDENT_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.counts.incidents.recordableYtd, 1);
  assert.ok(result.body.recentIncidents.some((i) => i.id === incidentId));

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Incident Owner', organizationName: 'Other Incident Tenant', email: 'other9@example.com', password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response); const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/incidents/${incidentId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});

test('phase 10 assets support equipment lifecycle, QR lookup, due tasks, authorization, corrective findings, maintenance, evidence, links, and tenant isolation', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Asset Owner', organizationName: 'Asset Manufacturing', email: 'owner10@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response); const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Asset Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Asset', lastName: 'Supervisor',
    email: 'supervisor10@example.com', role: 'SUPERVISOR', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  let token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Asset Supervisor', password: 'SupervisorPassword123'
  }), env));
  const supervisorCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Forklift', lastName: 'Operator',
    email: 'operator10@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Forklift Operator', password: 'OperatorPassword123'
  }), env));
  const employeeCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/task-assignees', 'GET', null, ownerCookie, orgId), env));
  const operator = result.body.assignees.find((p) => p.name === 'Forklift Operator');
  assert.ok(operator?.userId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/assets', 'POST', {
    facilityId, assetTag: 'FL-014', assetType: 'FORKLIFT', name: 'Warehouse Forklift 14', manufacturer: 'Example Lift', model: 'X14', serialNumber: 'SER-0014',
    locationText: 'Warehouse bay 2', status: 'ACTIVE', requiresAuthorization: true,
    inspectionIntervalDays: 30, maintenanceIntervalDays: 90,
    nextInspectionDate: '2099-01-15', nextMaintenanceDate: '2099-03-01', safetyNotes: 'Complete pre-use checks before operation.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const asset = result.body.asset; const assetId = asset.id;
  assert.equal(asset.assetTag, 'FL-014');
  assert.ok(asset.qrToken);
  assert.ok(asset.inspectionTaskId);
  assert.ok(asset.maintenanceTaskId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/assets', 'POST', {
    facilityId, assetTag: 'SUP-FAIL', assetType: 'MACHINE', name: 'Unauthorized create attempt'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/public/assets/${encodeURIComponent(asset.qrToken)}`, 'GET'), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.asset.assetTag, 'FL-014');
  assert.match(result.body.reportUrl, /\/report\//);

  result = await responseJson(await worker.fetch(jsonRequest('/api/assets', 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.assets.length, 1);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/assets/${assetId}`, 'PATCH', { status: 'OUT_OF_SERVICE' }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/assets/${assetId}/authorizations`, 'PUT', {
    userId: operator.userId, authorizationType: 'OPERATOR', qualification: 'Powered industrial truck practical evaluation', expiresOn: '2099-12-31', status: 'ACTIVE'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/assets/${assetId}/inspections`, 'POST', {
    inspectionDate: '2099-01-10', result: 'OUT_OF_SERVICE', priority: 'CRITICAL', notes: 'Hydraulic line is leaking near the mast; remove from service.', assignedToUserId: operator.userId
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.asset.status, 'OUT_OF_SERVICE');
  assert.ok(result.body.inspection.correctiveActionId);
  const correctiveId = result.body.inspection.correctiveActionId;

  const corrective = await env.DB.prepare('SELECT * FROM corrective_actions WHERE id=?').bind(correctiveId).first();
  assert.ok(corrective);
  assert.equal(corrective.priority, 'CRITICAL');
  assert.equal(corrective.assigned_to_user_id, operator.userId);

  const oldInspectionTask = await env.DB.prepare('SELECT status FROM tasks WHERE id=?').bind(asset.inspectionTaskId).first();
  assert.equal(oldInspectionTask.status, 'VERIFIED');
  const updatedAsset = await env.DB.prepare('SELECT * FROM safety_assets WHERE id=?').bind(assetId).first();
  assert.ok(updatedAsset.inspection_task_id);
  assert.notEqual(updatedAsset.inspection_task_id, asset.inspectionTaskId);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${updatedAsset.inspection_task_id}`, 'PATCH', { status: 'COMPLETED' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'ASSET_TASK_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/assets/${assetId}/maintenance`, 'POST', {
    performedOn: '2099-01-11', serviceType: 'Hydraulic repair', description: 'Replaced leaking hose, cleaned area, pressure tested, and returned unit to service.', result: 'RETURNED_TO_SERVICE', workOrderRef: 'WO-1001', costCents: 18500
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.asset.status, 'ACTIVE');

  const assetFile = new FormData();
  assetFile.set('attachmentType', 'MANUAL');
  assetFile.set('file', new Blob(['forklift-manual'], { type: 'application/pdf' }), 'forklift-manual.pdf');
  result = await responseJson(await worker.fetch(formRequest(`/api/assets/${assetId}/attachments`, assetFile, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const attachmentId = result.body.attachment.id;
  const attachmentResponse = await worker.fetch(jsonRequest(`/api/asset-attachments/${attachmentId}`, 'GET', null, employeeCookie, orgId), env);
  assert.equal(attachmentResponse.status, 200);
  assert.equal(await attachmentResponse.text(), 'forklift-manual');

  result = await responseJson(await worker.fetch(jsonRequest('/api/reports', 'POST', {
    reportType: 'EQUIPMENT', facilityId, description: 'Forklift horn intermittently fails during the pre-use check.', locationText: 'Warehouse bay 2', equipmentText: 'FL-014'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const reportId = result.body.report.id; const reportPublicId = result.body.report.publicId;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/assets/${assetId}/links`, 'POST', {
    recordType: 'SAFETY_REPORT', recordRef: reportPublicId
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/assets/${assetId}`, 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.authorizations.length, 1);
  assert.ok(result.body.inspections.some((i) => i.correctiveActionId === correctiveId));
  assert.ok(result.body.maintenance.length >= 1);
  assert.ok(result.body.attachments.some((a) => a.id === attachmentId));
  assert.ok(result.body.links.some((l) => l.recordType === 'SAFETY_REPORT' && l.recordId === reportId));
  assert.match(result.body.qrUrl, /\/asset\//);

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.counts.assets.active, 1);
  assert.ok(result.body.recentAssets.some((a) => a.id === assetId));

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Asset Owner', organizationName: 'Other Asset Tenant', email: 'other10@example.com', password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response); const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/assets/${assetId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});

test('phase 11 chemicals support SDS revisions, QR access, HazCom review tasks, locations, hazards, training triggers, and tenant isolation', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Chemical Owner', organizationName: 'Chemical Manufacturing', email: 'owner11@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response); const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Chemical Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Chemical', lastName: 'Worker',
    email: 'chemicalworker11@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  let token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Chemical Worker', password: 'EmployeePassword123'
  }), env));
  const employeeCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/training', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  const hazcomCourse = result.body.courses.find((c) => c.title === 'Hazard Communication Awareness');
  assert.ok(hazcomCourse?.id);

  result = await responseJson(await worker.fetch(jsonRequest('/api/task-assignees', 'GET', null, ownerCookie, orgId), env));
  const workerUser = result.body.assignees.find((p) => p.name === 'Chemical Worker');
  assert.ok(workerUser?.userId);

  result = await responseJson(await worker.fetch(jsonRequest('/api/chemicals', 'POST', {
    facilityId,
    productName: 'Example Solvent 2000', manufacturer: 'Example Chemical Co', productCode: 'EX-2000', casNumber: 'Mixture', physicalForm: 'Liquid',
    signalWord: 'DANGER', hazardSummary: 'Flammable liquid and vapor. Causes serious eye irritation.', ppeGuidance: 'Use reviewed site PPE requirements.',
    storageGuidance: 'Store in the designated flammable-liquid storage area.', firstAidGuidance: 'Follow current SDS first-aid measures.', spillGuidance: 'Follow site spill response procedure.',
    trainingRequired: true, trainingCourseId: hazcomCourse.id, locationName: 'Flammable cabinet A', quantity: 5, quantityUnit: 'gal'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const chemical = result.body.chemical; const chemicalId = chemical.id;
  assert.ok(chemical.qrToken);
  assert.ok(chemical.reviewTaskId);
  assert.equal(chemical.reviewStatus, 'PENDING_REVIEW');
  assert.equal(chemical.missingSds, true);

  result = await responseJson(await worker.fetch(jsonRequest('/api/chemicals', 'GET', null, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.chemicals.length, 1);

  result = await responseJson(await worker.fetch(jsonRequest('/api/chemicals', 'POST', {
    facilityId, productName: 'Unauthorized Chemical'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/chemicals/${chemicalId}`, 'PATCH', {
    reviewStatus: 'APPROVED', reviewNotes: 'Attempted before SDS.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'SDS_REQUIRED');

  const sdsForm = new FormData();
  sdsForm.set('revisionLabel', 'Rev 2026-01');
  sdsForm.set('revisionDate', '2026-09-15');
  sdsForm.set('receivedDate', '2026-10-01');
  sdsForm.set('file', new Blob(['sds-version-one'], { type: 'application/pdf' }), 'example-solvent-sds.pdf');
  result = await responseJson(await worker.fetch(formRequest(`/api/chemicals/${chemicalId}/sds`, sdsForm, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const sdsId = result.body.sds.id;
  assert.equal(result.body.reviewStatus, 'PENDING_REVIEW');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/chemicals/${chemicalId}/locations`, 'POST', {
    locationName: 'Line 2 use point', quantity: 1, quantityUnit: 'gal', notes: 'Daily-use container'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/chemicals/${chemicalId}/hazards`, 'POST', {
    category: 'PHYSICAL', hazardCode: 'H225', hazardText: 'Highly flammable liquid and vapor'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/public/chemicals/${encodeURIComponent(chemical.qrToken)}`, 'GET'), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.chemical.productName, 'Example Solvent 2000');
  assert.equal(result.body.chemical.hasCurrentSds, true);
  assert.ok(result.body.sdsUrl);
  assert.ok(result.body.chemical.locations.includes('Flammable cabinet A'));
  assert.equal(result.body.chemical.hazards[0].hazard_code, 'H225');

  const publicSds = await worker.fetch(jsonRequest(`/api/public/chemicals/${encodeURIComponent(chemical.qrToken)}/sds`, 'GET'), env);
  assert.equal(publicSds.status, 200);
  assert.equal(await publicSds.text(), 'sds-version-one');

  const privateSds = await worker.fetch(jsonRequest(`/api/chemical-sds/${sdsId}`, 'GET', null, employeeCookie, orgId), env);
  assert.equal(privateSds.status, 200);
  assert.equal(await privateSds.text(), 'sds-version-one');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/chemicals/${chemicalId}/training-targets`, 'PUT', {
    userIds: [workerUser.userId]
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.count, 1);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/chemicals/${chemicalId}`, 'PATCH', {
    reviewStatus: 'APPROVED', reviewNotes: 'SDS, labeling, storage, PPE, and training implications reviewed.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.chemical.reviewStatus, 'APPROVED');

  const reviewTask = await env.DB.prepare('SELECT status, source_type FROM tasks WHERE id=?').bind(chemical.reviewTaskId).first();
  assert.equal(reviewTask.status, 'VERIFIED');
  assert.equal(reviewTask.source_type, 'CHEMICAL_HAZCOM_REVIEW');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${chemical.reviewTaskId}`, 'PATCH', { status: 'OPEN' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'CHEMICAL_REVIEW_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/chemicals/${chemicalId}/training-trigger`, 'POST', {
    dueDate: '2099-02-01'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.created, 1);
  const assignmentId = result.body.assignmentIds[0];
  const assignment = await env.DB.prepare('SELECT * FROM training_assignments WHERE id=?').bind(assignmentId).first();
  assert.equal(assignment.employee_user_id, workerUser.userId);
  assert.equal(assignment.course_id, hazcomCourse.id);
  assert.equal(assignment.facility_id, facilityId);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/chemicals/${chemicalId}/training-trigger`, 'POST', {
    dueDate: '2099-02-01'
  }, ownerCookie, orgId), env));
  assert.equal(result.body.created, 0);
  assert.equal(result.body.skipped, 1);

  const sdsForm2 = new FormData();
  sdsForm2.set('revisionLabel', 'Rev 2026-02');
  sdsForm2.set('revisionDate', '2026-10-01');
  sdsForm2.set('receivedDate', '2026-10-01');
  sdsForm2.set('file', new Blob(['sds-version-two'], { type: 'application/pdf' }), 'example-solvent-sds-rev2.pdf');
  result = await responseJson(await worker.fetch(formRequest(`/api/chemicals/${chemicalId}/sds`, sdsForm2, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const secondSdsId = result.body.sds.id;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/chemicals/${chemicalId}`, 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.chemical.currentSdsRevisionId, secondSdsId);
  assert.equal(result.body.chemical.reviewStatus, 'PENDING_REVIEW');
  assert.equal(result.body.sdsRevisions.length, 2);
  assert.equal(result.body.locations.length, 2);
  assert.equal(result.body.hazards.length, 1);
  assert.equal(result.body.trainingTargets.filter((t) => t.active).length, 1);
  assert.equal(result.body.trainingLinks.length, 1);
  assert.match(result.body.qrUrl, /\/chemical\//);

  const newReviewTask = await env.DB.prepare('SELECT review_task_id FROM chemicals WHERE id=?').bind(chemicalId).first();
  assert.ok(newReviewTask.review_task_id);
  assert.notEqual(newReviewTask.review_task_id, chemical.reviewTaskId);
  const newTask = await env.DB.prepare('SELECT status FROM tasks WHERE id=?').bind(newReviewTask.review_task_id).first();
  assert.equal(newTask.status, 'OPEN');

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.counts.chemicals.active, 1);
  assert.equal(result.body.counts.chemicals.needsReview, 1);
  assert.equal(result.body.counts.chemicals.missingSds, 0);
  assert.ok(result.body.recentChemicals.some((c) => c.id === chemicalId));

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Chemical Owner', organizationName: 'Other Chemical Tenant', email: 'other11@example.com', password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response); const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/chemicals/${chemicalId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});

test('phase 12 JSA/JHA and permit-to-work support risk steps, acknowledgments, controlled tasks, authorization, measurements, files, closeout, and tenant isolation', async () => {
  const env = await makeEnv();

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Work Safety Owner', organizationName: 'Permit Manufacturing', email: 'owner12@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response); const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Permit Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  const facilityId = result.body.facility.id;

  // Supervisor
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Permit', lastName: 'Supervisor',
    email: 'supervisor12@example.com', role: 'SUPERVISOR', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  let token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Permit Supervisor', password: 'SupervisorPassword123'
  }), env));
  const supervisorCookie = cookieFrom(result.response);

  // Employee
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Permit', lastName: 'Worker',
    email: 'worker12@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Permit Worker', password: 'EmployeePassword123'
  }), env));
  const employeeCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/task-assignees', 'GET', null, ownerCookie, orgId), env));
  const supervisor = result.body.assignees.find((p) => p.name === 'Permit Supervisor');
  const employee = result.body.assignees.find((p) => p.name === 'Permit Worker');
  assert.ok(supervisor?.userId); assert.ok(employee?.userId);

  // Draft a JSA/JHA.
  result = await responseJson(await worker.fetch(jsonRequest('/api/jsas/templates', 'POST', {
    facilityId, title: 'Replace mixer drive motor', description: 'JHA for isolating the mixer and replacing the drive motor.', workArea: 'Mixing Line 2', ownerUserId: supervisor.userId
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const templateId = result.body.template.id;
  assert.equal(result.body.template.status, 'DRAFT');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/jsas/templates/${templateId}/steps`, 'POST', {
    sequenceNumber: 1, taskStep: 'Shut down and isolate mixer energy sources', hazard: 'Unexpected startup / stored energy', severity: 5, likelihood: 3, exposure: 3,
    controls: 'Use the site energy-control procedure, apply locks/tags, release stored energy, and verify isolation before work.', ppe: 'Site-required PPE'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.step.riskLevel, 'HIGH');
  assert.equal(result.body.step.riskScore, 45);

  // Supervisor cannot approve a JSA/JHA.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/jsas/templates/${templateId}`, 'PATCH', { status: 'APPROVED' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/jsas/templates/${templateId}`, 'PATCH', { status: 'APPROVED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.template.status, 'APPROVED');

  // Approved templates are immutable.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/jsas/templates/${templateId}`, 'PATCH', { title: 'Changed after approval' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'JSA_IMMUTABLE');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/jsas/templates/${templateId}/runs`, 'POST', {
    supervisorUserId: supervisor.userId, workerUserIds: [employee.userId], scheduledDate: '2099-03-10', workLocation: 'Mixing Line 2', workDescription: 'Planned motor replacement during shutdown.'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const jsaRunId = result.body.run.id; const jsaTaskId = result.body.run.taskId;
  assert.equal(result.body.run.workerCount, 1);
  assert.equal(result.body.run.unacknowledgedCount, 1);

  // Cannot move to Ready until worker acknowledgement exists.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/jsas/runs/${jsaRunId}`, 'PATCH', { status: 'READY' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'JSA_ACKNOWLEDGMENTS_REQUIRED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/jsas/runs/${jsaRunId}/acknowledge`, 'POST', {}, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.acknowledged, true);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/jsas/runs/${jsaRunId}`, 'PATCH', { status: 'READY' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.run.status, 'READY');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${jsaTaskId}`, 'PATCH', { status: 'COMPLETED' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'JSA_RUN_CONTROLLED');

  // Request a permit linked to the ready JSA.
  result = await responseJson(await worker.fetch(jsonRequest('/api/permits', 'POST', {
    facilityId, permitType: 'LOTO', title: 'Mixer drive motor replacement', description: 'Permit for maintenance shutdown and motor replacement.', workLocation: 'Mixing Line 2',
    hazards: 'Unexpected startup, electrical energy, stored mechanical energy.', controls: 'Follow reviewed JSA and site energy-control procedure.', ppe: 'Site-required PPE',
    jsaRequired: true, jsaRunId, responsibleUserId: supervisor.userId, plannedStart: '2099-03-10T14:00:00Z', plannedEnd: '2099-03-10T20:00:00Z'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const permitId = result.body.permit.id; const permitTaskId = result.body.permit.taskId;
  assert.equal(result.body.permit.status, 'REQUESTED');
  assert.equal(result.body.permit.checklistCount > 0, true);
  assert.equal(result.body.permit.workerCount, 1);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}`, 'GET', null, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  const checklist = result.body.checklist;
  assert.ok(checklist.length >= 6);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}/workers`, 'PUT', {
    workers: [
      { userId: supervisor.userId, workerRole: 'RESPONSIBLE_PERSON' },
      { userId: employee.userId, workerRole: 'WORKER' }
    ]
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.count, 2);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}/checklist`, 'PUT', {
    items: checklist.map((item) => ({ id: item.id, response: 'YES', notes: 'Verified for planned work.' }))
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.updated, checklist.length);

  // Submit for review; supervisor cannot approve it.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}`, 'PATCH', { status: 'UNDER_REVIEW' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}`, 'PATCH', { status: 'APPROVED' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}`, 'PATCH', { status: 'APPROVED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.permit.status, 'APPROVED');

  // Activation is blocked until every permit worker acknowledges.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}`, 'PATCH', { status: 'ACTIVE' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'PERMIT_ACKNOWLEDGMENTS_REQUIRED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}/acknowledge`, 'POST', {}, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}/acknowledge`, 'POST', {}, employeeCookie, orgId), env));
  assert.equal(result.response.status, 200);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}`, 'PATCH', { status: 'ACTIVE' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.permit.status, 'ACTIVE');

  // Generic task updates cannot bypass the permit workflow.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${permitTaskId}`, 'PATCH', { status: 'COMPLETED' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'WORK_PERMIT_CONTROLLED');

  // Assigned worker can record a field reading and evidence while active.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}/measurements`, 'POST', {
    metric: 'Voltage verification', value: 0, unit: 'V', readingAt: '2099-03-10T14:20:00Z', location: 'Mixer disconnect', notes: 'Recorded after isolation verification.'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.measurement.value, 0);

  const evidenceForm = new FormData();
  evidenceForm.set('attachmentType', 'TEST_RECORD');
  evidenceForm.set('file', new Blob(['permit-test-record'], { type: 'application/pdf' }), 'verification-record.pdf');
  result = await responseJson(await worker.fetch(formRequest(`/api/permits/${permitId}/attachments`, evidenceForm, employeeCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const attachmentId = result.body.attachment.id;
  const attachmentResponse = await worker.fetch(jsonRequest(`/api/permit-attachments/${attachmentId}`, 'GET', null, employeeCookie, orgId), env);
  assert.equal(attachmentResponse.status, 200);
  assert.equal(await attachmentResponse.text(), 'permit-test-record');

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.counts.jsa.approvedTemplates, 1);
  assert.equal(result.body.counts.jsa.openRuns, 1);
  assert.equal(result.body.counts.permits.active, 1);
  assert.ok(result.body.recentPermits.some((p) => p.id === permitId));

  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}`, 'PATCH', {
    status: 'CLOSED', closeoutNotes: 'Work complete. Locks removed under the site procedure, area inspected, and equipment returned to operations.'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.permit.status, 'CLOSED');

  const permitTask = await env.DB.prepare('SELECT status FROM tasks WHERE id=?').bind(permitTaskId).first();
  assert.equal(permitTask.status, 'VERIFIED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/jsas/runs/${jsaRunId}`, 'PATCH', { status: 'ACTIVE' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/jsas/runs/${jsaRunId}`, 'PATCH', { status: 'COMPLETED' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  const jsaTask = await env.DB.prepare('SELECT status FROM tasks WHERE id=?').bind(jsaTaskId).first();
  assert.equal(jsaTask.status, 'VERIFIED');

  // Tenant isolation.
  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Permit Owner', organizationName: 'Other Permit Tenant', email: 'other12@example.com', password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response); const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/permits/${permitId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/jsas/runs/${jsaRunId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});

test('phase 13 emergency preparedness supports EAPs, contacts, muster points, recurring drills, accountability, findings, verification, controlled tasks, and tenant isolation', async () => {
  const env = await makeEnv();

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Emergency Owner', organizationName: 'Emergency Ready Manufacturing', email: 'owner13@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response); const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Main Emergency Plant', code: 'EAP', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201); const facilityId = result.body.facility.id;

  async function inviteUser(email, role, name, password) {
    let r = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { ...nameParts(name),
      email, role, facilityScope: 'LIMITED', facilityIds: [facilityId]
    }, ownerCookie, orgId), env));
    const token = new URL(r.body.inviteUrl).searchParams.get('invite');
    r = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', { token, name, password }), env));
    assert.equal(r.response.status, 200);
    const cookie = cookieFrom(r.response);
    const me = await responseJson(await worker.fetch(jsonRequest('/api/auth/me', 'GET', null, cookie), env));
    return { cookie, userId: me.body.user.id };
  }

  const supervisor = await inviteUser('supervisor13@example.com', 'SUPERVISOR', 'Emergency Supervisor', 'SupervisorPassword123');
  const employee = await inviteUser('employee13@example.com', 'EMPLOYEE', 'Emergency Employee', 'EmployeePassword123');

  result = await responseJson(await worker.fetch(jsonRequest('/api/emergency/plans', 'POST', {
    facilityId, title: 'Main Plant Emergency Action Plan', status: 'ACTIVE', coordinatorUserId: supervisor.userId,
    alarmMethods: 'Audible alarm and mass notification.',
    evacuationProcedures: 'Stop work when safe, use marked exits, and report to the assigned muster point.',
    employeeAccounting: 'Supervisors account for assigned workers at muster points and report missing persons.',
    rescueMedical: 'Call 911 and trained first-aid responders.', reportingProcedures: 'Notify supervision and emergency services as required.',
    effectiveDate: '2099-01-01', reviewDueDate: '2099-12-31'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201); assert.equal(result.body.plan.status, 'ACTIVE');

  result = await responseJson(await worker.fetch(jsonRequest('/api/emergency/contacts', 'POST', {
    facilityId, name: 'Plant Emergency Coordinator', contactRole: 'Emergency coordinator', contactType: 'INTERNAL', phone: '555-0100', priority: 1
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest('/api/emergency/muster-points', 'POST', {
    facilityId, name: 'North Parking Lot', locationDescription: 'North end of employee parking lot by blue sign', instructions: 'Remain with department until released.', capacity: 250
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201); const musterPointId = result.body.musterPoint.id;

  // Recurring schedule can generate controlled drill work.
  result = await responseJson(await worker.fetch(jsonRequest('/api/emergency/drill-schedules', 'POST', {
    facilityId, title: 'Quarterly evacuation drill', drillType: 'EVACUATION', scenario: 'Plant-wide evacuation exercise', recurrenceType: 'QUARTERLY', nextDueDate: '2099-03-15', leadUserId: supervisor.userId
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201);
  result = await responseJson(await worker.fetch(jsonRequest('/api/emergency/generate', 'POST', { throughDate: '2099-03-31' }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.created, 1);

  // Create an ad-hoc drill with a participant roster for the execution workflow.
  result = await responseJson(await worker.fetch(jsonRequest('/api/emergency/drills', 'POST', {
    facilityId, title: 'Shift evacuation drill', drillType: 'FIRE', scenario: 'Simulated smoke near receiving', scheduledDate: '2099-04-01', leadUserId: supervisor.userId, participantUserIds: [employee.userId]
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201); const drillId = result.body.drill.id; const drillTaskId = result.body.drill.taskId;
  assert.equal(result.body.drill.participantCount, 1);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/emergency/drills/${drillId}`, 'PATCH', { status: 'IN_PROGRESS' }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.drill.status, 'IN_PROGRESS');

  // Generic task workflow cannot bypass drill accountability/lifecycle.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${drillTaskId}`, 'PATCH', { status: 'COMPLETED' }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 409); assert.equal(result.body.code, 'EMERGENCY_DRILL_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/emergency/drills/${drillId}`, 'GET', null, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 200); const participantId = result.body.participants[0].id;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/emergency/participants/${participantId}`, 'PATCH', {
    status: 'ACCOUNTED', musterPointId, notes: 'Accounted for at north muster point.'
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.status, 'ACCOUNTED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/emergency/drills/${drillId}/observations`, 'POST', {
    observationType: 'FINDING', severity: 'HIGH', description: 'One exit aisle was partially obstructed during the drill.'
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201); assert.ok(result.body.observation.correctiveActionId);
  const correctiveId = result.body.observation.correctiveActionId;
  const corrective = await env.DB.prepare('SELECT source_type FROM tasks t JOIN corrective_actions ca ON ca.task_id=t.id WHERE ca.id=?').bind(correctiveId).first();
  assert.equal(corrective.source_type, 'DRILL_FINDING');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/emergency/drills/${drillId}`, 'PATCH', {
    status: 'COMPLETED', completionNotes: 'All assigned participants accounted for; exit obstruction recorded as a corrective finding.'
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.drill.status, 'COMPLETED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/emergency/drills/${drillId}`, 'PATCH', { status: 'VERIFIED' }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/emergency/drills/${drillId}`, 'PATCH', {
    status: 'VERIFIED', verificationNotes: 'Drill record reviewed and accountability confirmed.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.drill.status, 'VERIFIED');
  const task = await env.DB.prepare('SELECT status FROM tasks WHERE id=?').bind(drillTaskId).first(); assert.equal(task.status, 'VERIFIED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/emergency', 'GET', null, employee.cookie, orgId), env));
  assert.equal(result.response.status, 200); assert.ok(result.body.plans.some((p) => p.status === 'ACTIVE')); assert.ok(result.body.musterPoints.some((m) => m.id === musterPointId));

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.counts.emergency.activePlans, 1); assert.ok(Array.isArray(result.body.recentEmergencyDrills));

  // Tenant isolation.
  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Emergency Owner', organizationName: 'Other Emergency Tenant', email: 'other13@example.com', password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response); const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/emergency/drills/${drillId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});


test('phase 14 contractor and visitor safety supports approval gates, documents, orientation, temporary access, visitor check-in, safety history, controlled tasks, and tenant isolation', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Contractor Owner', organizationName: 'Contractor Ready Manufacturing', email: 'owner14@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response); const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Main Contractor Plant', code: 'CTR', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201); const facilityId = result.body.facility.id;

  async function inviteUser(email, role, name, password) {
    let r = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { ...nameParts(name),
      email, role, facilityScope: 'LIMITED', facilityIds: [facilityId]
    }, ownerCookie, orgId), env));
    const token = new URL(r.body.inviteUrl).searchParams.get('invite');
    r = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', { token, name, password }), env));
    assert.equal(r.response.status, 200);
    const cookie = cookieFrom(r.response);
    const me = await responseJson(await worker.fetch(jsonRequest('/api/auth/me', 'GET', null, cookie), env));
    return { cookie, userId: me.body.user.id };
  }
  const supervisor = await inviteUser('supervisor14@example.com', 'SUPERVISOR', 'Contractor Supervisor', 'SupervisorPassword123');

  result = await responseJson(await worker.fetch(jsonRequest('/api/contractors/companies', 'POST', {
    name: 'Safe Industrial Services', contactName: 'Vendor Safety Lead', scopeOfWork: 'Industrial maintenance', facilityIds: [facilityId]
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201); const companyId = result.body.company.id;
  assert.equal(result.body.company.status, 'PENDING');

  // Supervisor cannot approve a contractor company.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/companies/${companyId}`, 'PATCH', { status: 'APPROVED' }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 403);

  // Owner cannot approve without current insurance.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/companies/${companyId}`, 'PATCH', { status: 'APPROVED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 409); assert.equal(result.body.code, 'CONTRACTOR_INSURANCE_REQUIRED');

  const insurance = new FormData();
  insurance.set('documentType', 'INSURANCE'); insurance.set('title', 'General Liability COI');
  insurance.set('issueDate', '2099-01-01'); insurance.set('expirationDate', '2099-12-31');
  insurance.set('file', new File(['insurance-data'], 'coi.pdf', { type: 'application/pdf' }));
  result = await responseJson(await worker.fetch(formRequest(`/api/contractors/companies/${companyId}/documents`, insurance, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201); assert.equal(result.body.document.documentType, 'INSURANCE');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/companies/${companyId}`, 'PATCH', { status: 'APPROVED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/companies/${companyId}/workers`, 'POST', {
    name: 'Taylor Contractor', jobTitle: 'Millwright', email: 'taylor@vendor.test'
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201); const workerId = result.body.worker.id;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/workers/${workerId}/orientations`, 'POST', {
    facilityId, orientationName: 'Site Contractor Safety Orientation', orientationVersion: '2026.10', safetyRulesVersion: 'Rules-7', safetyRulesAcknowledged: true,
    completedDate: '2099-02-01', expirationDate: '2099-12-31'
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201); assert.equal(result.body.orientation.safetyRulesAcknowledged, true);

  result = await responseJson(await worker.fetch(jsonRequest('/api/contractors/access-passes', 'POST', {
    workerId, facilityId, purpose: 'Replace production-line pump', workArea: 'Line 3', startDate: '2099-03-01', endDate: '2099-03-07', hostUserId: supervisor.userId
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201); const accessId = result.body.accessPass.id; const accessTaskId = result.body.accessPass.taskId;
  assert.deepEqual(result.body.blockers, []);

  // Controlled task cannot bypass contractor approval workflow.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${accessTaskId}`, 'PATCH', { status: 'COMPLETED' }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 409); assert.equal(result.body.code, 'CONTRACTOR_ACCESS_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/access-passes/${accessId}`, 'PATCH', { status: 'APPROVED', badgeNumber: 'C-1042', approvalNotes: 'Insurance and orientation verified.' }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 403);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/access-passes/${accessId}`, 'PATCH', { status: 'APPROVED', badgeNumber: 'C-1042', approvalNotes: 'Insurance and orientation verified.' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.accessPass.status, 'APPROVED');
  const controlledTask = await env.DB.prepare('SELECT status FROM tasks WHERE id=?').bind(accessTaskId).first(); assert.equal(controlledTask.status, 'VERIFIED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/contractors/safety-events', 'POST', {
    companyId, workerId, facilityId, eventType: 'POSITIVE', eventDate: '2099-03-02', summary: 'Contractor stopped work and reported an unexpected energy-isolation condition.'
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201);

  // Visitor check-in requires a recorded safety briefing acknowledgment.
  result = await responseJson(await worker.fetch(jsonRequest('/api/contractors/visitors', 'POST', {
    facilityId, visitorName: 'Jordan Visitor', visitorCompany: 'Customer Co', purpose: 'Plant tour', hostUserId: supervisor.userId, plannedArrival: '2099-03-03T14:00:00Z'
  }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 201); const visitorId = result.body.visitor.id;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/visitors/${visitorId}`, 'PATCH', { status: 'CHECKED_IN' }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 409); assert.equal(result.body.code, 'VISITOR_BRIEFING_REQUIRED');
  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/visitors/${visitorId}`, 'PATCH', { status: 'CHECKED_IN', safetyBriefingAcknowledged: true, safetyBriefingVersion: 'Visitor-2026.10', badgeNumber: 'V-77' }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.visitor.status, 'CHECKED_IN');
  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/visitors/${visitorId}`, 'PATCH', { status: 'CHECKED_OUT' }, supervisor.cookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.visitor.status, 'CHECKED_OUT');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/companies/${companyId}`, 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.workers.length, 1); assert.equal(result.body.safetyEvents.length, 1); assert.equal(result.body.accessPasses.length, 1);

  result = await responseJson(await worker.fetch(jsonRequest('/api/contractors', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.counts.companies, 1); assert.equal(result.body.counts.activeWorkers, 1);
  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.counts.contractors.companies, 1); assert.ok(Array.isArray(result.body.recentContractorAccess));

  // Tenant isolation.
  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Contractor Owner', organizationName: 'Other Contractor Tenant', email: 'other14@example.com', password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response); const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/companies/${companyId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/contractors/access-passes/${accessId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});


test('phase 15 environmental and DOT compliance supports program applicability, recurring obligations, evidence, controlled tasks, operational records, and tenant isolation', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Environmental Owner', organizationName: 'Environmental Ready Manufacturing', email: 'owner15@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response); const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Environmental Plant', code: 'ENV', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201); const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Environmental', lastName: 'Supervisor',
    email: 'supervisor15@example.com', role: 'SUPERVISOR', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  const token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Environmental Supervisor', password: 'SupervisorPassword123'
  }), env));
  assert.equal(result.response.status, 200); const supervisorCookie = cookieFrom(result.response);
  const me = await responseJson(await worker.fetch(jsonRequest('/api/auth/me', 'GET', null, supervisorCookie), env));
  const supervisorUserId = me.body.user.id;

  // Supervisors can perform assigned environmental work but cannot create regulatory programs.
  result = await responseJson(await worker.fetch(jsonRequest('/api/environmental/programs', 'POST', {
    facilityId, programType: 'RCRA', title: 'Unauthorized program'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest('/api/environmental/starter-programs', 'POST', { facilityId }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201); assert.equal(result.body.created, 9);

  result = await responseJson(await worker.fetch(jsonRequest('/api/environmental', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  const rcraProgram = result.body.programs.find((p) => p.programType === 'RCRA');
  const dotProgram = result.body.programs.find((p) => p.programType === 'DOT');
  assert.ok(rcraProgram); assert.ok(dotProgram);
  assert.equal(rcraProgram.applicabilityStatus, 'PENDING_REVIEW');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/environmental/programs/${rcraProgram.id}`, 'PATCH', {
    applicabilityStatus: 'APPLICABLE', ownerUserId: supervisorUserId, reviewDueDate: '2099-12-31', permitNumber: 'EPA-ID-DEMO', notes: 'Applicability reviewed by EHS for test workflow.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.program.applicabilityStatus, 'APPLICABLE');
  result = await responseJson(await worker.fetch(jsonRequest(`/api/environmental/programs/${dotProgram.id}`, 'PATCH', {
    applicabilityStatus: 'APPLICABLE', ownerUserId: supervisorUserId
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);

  result = await responseJson(await worker.fetch(jsonRequest('/api/environmental/obligations', 'POST', {
    programId: rcraProgram.id,
    title: 'Hazardous waste accumulation area inspection',
    obligationType: 'INSPECTION',
    citation: 'Site-specific hazardous waste inspection obligation',
    recurrenceType: 'QUARTERLY',
    firstDueDate: '2099-01-15',
    evidenceRequired: true,
    assignedToUserId: supervisorUserId,
    priority: 'HIGH',
    instructions: 'Inspect the designated area, document findings, and retain evidence.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201); const obligationId = result.body.obligation.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/environmental/generate', 'POST', { throughDate: '2099-07-15' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.created, 3);

  result = await responseJson(await worker.fetch(jsonRequest('/api/environmental', 'GET', null, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  const instance = result.body.instances.find((i) => i.obligationId === obligationId && i.dueDate === '2099-01-15');
  assert.ok(instance); assert.equal(instance.evidenceRequired, true);

  // Generic task updates cannot bypass the environmental evidence/verification workflow.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/tasks/${instance.taskId}`, 'PATCH', { status: 'COMPLETED' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 409); assert.equal(result.body.code, 'ENVIRONMENTAL_CONTROLLED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/environmental/instances/${instance.id}`, 'PATCH', {
    status: 'COMPLETED', completionNotes: 'Inspection completed with no uncontrolled release observed.'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 409); assert.equal(result.body.code, 'ENVIRONMENTAL_EVIDENCE_REQUIRED');

  const evidenceForm = new FormData();
  evidenceForm.set('file', new File(['inspection-evidence'], 'inspection.pdf', { type: 'application/pdf' }));
  result = await responseJson(await worker.fetch(formRequest(`/api/environmental/instances/${instance.id}/evidence`, evidenceForm, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201); assert.equal(result.body.evidence.fileName, 'inspection.pdf');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/environmental/instances/${instance.id}`, 'PATCH', {
    status: 'COMPLETED', completionNotes: 'Inspection completed with no uncontrolled release observed.'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.instance.status, 'COMPLETED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/environmental/instances/${instance.id}`, 'PATCH', { status: 'VERIFIED' }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 403);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/environmental/instances/${instance.id}`, 'PATCH', { status: 'VERIFIED' }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.instance.status, 'VERIFIED');
  const controlledTask = await env.DB.prepare('SELECT status FROM tasks WHERE id=?').bind(instance.taskId).first();
  assert.equal(controlledTask.status, 'VERIFIED');

  // DOT / shipment and other environmental operational records retain their supporting evidence.
  result = await responseJson(await worker.fetch(jsonRequest('/api/environmental/records', 'POST', {
    programId: dotProgram.id,
    recordType: 'DOT_SHIPMENT',
    recordDate: '2099-02-01',
    quantity: 2,
    quantityUnit: 'drums',
    referenceNumber: 'BOL-2099-001',
    counterparty: 'Example Carrier',
    resultStatus: 'Shipped',
    notes: 'Hazardous-material shipment record for controlled test data.'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201); const recordId = result.body.record.id;
  assert.equal(result.body.record.recordType, 'DOT_SHIPMENT');

  const recordFile = new FormData();
  recordFile.set('file', new File(['shipping-paper'], 'shipping-paper.pdf', { type: 'application/pdf' }));
  result = await responseJson(await worker.fetch(formRequest(`/api/environmental/records/${recordId}/attachments`, recordFile, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201); const recordAttachmentId = result.body.attachment.id;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/environmental/records/${recordId}`, 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.attachments.length, 1);
  const attachmentResponse = await worker.fetch(jsonRequest(`/api/environmental-record-attachments/${recordAttachmentId}`, 'GET', null, ownerCookie, orgId), env);
  assert.equal(attachmentResponse.status, 200); assert.equal(attachmentResponse.headers.get('content-type'), 'application/pdf');

  result = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200); assert.equal(result.body.counts.environmental.applicablePrograms, 2); assert.ok(Array.isArray(result.body.recentEnvironmentalRecords));

  // Tenant isolation.
  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Environmental Owner', organizationName: 'Other Environmental Tenant', email: 'other15@example.com', password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response); const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest(`/api/environmental/instances/${instance.id}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/environmental/records/${recordId}`, 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 404);
});


test('phase 16 analytics aggregates visible safety data, detects recurring hazards, calculates OSHA rates, exports CSV, and enforces facility scope', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Analytics Owner', organizationName: 'Analytics Manufacturing', email: 'owner16@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response); const orgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/me', 'GET', null, ownerCookie), env));
  const ownerUserId = result.body.user.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', { name: 'Analytics Plant A', code: 'ANA' }, ownerCookie, orgId), env));
  const facilityA = result.body.facility.id;
  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', { name: 'Analytics Plant B', code: 'ANB' }, ownerCookie, orgId), env));
  const facilityB = result.body.facility.id;

  // A supervisor limited to Plant A receives analytics for Plant A only.
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Analytics', lastName: 'Supervisor',
    email: 'supervisor16@example.com', role: 'SUPERVISOR', facilityScope: 'LIMITED', facilityIds: [facilityA]
  }, ownerCookie, orgId), env));
  const token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Analytics Supervisor', password: 'SupervisorPassword123'
  }), env));
  const supervisorCookie = cookieFrom(result.response);

  // Two repeated hazards in Plant A and one unrelated report in Plant B.
  for (const [id,pub,facility,desc,fingerprint,date] of [
    ['r16a','RPT-2026-A1',facilityA,'Unguarded pinch point on Line 1','hazard-repeat-16','2026-09-05 10:00:00'],
    ['r16b','RPT-2026-A2',facilityA,'Unguarded pinch point on Line 1','hazard-repeat-16','2026-09-12 10:00:00'],
    ['r16c','RPT-2026-B1',facilityB,'Blocked exit aisle','hazard-other-16','2026-09-15 10:00:00']
  ]) {
    await env.DB.prepare(`INSERT INTO safety_reports (id,public_id,organization_id,facility_id,reporter_user_id,reporter_is_anonymous,report_type,description,status,risk_level,hazard_fingerprint,submitted_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(id,pub,orgId,facility,ownerUserId,id==='r16b'?1:0,'UNSAFE_CONDITION',desc,'UNDER_REVIEW',id==='r16a'?'HIGH':'MEDIUM',fingerprint,date,date).run();
  }

  // One closed corrective action in Plant A.
  await env.DB.prepare(`INSERT INTO tasks (id,organization_id,facility_id,title,category,source_type,source_id,priority,status,created_by_user_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind('t16ca',orgId,facilityA,'Correct pinch point','CORRECTIVE_ACTION','CORRECTIVE_ACTION','ca16','HIGH','VERIFIED',ownerUserId,'2026-09-05 11:00:00','2026-09-08 11:00:00').run();
  await env.DB.prepare(`INSERT INTO corrective_actions (id,public_id,organization_id,facility_id,task_id,title,hazard_description,status,priority,created_by_user_id,target_date,closed_at,closed_by_user_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind('ca16','CA-2026-16',orgId,facilityA,'t16ca','Install machine guard','Pinch point','CLOSED','HIGH',ownerUserId,'2026-09-10','2026-09-08 11:00:00',ownerUserId,'2026-09-05 11:00:00','2026-09-08 11:00:00').run();

  // One OSHA-recordable DART case plus annual hours for rate calculations.
  await env.DB.prepare(`INSERT INTO tasks (id,organization_id,facility_id,title,category,source_type,source_id,priority,status,created_by_user_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind('t16inc',orgId,facilityA,'Investigate incident','INCIDENT_FOLLOWUP','INCIDENT','inc16','HIGH','VERIFIED',ownerUserId,'2026-09-20 10:00:00','2026-09-22 10:00:00').run();
  await env.DB.prepare(`INSERT INTO incidents (id,public_id,organization_id,facility_id,task_id,incident_type,status,title,description,occurred_at,employer_learned_at,recordability_status,case_classification,days_away,created_by_user_id,closed_at,closed_by_user_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind('inc16','INC-2026-16',orgId,facilityA,'t16inc','INJURY','CLOSED','Recordable hand injury','Test recordable incident','2026-09-20 09:00:00','2026-09-20 09:15:00','RECORDABLE','DAYS_AWAY',2,ownerUserId,'2026-09-22 10:00:00',ownerUserId,'2026-09-20 10:00:00','2026-09-22 10:00:00').run();
  await env.DB.prepare(`INSERT INTO osha_annual_establishment_data (id,organization_id,facility_id,calendar_year,annual_average_employees,total_hours_worked) VALUES (?,?,?,?,?,?)`)
    .bind('osha16',orgId,facilityA,2026,100,200000).run();

  result = await responseJson(await worker.fetch(jsonRequest('/api/analytics?days=365', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.analytics.summary.reports.total, 3);
  assert.equal(result.body.analytics.summary.incidents.recordable, 1);
  assert.equal(result.body.analytics.summary.incidents.trir, 1);
  assert.equal(result.body.analytics.summary.incidents.dartRate, 1);
  assert.equal(result.body.analytics.recurringHazards.length, 1);
  assert.equal(result.body.analytics.recurringHazards[0].occurrences, 2);
  assert.equal(result.body.analytics.summary.corrective.closed, 1);
  assert.equal(result.body.analytics.facilities.length, 2);

  result = await responseJson(await worker.fetch(jsonRequest('/api/analytics?days=365', 'GET', null, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.analytics.summary.reports.total, 2);
  assert.equal(result.body.analytics.facilities.length, 1);
  assert.equal(result.body.analytics.facilities[0].facilityId, facilityA);

  // A limited user cannot request analytics for a facility outside their scope.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/analytics?days=365&facilityId=${facilityB}`, 'GET', null, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 403);

  const exportResponse = await worker.fetch(jsonRequest('/api/analytics/export.csv?days=365', 'GET', null, ownerCookie, orgId), env);
  assert.equal(exportResponse.status, 200);
  assert.match(exportResponse.headers.get('content-type') || '', /text\/csv/);
  const csv = await exportResponse.text();
  assert.match(csv, /Divine SafetyOps Executive Analytics/);
  assert.match(csv, /Recordable cases,1/);
  const exportRows = await env.DB.prepare('SELECT COUNT(*) count FROM analytics_export_events WHERE organization_id=?').bind(orgId).first();
  assert.equal(Number(exportRows.count), 1);
  const auditRows = await env.DB.prepare("SELECT COUNT(*) count FROM audit_events WHERE organization_id=? AND action='analytics.exported'").bind(orgId).first();
  assert.equal(Number(auditRows.count), 1);
});

test('phase 17 Safety Assistant grounds answers in visible records, cites controlled references, persists private conversations, and enforces facility and health-data boundaries', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Assistant Owner', organizationName: 'Assistant Manufacturing', email: 'owner17@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response); const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', { name: 'Assistant Plant A', code: 'ASA' }, ownerCookie, orgId), env));
  const facilityA = result.body.facility.id;
  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', { name: 'Assistant Plant B', code: 'ASB' }, ownerCookie, orgId), env));
  const facilityB = result.body.facility.id;

  // Load the controlled starter reference library used by grounded regulatory answers.
  result = await responseJson(await worker.fetch(jsonRequest('/api/compliance/starter-library', 'POST', {}, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);

  // A limited supervisor may use the assistant but must not receive Plant B records.
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Assistant', lastName: 'Supervisor',
    email: 'supervisor17@example.com', role: 'SUPERVISOR', facilityScope: 'LIMITED', facilityIds: [facilityA]
  }, ownerCookie, orgId), env));
  const supervisorToken = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token: supervisorToken, name: 'Assistant Supervisor', password: 'SupervisorPassword123'
  }), env));
  const supervisorCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/me', 'GET', null, ownerCookie), env));
  const ownerUserId = result.body.user.id;

  await env.DB.prepare(`INSERT INTO safety_reports (id,public_id,organization_id,facility_id,reporter_user_id,reporter_is_anonymous,report_type,description,status,risk_level,submitted_at,updated_at) VALUES (?,?,?,?,?,0,'UNSAFE_CONDITION',?,'UNDER_REVIEW','HIGH',datetime('now'),datetime('now'))`)
    .bind('r17a','RPT-2026-A17',orgId,facilityA,ownerUserId,'Plant A machine guard is missing.').run();
  await env.DB.prepare(`INSERT INTO safety_reports (id,public_id,organization_id,facility_id,reporter_user_id,reporter_is_anonymous,report_type,description,status,risk_level,submitted_at,updated_at) VALUES (?,?,?,?,?,0,'UNSAFE_CONDITION',?,'UNDER_REVIEW','CRITICAL',datetime('now'),datetime('now'))`)
    .bind('r17b','RPT-2026-B17',orgId,facilityB,ownerUserId,'Plant B electrical panel is exposed.').run();

  result = await responseJson(await worker.fetch(jsonRequest('/api/assistant/ask', 'POST', {
    question: 'Show me open high risk safety hazards.'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.message.intent, 'HAZARDS');
  assert.match(result.body.message.content, /RPT-2026-A17/);
  assert.doesNotMatch(result.body.message.content, /RPT-2026-B17/);
  assert.equal(result.body.message.citations.length, 1);
  assert.equal(result.body.message.citations[0].sourceType, 'SAFETY_REPORT');
  assert.equal(result.body.message.citations[0].sourceId, 'r17a');
  const supervisorConversationId = result.body.conversationId;

  // The conversation is persisted with its citations and is private to the user who created it.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/assistant/conversations/${supervisorConversationId}`, 'GET', null, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.messages.length, 2);
  assert.equal(result.body.messages[1].citations.length, 1);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/assistant/conversations/${supervisorConversationId}`, 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 404);

  // Directly selecting a facility outside the limited supervisor's scope is rejected server-side.
  result = await responseJson(await worker.fetch(jsonRequest('/api/assistant/ask', 'POST', {
    question: 'Show open hazards.', facilityId: facilityB
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 403);

  // Regulatory questions are answered from the organization's controlled reference library and retain source URLs.
  result = await responseJson(await worker.fetch(jsonRequest('/api/assistant/ask', 'POST', {
    question: 'What does OSHA 1910.147 cover in our controlled requirements?'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.message.intent, 'REGULATORY_REFERENCE');
  assert.ok(result.body.message.citations.some((c) => c.sourceType === 'REGULATORY_REQUIREMENT' && /1910\.147/.test(c.label)));
  assert.ok(result.body.message.citations.some((c) => String(c.externalUrl || '').startsWith('https://www.osha.gov/')));
  assert.match(result.body.message.boundary, /official source/i);

  // Medical-record requests are intentionally excluded from assistant retrieval.
  result = await responseJson(await worker.fetch(jsonRequest('/api/assistant/ask', 'POST', {
    question: 'Show me employee medical records and medical evaluations.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.message.intent, 'RESTRICTED_HEALTH');
  assert.equal(result.body.message.citations.length, 0);
  assert.match(result.body.message.content, /does not search or summarize employee medical/i);

  const auditRows = await env.DB.prepare("SELECT COUNT(*) count FROM audit_events WHERE organization_id=? AND action='assistant.question_asked'").bind(orgId).first();
  assert.ok(Number(auditRows.count) >= 3);
  const storedCitations = await env.DB.prepare('SELECT COUNT(*) count FROM assistant_citations WHERE organization_id=?').bind(orgId).first();
  assert.ok(Number(storedCitations.count) >= 2);
});


test('phase 18 enterprise integrations configure SSO, queue CMMS work, export OSHA ITA preparation data, and enforce permissions', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Integration Owner', organizationName: 'Integration Manufacturing', email: 'owner18@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response); const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', { name: 'Integration Plant', code: 'INT' }, ownerCookie, orgId), env));
  const facilityId = result.body.facility.id;

  // Admin can manage integrations while a safety manager receives read-only visibility.
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Integration', lastName: 'Admin',
    email: 'admin18@example.com', role: 'ADMIN', facilityScope: 'ALL'
  }, ownerCookie, orgId), env));
  let token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Integration Admin', password: 'AdminPassword123'
  }), env));
  const adminCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Safety', lastName: 'Viewer',
    email: 'safety18@example.com', role: 'SAFETY_MANAGER', facilityScope: 'ALL'
  }, ownerCookie, orgId), env));
  token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Safety Viewer', password: 'SafetyPassword123'
  }), env));
  const safetyCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections', 'POST', {
    type: 'MICROSOFT_ENTRA', name: 'Corporate Entra', provider: 'Microsoft', secretBindingName: 'ENTRA_CLIENT_SECRET', config: { tenant: 'example.onmicrosoft.com' }
  }, adminCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.connection.config.tenant, 'example.onmicrosoft.com');
  assert.equal(result.body.connection.secretBindingName, 'ENTRA_CLIENT_SECRET');

  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections', 'POST', {
    type: 'CMMS', name: 'Plant CMMS', provider: 'Generic CMMS', secretBindingName: 'CMMS_API_TOKEN'
  }, adminCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const cmmsConnectionId = result.body.connection.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/sso', 'PUT', {
    provider: 'MICROSOFT_ENTRA', issuerUrl: 'https://login.microsoftonline.com/example/v2.0', clientId: 'client-18', emailDomain: 'example.com', enabled: true
  }, adminCookie, orgId), env));
  assert.equal(result.response.status, 200);

  // Safety manager can view the integration workspace but cannot create connections or apply sync.
  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations', 'GET', null, safetyCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.connections.length, 2);
  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections', 'POST', { type: 'WEBHOOK', name: 'Unauthorized' }, safetyCookie, orgId), env));
  assert.equal(result.response.status, 403);

  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/cmms/work-orders', 'POST', {
    connectionId: cmmsConnectionId, sourceType: 'ASSET', sourceId: 'asset-phase18', title: 'Repair machine guard', description: 'Generated from safety workflow.'
  }, adminCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const workOrderId = result.body.workOrder.id;
  const queued = await env.DB.prepare("SELECT COUNT(*) count FROM integration_outbox WHERE organization_id=? AND event_type='cmms.work_order.create' AND status='PENDING'").bind(orgId).first();
  assert.equal(Number(queued.count), 1);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/integrations/cmms/work-orders/${workOrderId}`, 'PATCH', { externalWorkOrderId: 'WO-18001', externalStatus: 'OPEN' }, adminCookie, orgId), env));
  assert.equal(result.response.status, 200);

  // Seed one recordable case and prove ITA preparation export is scoped to the selected facility/year.
  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/me', 'GET', null, ownerCookie), env));
  const ownerUserId = result.body.user.id;
  await env.DB.prepare(`INSERT INTO tasks (id,organization_id,facility_id,title,category,source_type,source_id,priority,status,created_by_user_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))`)
    .bind('t18inc',orgId,facilityId,'Integration incident','INCIDENT_FOLLOWUP','INCIDENT','inc18','HIGH','VERIFIED',ownerUserId).run();
  await env.DB.prepare(`INSERT INTO incidents (id,public_id,organization_id,facility_id,task_id,incident_type,status,title,description,occurred_at,employer_learned_at,recordability_status,case_classification,days_away,days_restricted,health_outcome_type,privacy_case,location_text,injury_illness_description,created_by_user_id,created_at,updated_at) VALUES (?,?,?,?,?,'INJURY','CLOSED','Recordable case','Controlled test incident','2026-08-01 10:00:00','2026-08-01 10:05:00','RECORDABLE','DAYS_AWAY',1,0,'INJURY',0,'Line 2','Hand injury',?,datetime('now'),datetime('now'))`)
    .bind('inc18','INC-2026-18',orgId,facilityId,'t18inc',ownerUserId).run();

  const exportResponse = await worker.fetch(jsonRequest(`/api/integrations/osha-ita/export.csv?facilityId=${facilityId}&year=2026`, 'GET', null, ownerCookie, orgId), env);
  assert.equal(exportResponse.status, 200);
  assert.match(exportResponse.headers.get('content-type') || '', /text\/csv/);
  const csv = await exportResponse.text();
  assert.match(csv, /INC-2026-18/);
  assert.match(csv, /Integration Plant/);
  const exportCount = await env.DB.prepare('SELECT COUNT(*) count FROM osha_ita_export_events WHERE organization_id=?').bind(orgId).first();
  assert.equal(Number(exportCount.count), 1);

  const auditRows = await env.DB.prepare("SELECT COUNT(*) count FROM audit_events WHERE organization_id=? AND action LIKE 'integration.%'").bind(orgId).first();
  assert.ok(Number(auditRows.count) >= 6);

  // A different tenant cannot see these integration records.
  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Integration Owner', organizationName: 'Other Integration Tenant', email: 'other18@example.com', password: 'OtherSecurePassword123'
  }), env));
  const otherCookie = cookieFrom(result.response); const otherOrgId = result.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations', 'GET', null, otherCookie, otherOrgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.connections.length, 0);
});

test('phase 19 security hardening supports MFA, step-up, session controls, retention/legal holds, backup verification, secret boundaries, and tenant isolation', async () => {
  const env = await makeEnv();

  const decodeBase32 = (value) => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const clean = String(value).toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = '';
    for (const ch of clean) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
    const out = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
    return new Uint8Array(out);
  };
  const totp = async (secret, step = Math.floor(Date.now() / 30000)) => {
    const key = await crypto.subtle.importKey('raw', decodeBase32(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const counter = new Uint8Array(8);
    let n = BigInt(step);
    for (let i = 7; i >= 0; i -= 1) { counter[i] = Number(n & 255n); n >>= 8n; }
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter));
    const offset = sig[sig.length - 1] & 15;
    const binary = ((sig[offset] & 127) << 24) | (sig[offset + 1] << 16) | (sig[offset + 2] << 8) | sig[offset + 3];
    return String(binary % 1000000).padStart(6, '0');
  };

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Security Owner', organizationName: 'Secure Manufacturing', email: 'security19@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const originalCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/security/me', 'GET', null, originalCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.mfa.enabled, false);
  const originalSessionId = result.body.sessions.find((s) => s.current).id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/security/mfa/setup', 'POST', {
    currentPassword: 'SecurePassword123'
  }, originalCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.ok(result.body.secret.length >= 20);
  assert.match(result.body.otpauthUri, /^otpauth:\/\/totp\//);
  const secret = result.body.secret;

  result = await responseJson(await worker.fetch(jsonRequest('/api/security/mfa/enable', 'POST', {
    code: await totp(secret)
  }, originalCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.recoveryCodes.length, 10);
  const recoveryCodes = result.body.recoveryCodes;

  result = await responseJson(await worker.fetch(jsonRequest('/api/security/policy', 'PUT', {
    currentPassword: 'SecurePassword123', requireMfaForPrivileged: true, sessionIdleMinutes: 120, stepUpMinutes: 15, maxActiveSessions: 5
  }, originalCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.policy.requireMfaForPrivileged, true);

  // Secret material is rejected instead of ever being persisted in D1.
  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections', 'POST', {
    type: 'WEBHOOK', name: 'Bad Secret Config', secretBindingName: 'TEST_INTEGRATION_SECRET', config: { apiToken: 'do-not-store' }
  }, originalCookie, orgId), env));
  assert.equal(result.response.status, 400);
  assert.equal(result.body.code, 'SECRET_MATERIAL_NOT_ALLOWED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections', 'POST', {
    type: 'WEBHOOK', name: 'Secure Webhook', secretBindingName: 'TEST_INTEGRATION_SECRET', config: { endpointName: 'safety-events' }
  }, originalCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const connectionId = result.body.connection.id;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/integrations/connections/${connectionId}/secret-status`, 'GET', null, originalCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.available, true);
  assert.equal(result.body.secretExposed, false);
  assert.equal(JSON.stringify(result.body).includes('super-secret-test-value'), false);

  result = await responseJson(await worker.fetch(jsonRequest('/api/security/retention', 'PUT', {
    recordType: 'INCIDENTS', retentionDays: 1825, disposition: 'REVIEW_ONLY', notes: 'Five-year review policy for test.'
  }, originalCookie, orgId), env));
  assert.equal(result.response.status, 200);

  result = await responseJson(await worker.fetch(jsonRequest('/api/security/legal-holds', 'POST', {
    name: 'Incident preservation hold', scopeType: 'ORGANIZATION', reason: 'Preserve relevant records while the matter is reviewed.'
  }, originalCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const holdId = result.body.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/security/backup-manifest', 'POST', { notes: 'Pre-restore reference' }, originalCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.manifest.status, 'VERIFIED');
  const manifestId = result.body.manifest.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/security/restore-check', 'POST', { manifestId }, originalCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.restoreCheck.status, 'VERIFIED');

  // MFA-enabled accounts receive a second-factor challenge instead of a session cookie after password verification.
  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/login', 'POST', {
    email: 'security19@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.mfaRequired, true);
  assert.equal(cookieFrom(result.response), '');
  const challengeToken = result.body.challengeToken;

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/mfa', 'POST', {
    challengeToken, code: recoveryCodes[0]
  }), env));
  assert.equal(result.response.status, 200);
  const mfaCookie = cookieFrom(result.response);
  assert.ok(mfaCookie.startsWith('sp_session='));

  result = await responseJson(await worker.fetch(jsonRequest('/api/security/me', 'GET', null, mfaCookie, orgId), env));
  assert.equal(result.body.mfa.enabled, true);
  assert.equal(result.body.mfa.recoveryCodesRemaining, 9);
  assert.ok(result.body.sessions.length >= 2);

  // Expired step-up blocks privileged changes even though the user is signed in with MFA.
  const currentSessionId = result.body.sessions.find((s) => s.current).id;
  await env.DB.prepare(`UPDATE sessions SET step_up_until=0 WHERE id=?`).bind(currentSessionId).run();
  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections', 'POST', {
    type: 'EMAIL', name: 'Blocked Until Step Up'
  }, mfaCookie, orgId), env));
  assert.equal(result.response.status, 403);
  assert.equal(result.body.code, 'STEP_UP_REQUIRED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/step-up', 'POST', { code: recoveryCodes[1] }, mfaCookie, orgId), env));
  assert.equal(result.response.status, 200);
  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections', 'POST', {
    type: 'EMAIL', name: 'Allowed After Step Up'
  }, mfaCookie, orgId), env));
  assert.equal(result.response.status, 201);

  // A changed application state produces manifest drift, which can be used after an external D1/R2 restore drill.
  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', { name: 'Restore Drift Plant', city: 'Blue Springs', state: 'MO' }, mfaCookie, orgId), env));
  assert.equal(result.response.status, 201);
  result = await responseJson(await worker.fetch(jsonRequest('/api/security/restore-check', 'POST', { manifestId }, mfaCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.restoreCheck.status, 'DRIFT');

  result = await responseJson(await worker.fetch(jsonRequest('/api/security', 'GET', null, mfaCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.ok(result.body.retentionPolicies.some((p) => p.recordType === 'INCIDENTS'));
  assert.ok(result.body.legalHolds.some((h) => h.id === holdId && h.status === 'ACTIVE'));
  assert.ok(result.body.events.some((e) => e.eventType === 'auth.mfa_login_success'));
  const reviewable = result.body.events.find((e) => !e.reviewedAt);
  assert.ok(reviewable);
  result = await responseJson(await worker.fetch(jsonRequest(`/api/security/events/${reviewable.id}/review`, 'PATCH', {}, mfaCookie, orgId), env));
  assert.equal(result.response.status, 200);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/security/legal-holds/${holdId}/release`, 'PATCH', {}, mfaCookie, orgId), env));
  assert.equal(result.response.status, 200);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/security/sessions/${originalSessionId}/revoke`, 'POST', {}, mfaCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.currentRevoked, false);

  // Security records are tenant-isolated.
  let other = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Owner', organizationName: 'Other Secure Org', email: 'other19@example.com', password: 'OtherPassword123'
  }), env));
  const otherOrgId = other.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest('/api/security', 'GET', null, mfaCookie, otherOrgId), env));
  assert.equal(result.response.status, 403);
  assert.equal(result.body.code, 'ORG_ACCESS_DENIED');
});


test('phase 20 pilot readiness supports guided setup, OSHA program mapping, snapshots, export, permissions, and tenant isolation', async () => {
  const env = await makeEnv();

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Pilot Owner', organizationName: 'Pilot Manufacturing', email: 'pilot20@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot', 'POST', {
    name: '90-day manufacturer pilot', startDate: '2026-10-02', targetEndDate: '2026-12-31',
    goals: ['Increase hazard reporting', 'Close high-risk corrective actions faster'], notes: 'Phase 20 integration test.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const pilotId = result.body.pilot.id;
  assert.equal(result.body.pilot.status, 'DRAFT');

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/sample-setup', 'POST', {}, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const facilityId = result.body.facility.id;
  assert.equal(result.body.warning.includes('does not determine legal applicability'), true);
  assert.ok(result.body.created.complianceRequirements >= 0);

  const templateCount = await env.DB.prepare(`SELECT COUNT(*) n FROM inspection_templates WHERE organization_id=? AND facility_id=?`).bind(orgId, facilityId).first();
  const courseCount = await env.DB.prepare(`SELECT COUNT(*) n FROM training_courses WHERE organization_id=?`).bind(orgId).first();
  const plan = await env.DB.prepare(`SELECT id,status FROM emergency_plans WHERE organization_id=? AND facility_id=?`).bind(orgId, facilityId).first();
  assert.ok(Number(templateCount.n) >= 1);
  assert.ok(Number(courseCount.n) >= 1);
  assert.equal(plan.status, 'DRAFT');

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/osha-map/initialize', 'POST', { id: pilotId }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.created, 7);

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.mappings.length, 7);
  assert.equal(result.body.diagnostics.checks.find((x) => x.code === 'DATABASE').status, 'PASS');
  assert.equal(result.body.diagnostics.checks.find((x) => x.code === 'EVIDENCE_STORAGE').status, 'PASS');
  assert.equal(result.body.diagnostics.checks.find((x) => x.code === 'MFA_KEY').status, 'PASS');
  const mappingId = result.body.mappings[0].id;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/pilot/osha-map/${mappingId}`, 'PATCH', {
    status: 'IN_SCOPE', notes: 'Reviewed for pilot scope.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/activate', 'POST', { id: pilotId }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.snapshot.type, 'BASELINE');

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/snapshot', 'POST', {
    id: pilotId, type: 'CHECKPOINT', label: 'Week 2'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.body.snapshot.label, 'Week 2');

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.body.pilot.status, 'ACTIVE');
  assert.ok(result.body.snapshots.length >= 2);
  assert.equal(result.body.metrics.since, '2026-10-02');
  assert.ok(result.body.readiness.checks.some((c) => c.code === 'REPORTING' && c.pass));

  const csvResponse = await worker.fetch(jsonRequest('/api/pilot/report.csv', 'GET', null, ownerCookie, orgId), env);
  assert.equal(csvResponse.status, 200);
  assert.ok((csvResponse.headers.get('content-type') || '').includes('text/csv'));
  const csv = await csvResponse.text();
  assert.ok(csv.includes('osha_program_map'));
  assert.ok(csv.includes('90-day manufacturer pilot'));

  // A supervisor can view pilot readiness but cannot mutate pilot configuration.
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Pilot', lastName: 'Supervisor',
    email: 'pilot-supervisor@example.com', role: 'SUPERVISOR', facilityScope: 'ALL'
  }, ownerCookie, orgId), env));
  const token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Pilot Supervisor', password: 'SupervisorPass123'
  }), env));
  const supervisorCookie = cookieFrom(result.response);
  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot', 'GET', null, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 200);
  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot', 'POST', {
    id: pilotId, name: 'Unauthorized pilot edit'
  }, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 403);
  assert.equal(result.body.code, 'PERMISSION_DENIED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/complete', 'POST', { id: pilotId }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.snapshot.type, 'FINAL');
  const finalPilot = await env.DB.prepare(`SELECT status,completed_at FROM pilot_programs WHERE id=?`).bind(pilotId).first();
  assert.equal(finalPilot.status, 'COMPLETED');
  assert.ok(finalPilot.completed_at);

  // Pilot records remain tenant-isolated.
  let other = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Pilot Owner', organizationName: 'Other Pilot Org', email: 'otherpilot20@example.com', password: 'OtherPassword123'
  }), env));
  const otherOrgId = other.body.organizationId;
  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot', 'GET', null, ownerCookie, otherOrgId), env));
  assert.equal(result.response.status, 403);
  assert.equal(result.body.code, 'ORG_ACCESS_DENIED');
});

test('phase 21 pilot operations supports launch runbook, external feedback, triage, success review, permissions, and tenant isolation', async () => {
  const env = await makeEnv();

  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Pilot Ops Owner', organizationName: 'Pilot Ops Manufacturing', email: 'pilotops21@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Pilot Operations Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot', 'POST', {
    name: 'Live manufacturer pilot', startDate: '2026-10-02', targetEndDate: '2027-01-02', goals: ['Increase worker participation']
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const pilotId = result.body.pilot.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/operations/initialize', 'POST', {
    pilotId, primaryFacilityId: facilityId, environmentLabel: 'pilot-live', launchUrl: 'https://pilot.example.com', supportEmail: 'safety@example.com', goLiveDate: '2026-10-15', notes: 'Controlled live pilot initialization.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.launch.primaryFacilityId, facilityId);
  const launchId = result.body.launch.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/operations', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.pilot.id, pilotId);
  assert.equal(result.body.launch.id, launchId);
  assert.equal(result.body.checklist.length, 11);
  assert.equal(result.body.checklist.find((x) => x.code === 'MIGRATIONS').status, 'PASS');
  assert.equal(result.body.checklist.find((x) => x.code === 'R2_STORAGE').status, 'PASS');
  assert.equal(result.body.checklist.find((x) => x.code === 'MFA_KEY').status, 'PASS');
  assert.equal(result.body.checklist.find((x) => x.code === 'SUPPORT_CONTACT').status, 'PASS');
  assert.equal(result.body.checklist.find((x) => x.code === 'GO_LIVE_SMOKE').status, 'NOT_STARTED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/pilot/operations/launch/${launchId}`, 'PATCH', {
    status: 'LIVE'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'GO_LIVE_BLOCKED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/feedback-links', 'POST', {
    pilotId, label: 'Plant leadership feedback', expiresDate: '2027-01-31'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.ok(result.body.link.token);
  assert.ok(result.body.link.url.includes('/implementation-feedback/'));
  const feedbackToken = result.body.link.token;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/public/pilot-feedback/${encodeURIComponent(feedbackToken)}`, 'GET'), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.organizationName, 'Pilot Ops Manufacturing');
  assert.equal(result.body.pilotName, 'Live manufacturer pilot');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/public/pilot-feedback/${encodeURIComponent(feedbackToken)}`, 'POST', {
    category: 'USABILITY', rating: 4, submitterName: 'Pilot Plant Manager', submitterEmail: 'manager@example.com', submitterRole: 'Plant manager', subject: 'Inspection workflow is useful but needs a faster closeout', message: 'The inspection workflow is clear. We need fewer clicks when closing minor findings.', followUpOk: true
  }), env));
  assert.equal(result.response.status, 201);
  assert.ok(result.body.publicId.startsWith('PFB-'));
  const feedbackPublicId = result.body.publicId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/operations', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.feedback.length, 1);
  assert.equal(result.body.feedback[0].publicId, feedbackPublicId);
  const feedbackId = result.body.feedback[0].id;
  const ownerUserId = result.body.assignees.find((x) => x.name === 'Pilot Ops Owner').userId;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/pilot/feedback/${feedbackId}`, 'PATCH', {
    status: 'REVIEWING', priority: 'HIGH', assignedToUserId: ownerUserId, internalNotes: 'Validated during weekly pilot review.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/pilot/feedback/${feedbackId}/triage`, 'POST', {
    itemType: 'USABILITY', priority: 'HIGH', assignedToUserId: ownerUserId, dueDate: '2026-10-31', createTask: true, title: 'Streamline minor inspection closeout', detail: 'Reduce clicks for minor findings while preserving verification controls.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  assert.ok(result.body.triageId);
  assert.ok(result.body.taskId);
  const triageId = result.body.triageId;
  const taskId = result.body.taskId;

  const task = await env.DB.prepare(`SELECT source_type,source_id,status FROM tasks WHERE id=? AND organization_id=?`).bind(taskId, orgId).first();
  assert.equal(task.source_type, 'PILOT_TRIAGE');
  assert.equal(task.source_id, triageId);
  assert.equal(task.status, 'OPEN');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/pilot/triage/${triageId}`, 'PATCH', {
    status: 'DONE'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'RESOLUTION_REQUIRED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/pilot/triage/${triageId}`, 'PATCH', {
    status: 'DONE', resolution: 'Closeout flow adjusted and verified in the pilot tenant.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  const completedTask = await env.DB.prepare(`SELECT status FROM tasks WHERE id=?`).bind(taskId).first();
  assert.equal(completedTask.status, 'VERIFIED');

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/success-reviews', 'POST', {
    pilotId, outcome: 'CONTINUE', goalResults: [{ goal: 'Increase worker participation', status: 'PARTIAL', notes: 'Positive early reporting participation.' }], wins: 'Workers used the feedback and reporting workflows.', gaps: 'Minor closeout flow needed refinement.', risks: 'Continue monitoring adoption.', customerDecision: 'Continue the pilot.', nextSteps: 'Run two more weeks and capture another checkpoint.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/operations', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.feedback[0].status, 'PLANNED');
  assert.equal(result.body.triage[0].status, 'DONE');
  assert.equal(result.body.reviews[0].outcome, 'CONTINUE');

  // A supervisor does not receive organization-wide pilot-operations data by default.
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Pilot', middleName: 'Ops', lastName: 'Supervisor',
    email: 'pilotops-supervisor@example.com', role: 'SUPERVISOR', facilityScope: 'ALL'
  }, ownerCookie, orgId), env));
  const token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Pilot Ops Supervisor', password: 'SupervisorPass123'
  }), env));
  const supervisorCookie = cookieFrom(result.response);
  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/operations', 'GET', null, supervisorCookie, orgId), env));
  assert.equal(result.response.status, 403);
  assert.equal(result.body.code, 'PERMISSION_DENIED');

  // Pilot operational records remain tenant-isolated.
  const other = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Other Ops Owner', organizationName: 'Other Ops Org', email: 'otherops21@example.com', password: 'OtherPassword123'
  }), env));
  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot/operations', 'GET', null, ownerCookie, other.body.organizationId), env));
  assert.equal(result.response.status, 403);
  assert.equal(result.body.code, 'ORG_ACCESS_DENIED');
});

test('phase 22 scheduled notifications deliver reminders, retain history, dead-letter configuration failures, and execute cron automation', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Automation Owner', organizationName: 'Phase Twenty Two Manufacturing', email: 'owner22@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Automation Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', { firstName: 'Automation', lastName: 'Worker',
    email: 'worker22@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  const token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Automation Worker', password: 'EmployeePassword123'
  }), env));
  assert.equal(result.response.status, 200);

  result = await responseJson(await worker.fetch(jsonRequest('/api/task-assignees', 'GET', null, ownerCookie, orgId), env));
  const workerPerson = result.body.assignees.find((person) => person.name === 'Automation Worker');
  assert.ok(workerPerson?.userId);
  // Use yesterday so the DUE_TODAY reminder timestamp (09:00 UTC on the due date) is
  // deterministically in the past regardless of the hour this test is executed.
  const dueDate = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  result = await responseJson(await worker.fetch(jsonRequest('/api/tasks', 'POST', {
    title: 'Verify emergency exit aisle', category: 'INSPECTION', priority: 'HIGH', facilityId,
    assignedToUserId: workerPerson.userId, dueDate
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const taskId = result.body.task.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/notifications', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.providers.email.configured, true);
  assert.equal(result.body.settings.emailEnabled, true);

  result = await responseJson(await worker.fetch(jsonRequest('/api/notifications/settings', 'PATCH', {
    emailEnabled: true, smsEnabled: false, pushEnabled: false, dueSoonEnabled: true, dueTodayEnabled: true,
    overdueEscalationEnabled: true, escalationRoles: ['OWNER','EHS_ADMIN'], maxAttempts: 4, retryBaseMinutes: 5
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.settings.maxAttempts, 4);
  assert.deepEqual(result.body.settings.escalationRoles, ['OWNER','EHS_ADMIN']);

  result = await responseJson(await worker.fetch(jsonRequest('/api/notifications/run', 'POST', {}, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.result.status, 'SUCCEEDED');
  assert.ok(result.body.result.remindersProcessed >= 1);
  assert.ok(result.body.result.notificationsQueued >= 1);
  assert.ok(result.body.result.deliveriesSucceeded >= 1);

  const processed = await env.DB.prepare(`SELECT reminder_type,status FROM task_reminders WHERE task_id=? ORDER BY reminder_type`).bind(taskId).all();
  assert.ok(processed.results.some((row) => row.reminder_type === 'DUE_TODAY' && row.status === 'PROCESSED'));
  assert.ok(processed.results.some((row) => row.reminder_type === 'DUE_SOON' && row.status === 'CANCELLED'));

  result = await responseJson(await worker.fetch(jsonRequest('/api/notifications', 'GET', null, ownerCookie, orgId), env));
  assert.ok(result.body.history.some((n) => n.status === 'DELIVERED' && n.recipientAddress === 'worker22@example.com'));
  assert.ok(result.body.attempts.some((a) => a.status === 'DELIVERED' && a.provider === 'TEST'));
  assert.ok(result.body.runs.some((run) => run.triggerType === 'MANUAL' && run.status === 'SUCCEEDED'));

  // A provider configuration failure is terminal immediately and remains visible for manual retry.
  env.NOTIFICATION_EMAIL_PROVIDER = 'RESEND';
  delete env.RESEND_API_KEY;
  delete env.NOTIFICATION_FROM_EMAIL;
  result = await responseJson(await worker.fetch(jsonRequest('/api/tasks', 'POST', {
    title: 'Check spill response cabinet', category: 'GENERAL', priority: 'MEDIUM', facilityId,
    assignedToUserId: workerPerson.userId, dueDate
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);

  result = await responseJson(await worker.fetch(jsonRequest('/api/notifications/run', 'POST', {}, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.ok(result.body.result.deliveriesFailed >= 1);

  result = await responseJson(await worker.fetch(jsonRequest('/api/notifications', 'GET', null, ownerCookie, orgId), env));
  const dead = result.body.history.find((n) => n.status === 'DEAD_LETTER');
  assert.ok(dead);
  assert.match(dead.lastError, /not configured/i);

  result = await responseJson(await worker.fetch(jsonRequest(`/api/notifications/${dead.id}/retry`, 'POST', {}, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.retried, true);

  // The actual Worker scheduled handler uses the same organization automation path.
  env.NOTIFICATION_EMAIL_PROVIDER = 'TEST';
  env.NOTIFICATION_FROM_EMAIL = 'safety@test.invalid';
  let scheduledWork = null;
  await worker.scheduled({ scheduledTime: Date.now(), cron: '*/15 * * * *' }, env, { waitUntil(promise) { scheduledWork = promise; } });
  assert.ok(scheduledWork);
  await scheduledWork;
  const cronRuns = await env.DB.prepare(`SELECT status FROM automation_runs WHERE organization_id=? AND trigger_type='CRON' ORDER BY started_at DESC`).bind(orgId).all();
  assert.ok(cronRuns.results.length >= 1);
  assert.ok(['SUCCEEDED','PARTIAL'].includes(cronRuns.results[0].status));
});


test('phase 23 offline field mutations are idempotent, revision-conflict protected, and expose sync readiness', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Offline Owner', organizationName: 'Phase Twenty Three Manufacturing', email: 'owner23@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', {
    name: 'Offline Field Plant', city: 'Blue Springs', state: 'MO'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const facilityId = result.body.facility.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/corrective-actions', 'POST', {
    title: 'Repair damaged machine guard', hazardDescription: 'Machine guard is damaged and needs controlled corrective work.',
    facilityId, priority: 'HIGH', targetDate: '2099-12-31'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const actionId = result.body.correctiveAction.id;
  const initialRevision = result.body.correctiveAction.syncRevision;
  assert.equal(initialRevision, 1);

  result = await responseJson(await worker.fetch(jsonRequest('/api/offline/status', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.enabled, true);
  assert.equal(result.body.version, '1.0.2');
  assert.equal(result.body.conflictProtection, true);
  assert.equal(result.body.idempotentReplay, true);

  const mutationId = 'offline-mutation-23-first';
  result = await responseJson(await worker.fetch(offlineJsonRequest(`/api/corrective-actions/${actionId}`, 'PATCH', {
    status: 'IN_PROGRESS', rootCause: 'Guard bracket loosened during repeated vibration.'
  }, ownerCookie, orgId, mutationId, initialRevision), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.correctiveAction.status, 'IN_PROGRESS');
  const firstAppliedRevision = result.body.correctiveAction.syncRevision;
  assert.ok(firstAppliedRevision > initialRevision);

  // Replaying the same queued mutation is served from the mutation receipt and does not apply twice.
  const replay = await responseJson(await worker.fetch(offlineJsonRequest(`/api/corrective-actions/${actionId}`, 'PATCH', {
    status: 'IN_PROGRESS', rootCause: 'Guard bracket loosened during repeated vibration.'
  }, ownerCookie, orgId, mutationId, initialRevision), env));
  assert.equal(replay.response.status, 200);
  assert.equal(replay.response.headers.get('x-offline-replayed'), '1');
  assert.equal(replay.body.correctiveAction.syncRevision, firstAppliedRevision);
  const storedAfterReplay = await env.DB.prepare(`SELECT sync_revision FROM corrective_actions WHERE id=?`).bind(actionId).first();
  assert.equal(Number(storedAfterReplay.sync_revision), firstAppliedRevision);

  // A connected edit advances the authoritative revision.
  result = await responseJson(await worker.fetch(jsonRequest(`/api/corrective-actions/${actionId}`, 'PATCH', {
    interimControls: 'Machine is tagged out until repair is verified.'
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  const serverRevision = result.body.correctiveAction.syncRevision;
  assert.ok(serverRevision > firstAppliedRevision);

  // A stale offline edit is rejected as a conflict rather than silently overwriting the server change.
  result = await responseJson(await worker.fetch(offlineJsonRequest(`/api/corrective-actions/${actionId}`, 'PATCH', {
    rootCause: 'Offline technician root-cause note.'
  }, ownerCookie, orgId, 'offline-mutation-23-conflict', firstAppliedRevision), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'OFFLINE_CONFLICT');
  assert.equal(result.body.baseRevision, firstAppliedRevision);
  assert.equal(result.body.serverRevision, serverRevision);

  // Explicit conflict resolution can retry against the current server revision.
  result = await responseJson(await worker.fetch(offlineJsonRequest(`/api/corrective-actions/${actionId}`, 'PATCH', {
    rootCause: 'Offline technician root-cause note.'
  }, ownerCookie, orgId, 'offline-mutation-23-resolved', serverRevision), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.correctiveAction.rootCause, 'Offline technician root-cause note.');

  // Evidence uploads also use mutation receipts so reconnect retries cannot duplicate R2/database evidence rows.
  const evidence = new FormData();
  evidence.set('evidenceStage', 'IMPLEMENTATION');
  evidence.set('file', new Blob(['offline-photo'], { type: 'image/jpeg' }), 'offline-photo.jpg');
  const evidenceMutationId = 'offline-mutation-23-evidence';
  result = await responseJson(await worker.fetch(offlineFormRequest(`/api/corrective-actions/${actionId}/attachments`, evidence, ownerCookie, orgId, evidenceMutationId), env));
  assert.equal(result.response.status, 201);
  const attachmentId = result.body.attachment.id;

  const evidenceReplay = new FormData();
  evidenceReplay.set('evidenceStage', 'IMPLEMENTATION');
  evidenceReplay.set('file', new Blob(['offline-photo'], { type: 'image/jpeg' }), 'offline-photo.jpg');
  result = await responseJson(await worker.fetch(offlineFormRequest(`/api/corrective-actions/${actionId}/attachments`, evidenceReplay, ownerCookie, orgId, evidenceMutationId), env));
  assert.equal(result.response.status, 201);
  assert.equal(result.response.headers.get('x-offline-replayed'), '1');
  assert.equal(result.body.attachment.id, attachmentId);
  const attachments = await env.DB.prepare(`SELECT id FROM corrective_action_attachments WHERE corrective_action_id=?`).bind(actionId).all();
  assert.equal(attachments.results.length, 1);
});


test('phase 24 signed webhooks execute live with HMAC headers and delivery history', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Integration Owner', organizationName: 'Phase Twenty Four Webhooks', email: 'owner24a@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response), orgId = result.body.organizationId;
  env.SIGNED_WEBHOOK_TEST = JSON.stringify({ url: 'https://example.test/safety-webhook', secret: 'test-signing-secret-24' });
  let outbound = null;
  env.INTEGRATION_FETCH = async (input, init = {}) => {
    outbound = { url: String(input), headers: new Headers(init.headers || {}), body: String(init.body || '') };
    return new Response('accepted', { status: 200 });
  };

  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections', 'POST', {
    type: 'WEBHOOK', name: 'Signed safety webhook', status: 'ACTIVE', secretBindingName: 'SIGNED_WEBHOOK_TEST', config: {}
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const connectionId = result.body.connection.id;

  result = await responseJson(await worker.fetch(jsonRequest(`/api/integrations/connections/${connectionId}/test`, 'POST', {}, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.status, 'SENT');
  assert.equal(outbound.url, 'https://example.test/safety-webhook');
  assert.match(outbound.headers.get('x-safety-signature') || '', /^v1=[a-f0-9]{64}$/);
  assert.ok(outbound.headers.get('x-safety-timestamp'));
  assert.ok(outbound.headers.get('x-safety-event-id'));
  assert.match(outbound.body, /integration\.test/);

  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations', 'GET', null, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.ok(result.body.outbox.some((event) => event.connectionId === connectionId && event.status === 'SENT'));
  assert.ok(result.body.deliveryAttempts.some((attempt) => attempt.connection_id === connectionId && attempt.status === 'SENT'));
});


test('a Microsoft Entra connection made before employee sync keeps working with its deployment secret', async () => {
  const t = await trainingProgramFixture();
  t.env.ENTRA_CLIENT_SECRET = 'entra-client-secret-for-test';
  const calls = [];
  t.env.INTEGRATION_FETCH = async (url, init = {}) => {
    calls.push({ url, authorization: new Headers(init.headers || {}).get('authorization') });
    if (url.includes('login.microsoftonline.com')) return Response.json({ access_token: 'graph-token-24' });
    if (url.startsWith('https://graph.microsoft.com/v1.0/users?')) return Response.json({ value: [{ id: 'entra-1', givenName: 'Sam', surname: 'Operator', mail: 'sam@example.com', jobTitle: 'Safety Director', department: 'EHS', accountEnabled: true }] });
    return new Response('unexpected', { status: 500 });
  };
  const connectionId = (await t.call(t.manager, '/api/integrations/connections', 'POST', { type: 'MICROSOFT_ENTRA', name: 'Entra', status: 'ACTIVE', secretBindingName: 'ENTRA_CLIENT_SECRET', config: { tenantId: 'tenant-phase24', clientId: 'client-phase24' } })).body.connection.id;
  const listed = (await t.call(t.manager, '/api/employee-sync')).body.connections;
  assert.deepEqual(listed.map((c) => [c.id, c.source, c.hasSecret]), [[connectionId, 'MICROSOFT_ENTRA', true]]);
  const r = await t.call(t.manager, `/api/employee-sync/${connectionId}/run`, 'POST', {});
  assert.equal(r.response.status, 200, JSON.stringify(r.body));
  assert.ok(calls.some((call) => call.url.includes('/tenant-phase24/oauth2/v2.0/token')) && calls.some((call) => call.authorization === 'Bearer graph-token-24'));
  const sam = (await t.call(t.manager, '/api/people')).body.people.find((p) => p.userId === t.employee.id);
  assert.deepEqual([sam.jobTypeName, sam.department, /^SO-\d{5}$/.test(sam.employeeId)], ['Safety Director', 'EHS', true], 'an internal directory key is not shown as an employee ID');
});


test('phase 24 CMMS adapter creates a live work order and synchronizes its external status', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'CMMS Owner', organizationName: 'Phase Twenty Four CMMS', email: 'owner24c@example.com', password: 'SecurePassword123'
  }), env));
  const ownerCookie=cookieFrom(result.response), orgId=result.body.organizationId;
  env.CMMS_API_TOKEN_TEST='cmms-token';
  env.INTEGRATION_FETCH=async(input,init={})=>{
    const url=String(input), method=String(init.method||'GET').toUpperCase();
    assert.equal(new Headers(init.headers||{}).get('authorization'),'Bearer cmms-token');
    if(method==='POST' && url==='https://cmms.example.test/api/work-orders') return new Response(JSON.stringify({data:{id:'WO-2401',status:'OPEN'}}),{status:201,headers:{'content-type':'application/json'}});
    if(method==='GET' && url==='https://cmms.example.test/api/work-orders/WO-2401') return new Response(JSON.stringify({data:{status:'IN_PROGRESS'}}),{status:200,headers:{'content-type':'application/json'}});
    return new Response('{}',{status:404,headers:{'content-type':'application/json'}});
  };
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections','POST',{
    type:'CMMS',name:'Plant CMMS',status:'ACTIVE',secretBindingName:'CMMS_API_TOKEN_TEST',config:{baseUrl:'https://cmms.example.test/api',createPath:'/work-orders',idPath:'data.id',createStatusPath:'data.status',statusPath:'/work-orders/{id}',statusResponsePath:'data.status'}
  },ownerCookie,orgId),env));
  const connectionId=result.body.connection.id;
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/cmms/work-orders','POST',{connectionId,sourceType:'CORRECTIVE_ACTION',sourceId:'CA-2401',title:'Repair guard',description:'Replace damaged guard.'},ownerCookie,orgId),env));
  assert.equal(result.response.status,201);
  let scheduledWork;
  await worker.scheduled({scheduledTime:Date.now(),cron:'*/15 * * * *'},env,{waitUntil(p){scheduledWork=p;}}); await scheduledWork;
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations','GET',null,ownerCookie,orgId),env));
  const link=result.body.cmmsWorkOrders.find(x=>x.connectionId===connectionId);
  assert.equal(link.externalWorkOrderId,'WO-2401');
  assert.equal(link.externalStatus,'IN_PROGRESS');
  assert.ok(result.body.outbox.some(x=>x.connectionId===connectionId&&x.status==='SENT'));
});


test('phase 24 OIDC SSO start performs discovery and creates PKCE/state redirect', async () => {
  const env=await makeEnv();
  let result=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{name:'SSO Owner',organizationName:'Phase Twenty Four SSO',email:'owner24d@example.com',password:'SecurePassword123'}),env));
  const ownerCookie=cookieFrom(result.response),orgId=result.body.organizationId;
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/sso','PUT',{provider:'OIDC',issuerUrl:'https://idp.example.test',clientId:'safety-platform-client',emailDomain:'example.com',scopes:'openid profile email',enabled:true},ownerCookie,orgId),env));
  assert.equal(result.response.status,200);
  env.INTEGRATION_FETCH=async(input)=>{
    assert.equal(String(input),'https://idp.example.test/.well-known/openid-configuration');
    return new Response(JSON.stringify({issuer:'https://idp.example.test',authorization_endpoint:'https://idp.example.test/authorize',token_endpoint:'https://idp.example.test/token',jwks_uri:'https://idp.example.test/jwks'}),{status:200,headers:{'content-type':'application/json'}});
  };
  const response=await worker.fetch(jsonRequest('/api/auth/sso/start?email=owner24d%40example.com','GET'),env);
  assert.equal(response.status,302);
  const location=new URL(response.headers.get('location'));
  assert.equal(location.origin,'https://idp.example.test');
  assert.equal(location.searchParams.get('client_id'),'safety-platform-client');
  assert.equal(location.searchParams.get('code_challenge_method'),'S256');
  assert.ok(location.searchParams.get('code_challenge'));
  assert.ok(location.searchParams.get('state'));
  assert.ok(location.searchParams.get('nonce'));
  assert.equal(location.searchParams.get('redirect_uri'),'http://local.test/api/auth/sso/callback');
  const states=await env.DB.prepare(`SELECT requested_email FROM oidc_auth_states WHERE organization_id=?`).bind(orgId).all();
  assert.equal(states.results.length,1); assert.equal(states.results[0].requested_email,'owner24d@example.com');
});


test('phase 24 OSHA ITA preview transmits certified Form 300A data without final production submission', async () => {
  const env=await makeEnv();
  let result=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{name:'ITA Owner',organizationName:'Phase Twenty Four ITA',email:'owner24e@example.com',password:'SecurePassword123'}),env));
  const ownerCookie=cookieFrom(result.response),orgId=result.body.organizationId;
  result=await responseJson(await worker.fetch(jsonRequest('/api/facilities','POST',{name:'ITA Plant',city:'Kansas City',state:'MO'},ownerCookie,orgId),env));
  const facilityId=result.body.facility.id,year=new Date().getUTCFullYear()-1;
  result=await responseJson(await worker.fetch(jsonRequest('/api/incidents/osha-annual','PUT',{facilityId,year,annualAverageEmployees:50,totalHoursWorked:100000,certify:true,certificationTitle:'Owner'},ownerCookie,orgId),env));
  assert.equal(result.response.status,200);
  env.OSHA_ITA_TOKEN_TEST='ita-preview-token';
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections','POST',{type:'OSHA_ITA',name:'OSHA ITA',status:'ACTIVE',secretBindingName:'OSHA_ITA_TOKEN_TEST',config:{}},ownerCookie,orgId),env));
  const connectionId=result.body.connection.id;
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/osha-ita/establishments','POST',{connectionId,facilityId,externalEstablishmentId:'1234567',environment:'PREVIEW'},ownerCookie,orgId),env));
  assert.equal(result.response.status,200);
  let transmitted=null;
  env.INTEGRATION_FETCH=async(input,init={})=>{transmitted={url:String(input),authorization:new Headers(init.headers||{}).get('authorization'),body:JSON.parse(String(init.body||'{}'))};return new Response(JSON.stringify({success:true,results:[{id:'987654',establishment_id:'1234567',errors:[]}]}),{status:200,headers:{'content-type':'application/json'}});};
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/osha-ita/submit','POST',{connectionId,facilityId,year,environment:'PREVIEW',finalize:false},ownerCookie,orgId),env));
  assert.equal(result.response.status,200); assert.equal(result.body.submission.stage,'FORM_CREATED');
  assert.equal(transmitted.url,'https://preview.osha.gov/oshaApi/v1/forms/form300A');
  assert.equal(transmitted.authorization,'Bearer ita-preview-token');
  assert.equal(transmitted.body.establishment.id,'1234567');
  assert.equal(transmitted.body.no_injuries_illnesses,'2');
});


test('phase 25 regulatory library installs versioned official-source references and federal/state-plan overlays', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{name:'Reg Owner',organizationName:'Phase Twenty Five Regulatory',email:'owner25@example.com',password:'SecurePassword123'}),env));
  const ownerCookie=cookieFrom(result.response), orgId=result.body.organizationId;
  result=await responseJson(await worker.fetch(jsonRequest('/api/facilities','POST',{name:'Missouri Plant',city:'Blue Springs',state:'MO',country:'US'},ownerCookie,orgId),env));
  const moFacilityId=result.body.facility.id;
  result=await responseJson(await worker.fetch(jsonRequest('/api/facilities','POST',{name:'California Plant',city:'Fresno',state:'CA',country:'US'},ownerCookie,orgId),env));
  const caFacilityId=result.body.facility.id;

  result=await responseJson(await worker.fetch(jsonRequest('/api/compliance','GET',null,ownerCookie,orgId),env));
  assert.equal(result.response.status,200);
  assert.equal(result.body.requirements.length,18);
  assert.equal(result.body.regulatoryLibrary.currentRelease.label,'2026.10.02');
  assert.equal(result.body.regulatoryLibrary.releases[0].sourceCount,18);
  assert.equal(result.body.regulatoryLibrary.reviewNeeded,18);
  assert.ok(result.body.requirements.every((r)=>r.libraryManaged===true && r.sourceAuthority==='OFFICIAL'));
  assert.ok(result.body.requirements.some((r)=>r.agency==='OSHA'));
  assert.ok(result.body.requirements.some((r)=>r.agency==='EPA'));
  assert.ok(result.body.requirements.some((r)=>r.agency==='DOT/PHMSA'));
  const mo=result.body.regulatoryLibrary.overlays.find((o)=>o.facilityId===moFacilityId);
  const ca=result.body.regulatoryLibrary.overlays.find((o)=>o.facilityId===caFacilityId);
  assert.equal(mo.coverageType,'FEDERAL_OSHA');
  assert.equal(mo.reviewRequired,false);
  assert.equal(ca.coverageType,'STATE_PLAN_PRIVATE_PUBLIC');
  assert.equal(ca.reviewRequired,true);
});

test('phase 25 applicability questionnaire signals cover expanded OSHA EPA DOT and construction references without auto-deciding applicability', async () => {
  const env=await makeEnv();
  let result=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{name:'Applicability Owner',organizationName:'Phase Twenty Five Applicability',email:'owner25b@example.com',password:'SecurePassword123'}),env));
  const ownerCookie=cookieFrom(result.response),orgId=result.body.organizationId;
  result=await responseJson(await worker.fetch(jsonRequest('/api/facilities','POST',{name:'Signal Plant',city:'Kansas City',state:'MO'},ownerCookie,orgId),env));
  const facilityId=result.body.facility.id;
  await worker.fetch(jsonRequest('/api/compliance','GET',null,ownerCookie,orgId),env);
  result=await responseJson(await worker.fetch(jsonRequest(`/api/compliance/profiles/${facilityId}`,'PATCH',{
    naicsCode:'332710',employeeCount:80,attributes:{hasNoiseExposure85Db:true,isHazardousWasteSQG:true,hasHazmatEmployees:true,performsConstructionWork:false}
  },ownerCookie,orgId),env));
  assert.equal(result.response.status,200);
  result=await responseJson(await worker.fetch(jsonRequest('/api/compliance','GET',null,ownerCookie,orgId),env));
  const req=(key)=>result.body.requirements.find((r)=>r.canonicalKey===key);
  const app=(key)=>result.body.applicability.find((a)=>a.requirementId===req(key).id&&a.facilityId===facilityId);
  assert.equal(app('osha-1910-95-g6').suggestion,'LIKELY_APPLICABLE');
  assert.equal(app('epa-40cfr262-16-b2iv').suggestion,'LIKELY_APPLICABLE');
  assert.equal(app('dot-49cfr172-704-c2').suggestion,'LIKELY_APPLICABLE');
  assert.equal(app('osha-1926-20-b2').suggestion,'LIKELY_NOT_APPLICABLE');
  assert.equal(app('osha-1910-95-g6').status,'PENDING_REVIEW');
});

test('phase 25 human regulatory review is recorded and does not bypass facility applicability review', async () => {
  const env=await makeEnv();
  let result=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{name:'Review Owner',organizationName:'Phase Twenty Five Review',email:'owner25c@example.com',password:'SecurePassword123'}),env));
  const ownerCookie=cookieFrom(result.response),orgId=result.body.organizationId;
  await worker.fetch(jsonRequest('/api/facilities','POST',{name:'Review Plant',state:'MO'},ownerCookie,orgId),env);
  result=await responseJson(await worker.fetch(jsonRequest('/api/compliance','GET',null,ownerCookie,orgId),env));
  const target=result.body.requirements.find((r)=>r.canonicalKey==='osha-1910-147-c6i');
  assert.equal(target.reviewStatus,'NEEDS_REVIEW');
  result=await responseJson(await worker.fetch(jsonRequest(`/api/compliance/requirements/${target.id}/review`,'POST',{outcome:'CONFIRMED',notes:'Compared against linked OSHA source.'},ownerCookie,orgId),env));
  assert.equal(result.response.status,200);
  assert.equal(result.body.requirement.reviewStatus,'REVIEWED');
  result=await responseJson(await worker.fetch(jsonRequest('/api/compliance','GET',null,ownerCookie,orgId),env));
  assert.ok(result.body.regulatoryLibrary.reviews.some((r)=>r.requirementId===target.id&&r.outcome==='CONFIRMED'));
  assert.ok(result.body.applicability.some((a)=>a.requirementId===target.id&&a.status==='PENDING_REVIEW'));
});

test('phase 25 regulatory updates are staged as alerts and require explicit admin acceptance', async () => {
  const env=await makeEnv();
  let result=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{name:'Change Owner',organizationName:'Phase Twenty Five Changes',email:'owner25d@example.com',password:'SecurePassword123'}),env));
  const ownerCookie=cookieFrom(result.response),orgId=result.body.organizationId;
  await worker.fetch(jsonRequest('/api/compliance','GET',null,ownerCookie,orgId),env);
  const target=await env.DB.prepare(`SELECT id FROM regulatory_requirements WHERE organization_id=? AND canonical_key='osha-1910-95-g6'`).bind(orgId).first();
  await env.DB.prepare(`UPDATE regulatory_requirements SET library_release='2026.01.01',version_label='Older local snapshot',review_status='REVIEWED' WHERE id=?`).bind(target.id).run();
  result=await responseJson(await worker.fetch(jsonRequest('/api/compliance/library/sync','POST',{},ownerCookie,orgId),env));
  assert.equal(result.response.status,200);
  assert.equal(result.body.alertsCreated,1);
  result=await responseJson(await worker.fetch(jsonRequest('/api/compliance','GET',null,ownerCookie,orgId),env));
  const alert=result.body.regulatoryLibrary.alerts.find((a)=>a.requirementId===target.id&&a.status==='OPEN');
  assert.ok(alert);
  let row=await env.DB.prepare(`SELECT version_label FROM regulatory_requirements WHERE id=?`).bind(target.id).first();
  assert.equal(row.version_label,'Older local snapshot');
  result=await responseJson(await worker.fetch(jsonRequest(`/api/compliance/library/alerts/${alert.id}/review`,'POST',{action:'ACCEPT',notes:'Accepted packaged source update.'},ownerCookie,orgId),env));
  assert.equal(result.response.status,200);
  assert.equal(result.body.status,'ACCEPTED');
  row=await env.DB.prepare(`SELECT version_label,library_release,review_status FROM regulatory_requirements WHERE id=?`).bind(target.id).first();
  assert.match(row.version_label,/verified 2026-10-02/);
  assert.equal(row.library_release,'2026.10.02');
  assert.equal(row.review_status,'NEEDS_REVIEW');
  const versions=await env.DB.prepare(`SELECT COUNT(*) AS count FROM regulatory_requirement_versions WHERE requirement_id=?`).bind(target.id).first();
  assert.ok(Number(versions.count)>=2);
});

test('phase 26 readiness endpoint validates production bindings and returns request correlation headers', async () => {
  const env = await makeEnv();
  Object.assign(env, {
    APP_ENV: 'production',
    PUBLIC_APP_URL: 'https://safety.example.com',
    MFA_ENCRYPTION_KEY: 'mfa-production-secret-key-32-characters-minimum',
    OIDC_STATE_KEY: 'oidc-production-state-key-32-characters-minimum',
    PASSWORD_PEPPER: 'password-production-pepper-32-characters-minimum',
    RESEND_API_KEY: 're_test_only_not_a_real_provider_key',
    NOTIFICATION_FROM_EMAIL: 'safety@example.com',
    OPS_ALERT_WEBHOOK_URL: 'https://alerts.example.com/safety'
  });
  const response = await worker.fetch(jsonRequest('/api/ready'), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.version, '1.0.2');
  assert.equal(body.checks.every((c) => c.status === 'PASS'), true);
  assert.ok(response.headers.get('x-request-id'));
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('phase 26 production operations records readiness evidence incidents and recovery exercises', async () => {
  const env = await makeEnv();
  Object.assign(env, {
    APP_ENV: 'production',
    PUBLIC_APP_URL: 'https://safety.example.com',
    MFA_ENCRYPTION_KEY: 'mfa-production-secret-key-32-characters-minimum',
    OIDC_STATE_KEY: 'oidc-production-state-key-32-characters-minimum',
    PASSWORD_PEPPER: 'password-production-pepper-32-characters-minimum',
    RESEND_API_KEY: 're_test_only_not_a_real_provider_key',
    NOTIFICATION_FROM_EMAIL: 'safety@example.com',
    OPS_ALERT_WEBHOOK_URL: 'https://alerts.example.com/safety'
  });
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Ops Owner', organizationName:'Ops Manufacturer', email:'ops-owner@example.com', password:'SecurePassword123'
  }),env));
  const cookie=cookieFrom(result.response), orgId=result.body.organizationId;

  result=await responseJson(await worker.fetch(jsonRequest('/api/security/operations/validate','POST',{},cookie,orgId),env));
  assert.equal(result.response.status,201);
  assert.equal(result.body.validation.status,'PASS');

  result=await responseJson(await worker.fetch(jsonRequest('/api/security/operations/validations','POST',{
    type:'TENANT_ISOLATION',status:'PASS',summary:'Automated adversarial tenant isolation suite passed.',evidence:{suite:'phase26',tests:4}
  },cookie,orgId),env));
  assert.equal(result.response.status,201);

  result=await responseJson(await worker.fetch(jsonRequest('/api/security/operations/incidents','POST',{
    title:'Tabletop credential exposure exercise',severity:'SEV2',impactSummary:'Exercise only; no production exposure.'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);
  const incidentId=result.body.incident.id;
  result=await responseJson(await worker.fetch(jsonRequest(`/api/security/operations/incidents/${incidentId}`,'PATCH',{
    status:'RESOLVED',responseNotes:'Rotated simulated credentials and validated revocation path.'
  },cookie,orgId),env));
  assert.equal(result.body.incident.status,'RESOLVED');
  assert.ok(result.body.incident.resolvedAt);

  result=await responseJson(await worker.fetch(jsonRequest('/api/security/operations/recovery-exercises','POST',{
    exerciseType:'TABLETOP',status:'PASS',rtoMinutes:60,rpoMinutes:15,notes:'Phase 26 tabletop recovery exercise.'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);
  assert.equal(result.body.exercise.status,'PASS');

  result=await responseJson(await worker.fetch(jsonRequest('/api/security/operations','GET',null,cookie,orgId),env));
  assert.equal(result.response.status,200);
  assert.equal(result.body.readiness.status,'PASS');
  assert.ok(result.body.validations.some(v=>v.type==='READINESS'&&v.status==='PASS'));
  assert.ok(result.body.validations.some(v=>v.type==='TENANT_ISOLATION'&&v.status==='PASS'));
  assert.ok(result.body.incidents.some(i=>i.id===incidentId&&i.status==='RESOLVED'));
  assert.ok(result.body.recoveryExercises.some(r=>r.exerciseType==='TABLETOP'&&r.status==='PASS'));
});

test('phase 26 operations endpoints preserve tenant isolation under cross-tenant identifiers and organization headers', async () => {
  const env = await makeEnv();
  let a = await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Tenant A Owner',organizationName:'Tenant A Manufacturing',email:'tenant-a@example.com',password:'SecurePassword123'
  }),env));
  const aCookie=cookieFrom(a.response), aOrg=a.body.organizationId;
  let created=await responseJson(await worker.fetch(jsonRequest('/api/security/operations/incidents','POST',{
    title:'Tenant A private incident',severity:'SEV3',impactSummary:'Tenant A only'
  },aCookie,aOrg),env));
  const privateIncidentId=created.body.incident.id;

  let b = await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Tenant B Owner',organizationName:'Tenant B Manufacturing',email:'tenant-b@example.com',password:'SecurePassword123'
  }),env));
  const bCookie=cookieFrom(b.response), bOrg=b.body.organizationId;

  let result=await responseJson(await worker.fetch(jsonRequest(`/api/security/operations/incidents/${privateIncidentId}`,'PATCH',{status:'RESOLVED'},bCookie,bOrg),env));
  assert.equal(result.response.status,404);
  assert.equal(result.body.code,'NOT_FOUND');

  result=await responseJson(await worker.fetch(jsonRequest('/api/security/operations','GET',null,bCookie,bOrg),env));
  assert.equal(result.response.status,200);
  assert.equal(result.body.incidents.some(i=>i.id===privateIncidentId),false);

  result=await responseJson(await worker.fetch(jsonRequest('/api/security/operations','GET',null,bCookie,aOrg),env));
  assert.equal(result.response.status,403);
  assert.equal(result.body.code,'ORG_ACCESS_DENIED');
});

test('phase 26 public readiness fails closed when critical production secrets or bindings are missing', async () => {
  const env = await makeEnv();
  env.APP_ENV='production';
  env.PUBLIC_APP_URL='https://safety.example.com';
  env.MFA_ENCRYPTION_KEY='short';
  env.OIDC_STATE_KEY='short';
  env.PASSWORD_PEPPER='short';
  const response=await worker.fetch(jsonRequest('/api/ready'),env);
  const body=await response.json();
  assert.equal(response.status,503);
  assert.equal(body.ok,false);
  assert.ok(body.checks.some(c=>c.key==='mfa_key'&&c.status==='FAIL'));
  assert.ok(body.checks.some(c=>c.key==='oidc_state_key'&&c.status==='FAIL'));
  assert.ok(body.checks.some(c=>c.key==='password_pepper'&&c.status==='FAIL'));
});

test('phase 27 manufacturer acceptance requires real evidence and freezes Safety Platform 1.0 only after acceptance', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Acceptance Owner', organizationName:'Acceptance Manufacturing', email:'acceptance-owner@example.com', password:'SecurePassword123'
  }),env));
  const cookie=cookieFrom(result.response), orgId=result.body.organizationId;

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot','POST',{
    name:'1.0 manufacturer acceptance pilot',startDate:'2026-10-02',targetEndDate:'2026-11-30',goals:['Validate Safety Platform 1.0 with real plant users']
  },cookie,orgId),env));
  assert.equal(result.response.status,201);
  const pilotId=result.body.pilot.id;

  for (const type of ['READINESS','TENANT_ISOLATION','DEPENDENCY_SCAN','RESTORE_DRILL','ACCESSIBILITY','BROWSER_DEVICE','PEN_TEST']) {
    await env.DB.prepare(`INSERT INTO production_validation_runs (id,organization_id,validation_type,status,environment,summary) VALUES (?,?,?,'PASS','production',?)`)
      .bind(crypto.randomUUID(),orgId,type,`${type} verified for manufacturer acceptance.`).run();
  }

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/acceptance/initialize','POST',{pilotId},cookie,orgId),env));
  assert.ok([200,201].includes(result.response.status));
  assert.equal(result.body.run.targetVersion,'1.0.0');

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/acceptance?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,cookie,orgId),env));
  assert.equal(result.response.status,200);
  assert.equal(result.body.summary.requiredTotal,18);
  assert.equal(result.body.scenarios.filter(x=>x.verificationMode==='AUTO').every(x=>x.status==='PASS'),true);
  const runId=result.body.run.id;
  let prematureFreeze=await responseJson(await worker.fetch(jsonRequest('/api/pilot/acceptance/release-freeze','POST',{
    runId,regressionSummary:'This freeze must be rejected because manufacturer acceptance is incomplete.'
  },cookie,orgId),env));
  assert.equal(prematureFreeze.response.status,409);
  assert.equal(prematureFreeze.body.code,'ACCEPTANCE_REQUIRED');
  const manual=result.body.scenarios.filter(x=>x.verificationMode!=='AUTO');
  assert.ok(manual.length>0);
  const manualScenarioId=manual[0].id;

  let failed=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/acceptance/scenarios/${manualScenarioId}`,'PATCH',{status:'PASS'},cookie,orgId),env));
  assert.equal(failed.response.status,409);
  assert.equal(failed.body.code,'ACCEPTANCE_EVIDENCE_REQUIRED');

  for (const scenario of manual) {
    result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/acceptance/scenarios/${scenario.id}`,'PATCH',{
      status:'PASS',testerName:'Plant Acceptance Tester',evidenceNote:`Verified ${scenario.title} in the manufacturer acceptance walkthrough.`
    },cookie,orgId),env));
    assert.equal(result.response.status,200);
  }

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/acceptance?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,cookie,orgId),env));
  assert.equal(result.body.run.status,'READY_FOR_SIGNOFF');

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/acceptance/signoffs','POST',{
    runId,type:'MANUFACTURER_EHS',signerName:'Plant EHS Lead',signerTitle:'EHS Manager',decision:'ACCEPT',notes:'Manufacturer acceptance scenarios reviewed.'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);
  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/acceptance/signoffs','POST',{
    runId,type:'PLATFORM_OWNER',signerName:'Platform Owner',signerTitle:'Product Owner',decision:'ACCEPT',notes:'Release evidence and regression results reviewed.'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/acceptance?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,cookie,orgId),env));
  assert.equal(result.body.run.status,'ACCEPTED');
  assert.equal(result.body.summary.requiredPassed,result.body.summary.requiredTotal);

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/acceptance/release-freeze','POST',{
    runId,regressionSummary:'Final Safety Platform 1.0 regression suite passed with no blocking acceptance defects.',knownIssues:[],externalGates:[],manifestSha256:'test-manifest-sha256'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);
  assert.equal(result.body.version,'1.0.0');
  assert.equal(result.body.status,'FROZEN');

  const csv=await worker.fetch(jsonRequest(`/api/pilot/acceptance/report.csv?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,cookie,orgId),env);
  assert.equal(csv.status,200);
  const text=await csv.text();
  assert.match(text,/manufacturer acceptance/i);
  assert.match(text,/1\.0\.0/);
  assert.match(text,/FROZEN/);
});

test('phase 27 manufacturer acceptance data remains tenant isolated', async () => {
  const env=await makeEnv();
  let a=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Acceptance Tenant A',organizationName:'Acceptance Tenant A',email:'acceptance-a@example.com',password:'SecurePassword123'
  }),env));
  const aCookie=cookieFrom(a.response),aOrg=a.body.organizationId;
  let result=await responseJson(await worker.fetch(jsonRequest('/api/pilot','POST',{
    name:'Tenant A acceptance pilot',startDate:'2026-10-02',targetEndDate:'2026-12-01'
  },aCookie,aOrg),env));
  const pilotId=result.body.pilot.id;
  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/acceptance/initialize','POST',{pilotId},aCookie,aOrg),env));
  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/acceptance?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,aCookie,aOrg),env));
  const scenarioId=result.body.scenarios.find(x=>x.verificationMode!=='AUTO').id;

  let b=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Acceptance Tenant B',organizationName:'Acceptance Tenant B',email:'acceptance-b@example.com',password:'SecurePassword123'
  }),env));
  const bCookie=cookieFrom(b.response),bOrg=b.body.organizationId;

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/acceptance/scenarios/${scenarioId}`,'PATCH',{
    status:'PASS',testerName:'Wrong Tenant',evidenceNote:'This must never be accepted across tenants.'
  },bCookie,bOrg),env));
  assert.equal(result.response.status,404);
  assert.equal(result.body.code,'NOT_FOUND');

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/acceptance?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,bCookie,aOrg),env));
  assert.equal(result.response.status,403);
  assert.equal(result.body.code,'ORG_ACCESS_DENIED');
});


test('phase 28 pilot deployment pack records real launch evidence without bypassing production gates', async () => {
  const env=await makeEnv();
  let result=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Deployment Owner',organizationName:'Deployment Manufacturing',email:'deployment-owner@example.com',password:'SecurePassword123'
  }),env));
  const cookie=cookieFrom(result.response),orgId=result.body.organizationId;
  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot','POST',{
    name:'Post-1.0 pilot launch',startDate:'2026-10-02',targetEndDate:'2026-12-15'
  },cookie,orgId),env));
  const pilotId=result.body.pilot.id;
  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/acceptance/initialize','POST',{pilotId},cookie,orgId),env));
  assert.ok([200,201].includes(result.response.status));

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/deployment/runs','POST',{
    pilotId,status:'ACTIVE',environment:'production'
  },cookie,orgId),env));
  assert.equal(result.response.status,409);
  assert.equal(result.body.code,'DEPLOYMENT_EVIDENCE_REQUIRED');

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/deployment/runs','POST',{
    pilotId,status:'ACTIVE',environment:'production',hostname:'safety.acme.example',providerDeploymentId:'cf-version-123',manifestSha256:'a'.repeat(64),notes:'Recorded from the real provider deployment receipt.'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);
  assert.equal(result.body.deployment.status,'ACTIVE');

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/deployment?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,cookie,orgId),env));
  assert.equal(result.response.status,200);
  assert.equal(result.body.deployments.length,1);
  const readiness=result.body.autoGates.find(x=>x.validationType==='READINESS');
  assert.equal(readiness.status,'NOT_RECORDED','A deployment record must not manufacture a production-readiness PASS.');
  const qr=result.body.acceptanceScenarios.find(x=>x.code==='QR_MOBILE_REPORTING');
  assert.ok(qr);

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/deployment/device-tests','POST',{
    pilotId,platform:'iOS 18',deviceModel:'iPhone 15',browser:'Safari',browserVersion:'18',networkMode:'OFFLINE_RECONNECT',workflow:'QR report and reconnect',status:'PASS',testedBy:'Plant Tester',notes:'Submitted offline and synchronized once connectivity returned.'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/deployment/evidence','POST',{
    pilotId,evidenceType:'QR_MOBILE',status:'PASS',sourceKind:'USER_RECORDED',title:'Plant QR reporting walkthrough',scenarioCode:'QR_MOBILE_REPORTING',testerName:'Plant Tester',markScenarioPass:true,notes:'Scanned the posted QR code on a real phone, submitted the report, and EHS verified the resulting record.'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/acceptance?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,cookie,orgId),env));
  assert.equal(result.body.scenarios.find(x=>x.code==='QR_MOBILE_REPORTING').status,'PASS');

  const exported=await worker.fetch(jsonRequest(`/api/pilot/deployment/evidence-pack.json?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,cookie,orgId),env);
  assert.equal(exported.status,200);
  assert.match(exported.headers.get('content-disposition')||'',/pilot-evidence-pack/);
  const pack=await exported.json();
  assert.equal(pack.packageVersion,'1.0.2');
  assert.equal(pack.baselineRelease,'1.0.0');
  assert.equal(pack.deployments.length,1);
  assert.equal(pack.deviceTests.length,1);
  assert.ok(pack.evidence.some(x=>x.evidenceType==='QR_MOBILE'));
  assert.ok(pack.evidence.some(x=>x.evidenceType==='DEVICE_BROWSER'));
});

test('phase 28 pilot deployment evidence remains tenant isolated', async () => {
  const env=await makeEnv();
  let a=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Deployment Tenant A',organizationName:'Deployment Tenant A',email:'deploy-a@example.com',password:'SecurePassword123'
  }),env));
  const aCookie=cookieFrom(a.response),aOrg=a.body.organizationId;
  let result=await responseJson(await worker.fetch(jsonRequest('/api/pilot','POST',{
    name:'Tenant A deployment pilot',startDate:'2026-10-02',targetEndDate:'2026-12-15'
  },aCookie,aOrg),env));
  const pilotId=result.body.pilot.id;
  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/deployment/device-tests','POST',{
    pilotId,platform:'Windows 11',browser:'Edge',networkMode:'ONLINE',workflow:'Inspection completion',status:'PASS',testedBy:'Tenant A Tester'
  },aCookie,aOrg),env));
  assert.equal(result.response.status,201);

  let b=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Deployment Tenant B',organizationName:'Deployment Tenant B',email:'deploy-b@example.com',password:'SecurePassword123'
  }),env));
  const bCookie=cookieFrom(b.response),bOrg=b.body.organizationId;

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/deployment?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,bCookie,bOrg),env));
  assert.equal(result.response.status,404);
  assert.equal(result.body.code,'NOT_FOUND');

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/deployment?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,bCookie,aOrg),env));
  assert.equal(result.response.status,403);
  assert.equal(result.body.code,'ORG_ACCESS_DENIED');
});

test('phase 29 customer onboarding validates launch data without importing it and blocks premature go-live', async () => {
  const env=await makeEnv();
  let result=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Launch Owner',organizationName:'Launch Manufacturing',email:'launch-owner@example.com',password:'SecurePassword123'
  }),env));
  const cookie=cookieFrom(result.response),orgId=result.body.organizationId;
  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot','POST',{
    name:'Production customer launch',startDate:'2026-10-02',targetEndDate:'2026-12-20'
  },cookie,orgId),env));
  const pilotId=result.body.pilot.id;

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/onboarding/initialize','POST',{
    pilotId,launchOwner:'Launch Owner',notes:'Production customer onboarding validation.'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);
  assert.equal(result.body.run.packageVersion,'1.0.2');
  assert.equal(result.body.run.baselineVersion,'1.0.0');
  assert.ok(result.body.checklist.length>=17);
  assert.equal(result.body.checklist.find(x=>x.code==='ACCEPTED_BASELINE').status,'BLOCKED');

  const autoItem=result.body.checklist.find(x=>x.code==='ACTIVE_DEPLOYMENT');
  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/onboarding/checklist/${encodeURIComponent(autoItem.id)}`,'PATCH',{
    status:'PASS',ownerName:'Launch Owner',evidenceNote:'Trying to bypass the automated deployment gate.'
  },cookie,orgId),env));
  assert.equal(result.response.status,409);
  assert.equal(result.body.code,'AUTO_ONBOARDING_GATE');

  const humanItem=(await responseJson(await worker.fetch(jsonRequest(`/api/pilot/onboarding?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,cookie,orgId),env))).body.checklist.find(x=>x.code==='ADMIN_ACCESS');
  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/onboarding/checklist/${encodeURIComponent(humanItem.id)}`,'PATCH',{
    status:'N_A',ownerName:'Launch Owner',evidenceNote:'This required gate should not be bypassed.'
  },cookie,orgId),env));
  assert.equal(result.response.status,409);
  assert.equal(result.body.code,'ONBOARDING_REQUIRED_ITEM');

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/onboarding/imports/validate','POST',{
    pilotId,datasetType:'PEOPLE',sourceName:'people.csv',csvText:'name,email,role\nJane Worker,not-an-email,EMPLOYEE\nJane Duplicate,not-an-email,BOGUS'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);
  assert.equal(result.body.validation.status,'BLOCKED');
  assert.equal(result.body.validation.invalidRows,2);
  assert.equal(result.body.validation.sourceSha256.length,64);

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/onboarding/imports/validate','POST',{
    pilotId,datasetType:'FACILITIES',sourceName:'facilities.csv',csvText:'name,code,city,state,country\nMain Plant,MAIN,Blue Springs,MO,US'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);
  assert.equal(result.body.validation.status,'VALIDATED');
  assert.equal(result.body.validation.validRows,1);

  result=await responseJson(await worker.fetch(jsonRequest('/api/facilities','GET',null,cookie,orgId),env));
  assert.equal(result.body.facilities.length,0,'Dry-run validation must not insert facility records.');

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/onboarding/training','POST',{
    pilotId,audience:'EHS',title:'EHS administrator handoff',trainer:'Platform Trainer',attendeeCount:3,status:'COMPLETE',notes:'Completed live walkthrough.'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);

  for(const type of ['MANUFACTURER_EHS','PLATFORM_OWNER']){
    result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/onboarding/approvals','POST',{
      pilotId,type,decision:'APPROVE',approverName:type==='MANUFACTURER_EHS'?'Plant EHS Lead':'Platform Owner',notes:'Approval recorded for test; launch gates still control go-live.'
    },cookie,orgId),env));
    assert.equal(result.response.status,201);
  }

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/onboarding/go-live','POST',{pilotId,confirmation:'GO LIVE'},cookie,orgId),env));
  assert.equal(result.response.status,409);
  assert.equal(result.body.code,'GO_LIVE_BLOCKED');

  const exported=await worker.fetch(jsonRequest(`/api/pilot/onboarding/handoff-pack.json?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,cookie,orgId),env);
  assert.equal(exported.status,200);
  assert.match(exported.headers.get('content-disposition')||'',/customer-handoff-pack/);
  const pack=await exported.json();
  assert.equal(pack.packageVersion,'1.0.2');
  assert.equal(pack.baselineRelease,'1.0.0');
  assert.equal(pack.importValidations.length,2);
  assert.equal(pack.trainingHandoffs.length,1);
  assert.equal(pack.goLiveApprovals.length,2);
});

test('phase 29 customer onboarding records remain tenant isolated', async () => {
  const env=await makeEnv();
  let a=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Onboarding Tenant A',organizationName:'Onboarding Tenant A',email:'onboarding-a@example.com',password:'SecurePassword123'
  }),env));
  const aCookie=cookieFrom(a.response),aOrg=a.body.organizationId;
  let result=await responseJson(await worker.fetch(jsonRequest('/api/pilot','POST',{
    name:'Tenant A launch',startDate:'2026-10-02',targetEndDate:'2026-12-20'
  },aCookie,aOrg),env));
  const pilotId=result.body.pilot.id;
  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/onboarding/initialize','POST',{pilotId,launchOwner:'Tenant A Owner'},aCookie,aOrg),env));
  assert.equal(result.response.status,201);

  let b=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Onboarding Tenant B',organizationName:'Onboarding Tenant B',email:'onboarding-b@example.com',password:'SecurePassword123'
  }),env));
  const bCookie=cookieFrom(b.response),bOrg=b.body.organizationId;

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/onboarding?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,bCookie,bOrg),env));
  assert.equal(result.response.status,404);
  assert.equal(result.body.code,'NOT_FOUND');

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/onboarding?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,bCookie,aOrg),env));
  assert.equal(result.response.status,403);
  assert.equal(result.body.code,'ORG_ACCESS_DENIED');
});

test('phase 29 customer onboarding reaches LIVE only after every required launch condition is satisfied', async () => {
  const env=await makeEnv();
  let result=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Go Live Owner',organizationName:'Go Live Manufacturing',email:'go-live-owner@example.com',password:'SecurePassword123'
  }),env));
  const cookie=cookieFrom(result.response),orgId=result.body.organizationId;
  const user=await env.DB.prepare(`SELECT id FROM users WHERE email=?`).bind('go-live-owner@example.com').first();
  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot','POST',{
    name:'Go live manufacturer',startDate:'2026-10-02',targetEndDate:'2026-12-20'
  },cookie,orgId),env));
  const pilotId=result.body.pilot.id;

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/acceptance/initialize','POST',{pilotId},cookie,orgId),env));
  const acceptanceRunId=result.body.run.id;
  await env.DB.prepare(`UPDATE manufacturer_acceptance_runs SET status='ACCEPTED',final_decision='ACCEPTED_FOR_1_0',completed_at=datetime('now') WHERE id=?`).bind(acceptanceRunId).run();
  await env.DB.prepare(`INSERT INTO release_freezes (id,organization_id,acceptance_run_id,version,status,regression_summary,known_issues_json,external_gates_json,manifest_sha256,frozen_by_user_id) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .bind(crypto.randomUUID(),orgId,acceptanceRunId,'1.0.0','FROZEN','Verified regression baseline for go-live success-path test.','[]','[]','b'.repeat(64),user.id).run();

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/deployment/runs','POST',{
    pilotId,status:'ACTIVE',environment:'production',hostname:'safety.launch.example',providerDeploymentId:'cf-live-123',manifestSha256:'c'.repeat(64),notes:'Real deployment-shaped evidence for test boundary.'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);

  for(const type of ['READINESS','RESTORE_DRILL','TENANT_ISOLATION']){
    await env.DB.prepare(`INSERT INTO production_validation_runs (id,organization_id,validation_type,status,environment,summary,evidence_json,performed_by_user_id) VALUES (?,?,?,?,?,?,?,?)`)
      .bind(crypto.randomUUID(),orgId,type,'PASS','production',`${type} pass evidence for launch-gate success-path test.`,JSON.stringify({testBoundary:true}),user.id).run();
  }

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/deployment/device-tests','POST',{
    pilotId,platform:'iOS 18',browser:'Safari',networkMode:'OFFLINE_RECONNECT',workflow:'Inspection offline/reconnect',status:'PASS',testedBy:'Plant Tester'
  },cookie,orgId),env));
  assert.equal(result.response.status,201);
  for(const evidenceType of ['REGULATORY_REVIEW','PRIVACY_LEGAL']){
    result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/deployment/evidence','POST',{
      pilotId,evidenceType,status:'PASS',sourceKind:'EXTERNAL_REPORT',title:`${evidenceType} completed`,artifactReference:`report:${evidenceType.toLowerCase()}`,notes:'External-review-shaped evidence recorded for launch-gate success-path test.'
    },cookie,orgId),env));
    assert.equal(result.response.status,201);
  }

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/onboarding/initialize','POST',{pilotId,launchOwner:'Go Live Owner'},cookie,orgId),env));
  assert.equal(result.response.status,201);
  for(const item of result.body.checklist.filter(x=>x.verificationMode==='HUMAN')){
    const patched=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/onboarding/checklist/${encodeURIComponent(item.id)}`,'PATCH',{
      status:'PASS',ownerName:'Launch Validator',evidenceNote:`Verified ${item.code} during the controlled go-live success-path test.`
    },cookie,orgId),env));
    assert.equal(patched.response.status,200);
  }

  for(const type of ['MANUFACTURER_EHS','PLATFORM_OWNER']){
    result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/onboarding/approvals','POST',{
      pilotId,type,decision:'APPROVE',approverName:type==='MANUFACTURER_EHS'?'Manufacturer EHS':'Platform Owner',notes:'Approved after all launch conditions were satisfied.'
    },cookie,orgId),env));
    assert.equal(result.response.status,201);
  }

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/onboarding?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,cookie,orgId),env));
  assert.equal(result.body.summary.blockers.length,0);
  assert.equal(result.body.run.status,'READY_FOR_GO_LIVE');

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/onboarding/go-live','POST',{pilotId,confirmation:'GO LIVE'},cookie,orgId),env));
  assert.equal(result.response.status,200);
  assert.equal(result.body.status,'LIVE');
  assert.ok(result.body.liveAt);

  result=await responseJson(await worker.fetch(jsonRequest(`/api/pilot/onboarding?pilotId=${encodeURIComponent(pilotId)}`,'GET',null,cookie,orgId),env));
  assert.equal(result.body.run.status,'LIVE');
});

test('navigation-only pilot pages return usable empty states before a pilot exists', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Empty State Owner', organizationName: 'Empty State Manufacturing', email: 'emptystate@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const cookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  for (const path of ['/api/pilot/operations', '/api/pilot/acceptance', '/api/pilot/deployment', '/api/pilot/onboarding']) {
    result = await responseJson(await worker.fetch(jsonRequest(path, 'GET', null, cookie, orgId), env));
    assert.equal(result.response.status, 200, `${path} should render an empty-state payload before a pilot exists`);
    assert.equal(result.body.pilot, null);
  }
});

test('pilot deployment diagnostics require the current migration 0029 schema', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Schema Owner', organizationName: 'Schema Manufacturing', email: 'schema@example.com', password: 'SecurePassword123'
  }), env));
  const cookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot', 'GET', null, cookie, orgId), env));
  let database = result.body.diagnostics.checks.find((x) => x.code === 'DATABASE');
  assert.equal(database.status, 'PASS');
  assert.match(database.detail, /0029/);

  env.DB.db.exec('DROP TABLE customer_go_live_approvals');
  result = await responseJson(await worker.fetch(jsonRequest('/api/pilot', 'GET', null, cookie, orgId), env));
  database = result.body.diagnostics.checks.find((x) => x.code === 'DATABASE');
  assert.equal(database.status, 'FAIL');
  assert.match(database.detail, /0029/);
});

test('verification: Teams and Slack live webhook adapters send provider-compatible JSON payloads', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Webhook Verify Owner', organizationName: 'Webhook Verify Org', email: 'webhookverify@example.com', password: 'SecurePassword123'
  }), env));
  const ownerCookie = cookieFrom(result.response), orgId = result.body.organizationId;
  env.TEAMS_VERIFY_WEBHOOK = JSON.stringify({ url: 'https://teams.example.test/workflow-hook' });
  env.SLACK_VERIFY_WEBHOOK = JSON.stringify({ url: 'https://hooks.slack.com/services/T000/B000/verify' });
  const calls = [];
  env.INTEGRATION_FETCH = async (input, init = {}) => {
    calls.push({ url: String(input), method: String(init.method || 'GET').toUpperCase(), headers: new Headers(init.headers || {}), body: JSON.parse(String(init.body || '{}')) });
    return new Response('accepted', { status: 200 });
  };
  for (const spec of [
    { type:'TEAMS', name:'Teams workflow', binding:'TEAMS_VERIFY_WEBHOOK', url:'https://teams.example.test/workflow-hook' },
    { type:'SLACK', name:'Slack incoming webhook', binding:'SLACK_VERIFY_WEBHOOK', url:'https://hooks.slack.com/services/T000/B000/verify' }
  ]) {
    result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections', 'POST', {
      type: spec.type, name: spec.name, status:'ACTIVE', secretBindingName: spec.binding, config:{}
    }, ownerCookie, orgId), env));
    assert.equal(result.response.status, 201);
    result = await responseJson(await worker.fetch(jsonRequest(`/api/integrations/connections/${result.body.connection.id}/test`, 'POST', {}, ownerCookie, orgId), env));
    assert.equal(result.response.status, 200);
    assert.equal(result.body.status, 'SENT');
    const call = calls.find(x => x.url === spec.url);
    assert.ok(call);
    assert.equal(call.method, 'POST');
    assert.equal(call.headers.get('content-type'), 'application/json');
    assert.deepEqual(Object.keys(call.body), ['text']);
    assert.match(call.body.text, /Divine SafetyOps connection test/);
  }
});

test('verification: Resend email delivery uses authenticated idempotent request and stores provider message id', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Email Verify Owner', organizationName: 'Email Verify Org', email: 'emailverify@example.com', password: 'SecurePassword123'
  }), env));
  const ownerCookie = cookieFrom(result.response), orgId = result.body.organizationId;
  env.NOTIFICATION_EMAIL_PROVIDER = 'RESEND';
  env.RESEND_API_KEY = 're_test_verification_key';
  env.NOTIFICATION_FROM_EMAIL = 'safety@example.test';
  env.NOTIFICATION_FROM_NAME = 'Safety Platform';
  const notificationId = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO notification_outbox (id,organization_id,channel,recipient_address,notification_type,dedupe_key,subject,body_text,body_html,status,max_attempts,next_attempt_at) VALUES (?,?, 'EMAIL', ?, 'VERIFY_EMAIL', ?, 'Verification message', 'Plain verification body', '<p>HTML verification body</p>', 'PENDING', 3, datetime('now'))`)
    .bind(notificationId, orgId, 'recipient@example.com', `verify:${notificationId}`).run();
  const originalFetch = globalThis.fetch;
  let outbound = null;
  globalThis.fetch = async (input, init = {}) => {
    outbound = { url:String(input), method:String(init.method || 'GET').toUpperCase(), headers:new Headers(init.headers || {}), body:JSON.parse(String(init.body || '{}')) };
    return new Response(JSON.stringify({ id:'resend-message-verify-1' }), { status:200, headers:{'content-type':'application/json'} });
  };
  try {
    result = await responseJson(await worker.fetch(jsonRequest('/api/notifications/run', 'POST', {}, ownerCookie, orgId), env));
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(result.response.status, 200);
  assert.equal(outbound.url, 'https://api.resend.com/emails');
  assert.equal(outbound.method, 'POST');
  assert.equal(outbound.headers.get('authorization'), 'Bearer re_test_verification_key');
  assert.equal(outbound.headers.get('idempotency-key'), notificationId);
  assert.equal(outbound.body.from, 'Safety Platform <safety@example.test>');
  assert.deepEqual(outbound.body.to, ['recipient@example.com']);
  assert.equal(outbound.body.subject, 'Verification message');
  const stored = await env.DB.prepare(`SELECT status,provider,provider_message_id,attempt_count FROM notification_outbox WHERE id=?`).bind(notificationId).first();
  assert.equal(stored.status, 'DELIVERED');
  assert.equal(stored.provider, 'RESEND');
  assert.equal(stored.provider_message_id, 'resend-message-verify-1');
  assert.equal(stored.attempt_count, 1);
});

test('verification: email webhook, SMS, and push notification adapters deliver configured payloads and persist provider ids', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Channel Verify Owner', organizationName: 'Channel Verify Org', email: 'channelverify@example.com', password: 'SecurePassword123'
  }), env));
  const ownerCookie = cookieFrom(result.response), orgId = result.body.organizationId;
  env.NOTIFICATION_EMAIL_PROVIDER = 'WEBHOOK';
  env.EMAIL_WEBHOOK_URL = 'https://notify.example.test/email';
  env.EMAIL_WEBHOOK_TOKEN = 'email-token';
  env.SMS_WEBHOOK_URL = 'https://notify.example.test/sms';
  env.SMS_WEBHOOK_TOKEN = 'sms-token';
  env.PUSH_WEBHOOK_URL = 'https://notify.example.test/push';
  env.PUSH_WEBHOOK_TOKEN = 'push-token';

  const ids = { EMAIL: crypto.randomUUID(), SMS: crypto.randomUUID(), PUSH: crypto.randomUUID() };
  for (const [channel, id] of Object.entries(ids)) {
    const recipient = channel === 'EMAIL' ? 'recipient@example.com' : channel === 'SMS' ? '+18165550123' : 'https://push.example.test/subscription/abc';
    await env.DB.prepare(`INSERT INTO notification_outbox (id,organization_id,channel,recipient_address,notification_type,dedupe_key,subject,body_text,body_html,status,max_attempts,next_attempt_at) VALUES (?,?,?,?, 'VERIFY_CHANNEL', ?, 'Safety verification', 'Channel verification body', '<p>Channel verification body</p>', 'PENDING', 3, datetime('now'))`)
      .bind(id, orgId, channel, recipient, `verify-channel:${id}`).run();
  }

  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, method:String(init.method || 'GET').toUpperCase(), headers:new Headers(init.headers || {}), body:JSON.parse(String(init.body || '{}')) });
    const providerId = url.endsWith('/email') ? 'email-webhook-id' : url.endsWith('/sms') ? 'sms-webhook-id' : 'push-webhook-id';
    return new Response(JSON.stringify({ id: providerId }), { status:200, headers:{'content-type':'application/json'} });
  };
  try {
    result = await responseJson(await worker.fetch(jsonRequest('/api/notifications/run', 'POST', {}, ownerCookie, orgId), env));
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(result.response.status, 200);
  assert.equal(calls.length, 3);
  const email = calls.find(x => x.url.endsWith('/email'));
  const sms = calls.find(x => x.url.endsWith('/sms'));
  const push = calls.find(x => x.url.endsWith('/push'));
  assert.deepEqual(email.body.channel, 'email');
  assert.equal(email.body.to, 'recipient@example.com');
  assert.equal(email.headers.get('authorization'), 'Bearer email-token');
  assert.deepEqual(sms.body, {
    channel:'sms', to:'+18165550123', text:'Channel verification body',
    metadata:{notificationId:ids.SMS, organizationId:orgId, type:'VERIFY_CHANNEL'}
  });
  assert.equal(sms.headers.get('authorization'), 'Bearer sms-token');
  assert.equal(push.body.channel, 'push');
  assert.equal(push.body.endpoint, 'https://push.example.test/subscription/abc');
  assert.equal(push.body.title, 'Safety verification');
  assert.equal(push.headers.get('authorization'), 'Bearer push-token');

  const stored = await env.DB.prepare(`SELECT id,status,provider,provider_message_id FROM notification_outbox WHERE organization_id=? AND id IN (?,?,?) ORDER BY channel`).bind(orgId, ids.EMAIL, ids.SMS, ids.PUSH).all();
  assert.equal(stored.results.length, 3);
  const byId = Object.fromEntries(stored.results.map(x => [x.id, x]));
  assert.equal(byId[ids.EMAIL].status, 'DELIVERED');
  assert.equal(byId[ids.EMAIL].provider, 'WEBHOOK');
  assert.equal(byId[ids.EMAIL].provider_message_id, 'email-webhook-id');
  assert.equal(byId[ids.SMS].provider, 'SMS_WEBHOOK');
  assert.equal(byId[ids.SMS].provider_message_id, 'sms-webhook-id');
  assert.equal(byId[ids.PUSH].provider, 'PUSH_WEBHOOK');
  assert.equal(byId[ids.PUSH].provider_message_id, 'push-webhook-id');
});

test('verification: OIDC callback validates a signed ID token, nonce, issuer and audience then creates a session', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'OIDC Callback Owner', organizationName:'OIDC Callback Verify', email:'callback-owner@example.com', password:'SecurePassword123'
  }),env));
  const ownerCookie=cookieFrom(result.response), orgId=result.body.organizationId;
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/sso','PUT',{
    provider:'OIDC',issuerUrl:'https://idp.callback.test',clientId:'callback-client',emailDomain:'example.com',scopes:'openid profile email',enabled:true
  },ownerCookie,orgId),env));
  assert.equal(result.response.status,200);

  const keys = await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const publicJwk = await crypto.subtle.exportKey('jwk',keys.publicKey); publicJwk.kid='verify-key-1'; publicJwk.alg='RS256'; publicJwk.use='sig';
  const b64u = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
  let nonce = '';
  env.INTEGRATION_FETCH=async(input,init={})=>{
    const url=String(input);
    if(url==='https://idp.callback.test/.well-known/openid-configuration') return new Response(JSON.stringify({issuer:'https://idp.callback.test',authorization_endpoint:'https://idp.callback.test/authorize',token_endpoint:'https://idp.callback.test/token',jwks_uri:'https://idp.callback.test/jwks'}),{status:200,headers:{'content-type':'application/json'}});
    if(url==='https://idp.callback.test/token') {
      const params=new URLSearchParams(String(init.body||''));
      assert.equal(params.get('grant_type'),'authorization_code');
      assert.equal(params.get('client_id'),'callback-client');
      assert.equal(params.get('code'),'verified-code');
      assert.ok((params.get('code_verifier')||'').length >= 43);
      const now=Math.floor(Date.now()/1000), header={alg:'RS256',typ:'JWT',kid:'verify-key-1'}, claims={iss:'https://idp.callback.test',aud:'callback-client',sub:'provider-subject-1',email:'callback-owner@example.com',email_verified:true,nonce,iat:now,exp:now+3600};
      const signingInput=`${b64u(header)}.${b64u(claims)}`;
      const signature=await crypto.subtle.sign({name:'RSASSA-PKCS1-v1_5'},keys.privateKey,new TextEncoder().encode(signingInput));
      return new Response(JSON.stringify({id_token:`${signingInput}.${Buffer.from(signature).toString('base64url')}`}),{status:200,headers:{'content-type':'application/json'}});
    }
    if(url==='https://idp.callback.test/jwks') return new Response(JSON.stringify({keys:[publicJwk]}),{status:200,headers:{'content-type':'application/json'}});
    return new Response(JSON.stringify({error:'unexpected URL'}),{status:500,headers:{'content-type':'application/json'}});
  };
  let response=await worker.fetch(jsonRequest('/api/auth/sso/start?email=callback-owner%40example.com','GET'),env);
  assert.equal(response.status,302);
  const authorization=new URL(response.headers.get('location')); nonce=authorization.searchParams.get('nonce');
  const state=authorization.searchParams.get('state'); assert.ok(nonce); assert.ok(state);
  response=await worker.fetch(jsonRequest(`/api/auth/sso/callback?state=${encodeURIComponent(state)}&code=verified-code`,'GET'),env);
  assert.equal(response.status,302);
  assert.equal(response.headers.get('location'),'http://local.test/?sso=success');
  const ssoCookie=cookieFrom(response); assert.ok(ssoCookie.startsWith('sp_session='));
  result=await responseJson(await worker.fetch(jsonRequest('/api/auth/me','GET',null,ssoCookie),env));
  assert.equal(result.response.status,200); assert.equal(result.body.authenticated,true);
  const identity=await env.DB.prepare(`SELECT issuer,subject,email FROM external_identities WHERE organization_id=?`).bind(orgId).first();
  assert.equal(identity.issuer,'https://idp.callback.test'); assert.equal(identity.subject,'provider-subject-1'); assert.equal(identity.email,'callback-owner@example.com');
  const remaining=await env.DB.prepare(`SELECT count(*) AS count FROM oidc_auth_states WHERE organization_id=?`).bind(orgId).first(); assert.equal(Number(remaining.count),0);
});

test('verification: OSHA ITA production branch sends Form 300A then final submission using documented endpoints', async () => {
  const env=await makeEnv();
  let result=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{name:'ITA Production Owner',organizationName:'ITA Production Verify',email:'itaprod@example.com',password:'SecurePassword123'}),env));
  const ownerCookie=cookieFrom(result.response),orgId=result.body.organizationId;
  result=await responseJson(await worker.fetch(jsonRequest('/api/facilities','POST',{name:'ITA Production Plant',city:'Kansas City',state:'MO'},ownerCookie,orgId),env));
  const facilityId=result.body.facility.id,year=new Date().getUTCFullYear()-1;
  result=await responseJson(await worker.fetch(jsonRequest('/api/incidents/osha-annual','PUT',{facilityId,year,annualAverageEmployees:40,totalHoursWorked:80000,certify:true,certificationTitle:'Owner'},ownerCookie,orgId),env));
  assert.equal(result.response.status,200);
  env.OSHA_ITA_PROD_TOKEN='ita-production-token';
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections','POST',{type:'OSHA_ITA',name:'OSHA ITA Production',status:'ACTIVE',secretBindingName:'OSHA_ITA_PROD_TOKEN',config:{}},ownerCookie,orgId),env));
  const connectionId=result.body.connection.id;
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/osha-ita/establishments','POST',{connectionId,facilityId,externalEstablishmentId:'7654321',environment:'PRODUCTION'},ownerCookie,orgId),env));
  assert.equal(result.response.status,200);
  const calls=[];
  env.INTEGRATION_FETCH=async(input,init={})=>{
    const call={url:String(input),headers:new Headers(init.headers||{}),body:JSON.parse(String(init.body||'{}'))}; calls.push(call);
    if(call.url==='https://www.osha.gov/oshaApi/v1/forms/form300A') return new Response(JSON.stringify({success:true,results:[{id:'form-prod-1',establishment_id:'7654321',errors:[]}]}),{status:200,headers:{'content-type':'application/json'}});
    if(call.url==='https://www.osha.gov/oshaApi/v1/submissions') return new Response(JSON.stringify({success:true,results:[{id:'submission-prod-1'}]}),{status:200,headers:{'content-type':'application/json'}});
    return new Response(JSON.stringify({success:false}),{status:404,headers:{'content-type':'application/json'}});
  };
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/osha-ita/submit','POST',{connectionId,facilityId,year,environment:'PRODUCTION',finalize:true,confirmation:'SUBMIT TO OSHA'},ownerCookie,orgId),env));
  assert.equal(result.response.status,200); assert.equal(result.body.submission.stage,'SUBMITTED'); assert.equal(result.body.submission.externalForm300AId,'form-prod-1'); assert.equal(result.body.submission.externalSubmissionId,'submission-prod-1');
  assert.deepEqual(calls.map(x=>x.url),['https://www.osha.gov/oshaApi/v1/forms/form300A','https://www.osha.gov/oshaApi/v1/submissions']);
  assert.ok(calls.every(x=>x.headers.get('authorization')==='Bearer ita-production-token'));
  assert.equal(calls[0].body.establishment.id,'7654321'); assert.equal(calls[1].body.establishment_id,'7654321'); assert.equal(calls[1].body.year_filing_for,String(year));
});

test('verification: remaining top-level website routes execute successfully through the real Worker router', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{
    name:'Route Verify Owner',organizationName:'Route Verify Manufacturing',email:'routeverify@example.com',password:'SecurePassword123'
  }),env));
  let cookie=cookieFrom(result.response), orgId=result.body.organizationId;
  assert.equal(result.response.status,201);

  let response=await worker.fetch(jsonRequest('/api/health','GET'),env);
  assert.equal(response.status,200);
  for (const path of ['/api/incidents','/api/people','/api/jsas','/api/members','/api/permits','/api/assistant/conversations']) {
    result=await responseJson(await worker.fetch(jsonRequest(path,'GET',null,cookie,orgId),env));
    assert.equal(result.response.status,200,`${path} should load`);
  }

  result=await responseJson(await worker.fetch(jsonRequest('/api/organization','PATCH',{name:'Route Verify Manufacturing Updated'},cookie,orgId),env));
  assert.equal(result.response.status,200);
  result=await responseJson(await worker.fetch(jsonRequest('/api/organization','GET',null,cookie,orgId),env));
  assert.equal(result.body.organization.name,'Route Verify Manufacturing Updated');

  result=await responseJson(await worker.fetch(jsonRequest('/api/compliance/generate','POST',{},cookie,orgId),env));
  assert.equal(result.response.status,200); assert.ok(Number.isInteger(result.body.created));
  result=await responseJson(await worker.fetch(jsonRequest('/api/inspections/generate','POST',{horizonDays:90},cookie,orgId),env));
  assert.equal(result.response.status,200); assert.ok(Number.isInteger(result.body.created));
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/cmms/sync','POST',{},cookie,orgId),env));
  assert.equal(result.response.status,200); assert.deepEqual(result.body.sync,{updated:0,failed:0});

  env.ROUTE_WEBHOOK = JSON.stringify({url:'https://example.test/route-webhook',secret:'route-secret'});
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections','POST',{type:'WEBHOOK',name:'Route Verify Webhook',status:'ACTIVE',secretBindingName:'ROUTE_WEBHOOK',config:{}},cookie,orgId),env));
  assert.equal(result.response.status,201); const connectionId=result.body.connection.id;
  result=await responseJson(await worker.fetch(jsonRequest('/api/integrations/outbox','POST',{connectionId,eventType:'verification.route',entityType:'TEST',entityId:'route-1',payload:{text:'route verification'}},cookie,orgId),env));
  assert.equal(result.response.status,201); assert.equal(result.body.event.status,'PENDING');

  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot','POST',{name:'Route verification pilot',startDate:'2026-10-02',targetEndDate:'2026-12-31',goals:['Verify route coverage']},cookie,orgId),env));
  assert.equal(result.response.status,201); const pilotId=result.body.pilot.id;
  result=await responseJson(await worker.fetch(jsonRequest('/api/pilot/triage','POST',{pilotId,itemType:'OTHER',priority:'MEDIUM',title:'Verify top-level triage route',detail:'Route-level verification item.'},cookie,orgId),env));
  assert.equal(result.response.status,201); assert.ok(result.body.triageId);

  result=await responseJson(await worker.fetch(jsonRequest('/api/auth/me','GET',null,cookie,orgId),env));
  const ownerUserId=result.body.user.id;
  result=await responseJson(await worker.fetch(jsonRequest('/api/training','GET',null,cookie,orgId),env));
  assert.ok(result.body.courses.length>0);
  result=await responseJson(await worker.fetch(jsonRequest('/api/training/assignments','POST',{employeeUserId:ownerUserId,courseId:result.body.courses[0].id,dueDate:'2026-12-31'},cookie,orgId),env));
  assert.equal(result.response.status,201); assert.ok(result.body.assignment.id);

  result=await responseJson(await worker.fetch(jsonRequest('/api/auth/change-password','POST',{currentPassword:'SecurePassword123',newPassword:'NewSecurePassword456'},cookie,orgId),env));
  assert.equal(result.response.status,200); cookie=cookieFrom(result.response); assert.ok(cookie.startsWith('sp_session='));
  result=await responseJson(await worker.fetch(jsonRequest('/api/auth/logout','POST',{},cookie,orgId),env));
  assert.equal(result.response.status,200); assert.match(result.response.headers.get('set-cookie')||'',/Max-Age=0/);
});

test('verification: MFA can be fully enabled and disabled with credential verification', async () => {
  const env=await makeEnv();
  const decodeBase32=(value)=>{const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',clean=String(value).toUpperCase().replace(/[^A-Z2-7]/g,'');let bits='';for(const ch of clean)bits+=alphabet.indexOf(ch).toString(2).padStart(5,'0');const out=[];for(let i=0;i+8<=bits.length;i+=8)out.push(parseInt(bits.slice(i,i+8),2));return new Uint8Array(out);};
  const totp=async(secret,step=Math.floor(Date.now()/30000))=>{const key=await crypto.subtle.importKey('raw',decodeBase32(secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);const counter=new Uint8Array(8);let n=BigInt(step);for(let i=7;i>=0;i--){counter[i]=Number(n&255n);n>>=8n;}const sig=new Uint8Array(await crypto.subtle.sign('HMAC',key,counter)),offset=sig[sig.length-1]&15,binary=((sig[offset]&127)<<24)|(sig[offset+1]<<16)|(sig[offset+2]<<8)|sig[offset+3];return String(binary%1000000).padStart(6,'0');};
  let result=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{name:'MFA Disable Verify',organizationName:'MFA Disable Verify Org',email:'mfadisable@example.com',password:'SecurePassword123'}),env));
  const cookie=cookieFrom(result.response),orgId=result.body.organizationId;
  result=await responseJson(await worker.fetch(jsonRequest('/api/security/mfa/setup','POST',{currentPassword:'SecurePassword123'},cookie,orgId),env));
  assert.equal(result.response.status,200); const secret=result.body.secret;
  result=await responseJson(await worker.fetch(jsonRequest('/api/security/mfa/enable','POST',{code:await totp(secret)},cookie,orgId),env));
  assert.equal(result.response.status,200); const recovery=result.body.recoveryCodes[0];
  result=await responseJson(await worker.fetch(jsonRequest('/api/security/mfa/disable','POST',{currentPassword:'SecurePassword123',code:recovery},cookie,orgId),env));
  assert.equal(result.response.status,200); assert.equal(result.body.ok,true);
  result=await responseJson(await worker.fetch(jsonRequest('/api/security/me','GET',null,cookie,orgId),env));
  assert.equal(result.body.mfa.enabled,false);
});

test('verification: every remaining dynamic API route is reachable through the Worker router', async () => {
  const env=await makeEnv();
  let result=await responseJson(await worker.fetch(jsonRequest('/api/auth/register','POST',{name:'Dynamic Route Owner',organizationName:'Dynamic Route Verify',email:'dynamicroutes@example.com',password:'SecurePassword123'}),env));
  const cookie=cookieFrom(result.response),orgId=result.body.organizationId;
  const id='verification-route-id';
  const cases=[
    ['PATCH',`/api/integrations/connections/${id}`,{}],['POST',`/api/integrations/outbox/${id}/retry`,{}],
    ['PATCH',`/api/pilot/operations/checklist/${id}`,{}],['PATCH',`/api/pilot/feedback-links/${id}`,{}],
    ['GET',`/api/environmental-evidence/${id}`,null],['PATCH',`/api/environmental/obligations/${id}`,{}],['PATCH',`/api/environmental/records/${id}`,{}],
    ['GET',`/api/contractor-documents/${id}`,null],['POST',`/api/contractors/workers/${id}/documents`,{}],['PATCH',`/api/contractors/workers/${id}`,{}],['GET',`/api/contractors/visitors/${id}`,null],
    ['PATCH',`/api/emergency/drill-schedules/${id}`,{}],['PATCH',`/api/emergency/plans/${id}`,{}],['PATCH',`/api/emergency/contacts/${id}`,{}],['PATCH',`/api/emergency/muster-points/${id}`,{}],['PUT',`/api/emergency/drills/${id}/participants`,{}],
    ['PATCH',`/api/jsas/steps/${id}`,{}],['DELETE',`/api/jsas/steps/${id}`,{}],['PUT',`/api/jsas/runs/${id}/workers`,{}],['GET',`/api/jsas/templates/${id}`,null],
    ['PATCH',`/api/documents/${id}`,{}],['PATCH',`/api/training/courses/${id}`,{}],['PATCH',`/api/training/requirements/${id}`,{}],['GET',`/api/training/certifications/${id}`,null],
    ['PATCH',`/api/compliance/requirements/${id}`,{}],['PATCH',`/api/facilities/${id}`,{}],['PATCH',`/api/members/${id}`,{}]
  ];
  for(const [method,path,body] of cases){
    const response=await worker.fetch(jsonRequest(path,method,body,cookie,orgId),env);
    const payload=await response.json().catch(()=>({}));
    assert.notEqual(payload.code,'API_NOT_FOUND',`${method} ${path} must be wired to a handler`);
    assert.notEqual(response.status,500,`${method} ${path} must fail safely, not crash`);
  }
});


test('free-tier KV evidence adapter stores and retrieves real attachment bytes through the Worker', async () => {
  const env = await makeEnv();
  delete env.EVIDENCE;
  env.EVIDENCE_KV = new KVMock();
  env.APP_ENV = 'production';
  env.PUBLIC_APP_URL = 'https://kv-test.workers.dev';

  let result = await responseJson(await worker.fetch(jsonRequest('/api/ready', 'GET'), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.checks.find((x) => x.key === 'evidence_storage').status, 'PASS');

  result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'KV Owner',
    organizationName: 'KV Test Manufacturing',
    email: 'kv-owner@example.com',
    password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const cookie = cookieFrom(result.response);
  const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/reports', 'POST', {
    reportType: 'NEAR_MISS',
    description: 'KV evidence adapter verification'
  }, cookie, orgId), env));
  assert.equal(result.response.status, 201);
  const reportId = result.body.report.id;

  const form = new FormData();
  const bytes = new Uint8Array([137,80,78,71,13,10,26,10,1,2,3,4]);
  form.append('file', new File([bytes], 'evidence.png', { type: 'image/png' }));
  result = await responseJson(await worker.fetch(formRequest(`/api/reports/${reportId}/attachments`, form, cookie, orgId), env));
  assert.equal(result.response.status, 201);
  const attachmentId = result.body.attachment.id;
  assert.ok(attachmentId);

  const download = await worker.fetch(jsonRequest(`/api/report-attachments/${attachmentId}`, 'GET', null, cookie, orgId), env);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'image/png');
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()), bytes);
});

test('public demo starts without account creation and is read-only', async () => {
  const env = await makeEnv();

  const registered = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Demo Owner',
    organizationName: 'Midwest Precision Manufacturing',
    email: 'public-demo-owner@example.com',
    password: 'SecurePassword123'
  }), env));
  assert.equal(registered.response.status, 201);

  const status = await responseJson(await worker.fetch(jsonRequest('/api/demo/status'), env));
  assert.equal(status.response.status, 200);
  assert.equal(status.body.available, true);
  assert.equal(status.body.mode, 'READ_ONLY');
  assert.equal(status.body.workspace, 'Midwest Precision Manufacturing');

  const started = await responseJson(await worker.fetch(jsonRequest('/api/demo/start', 'POST', {}), env));
  assert.equal(started.response.status, 200);
  assert.equal(started.body.mode, 'READ_ONLY');
  assert.equal(started.body.organizationId, registered.body.organizationId);

  const setCookie = started.response.headers.get('set-cookie') || '';
  const match = setCookie.match(/sp_session=([^;,\s]+)/);
  assert.ok(match, 'public demo start did not issue a session cookie');
  const demoCookie = `sp_session=${match[1]}; sp_demo=1`;

  const me = await responseJson(await worker.fetch(jsonRequest('/api/auth/me', 'GET', null, demoCookie), env));
  assert.equal(me.response.status, 200);
  assert.equal(me.body.authenticated, true);

  const dashboard = await responseJson(await worker.fetch(jsonRequest('/api/dashboard', 'GET', null, demoCookie, started.body.organizationId), env));
  assert.equal(dashboard.response.status, 200);

  const blocked = await responseJson(await worker.fetch(jsonRequest('/api/reports', 'POST', {
    reportType: 'UNSAFE_CONDITION',
    title: 'Demo mutation should be blocked',
    description: 'This should never be written from the public demo.'
  }, demoCookie, started.body.organizationId), env));
  assert.equal(blocked.response.status, 403);
  assert.equal(blocked.body.code, 'DEMO_READ_ONLY');
});

async function trainingProgramFixture() {
  const env = await makeEnv();
  const send = async (request) => responseJson(await worker.fetch(request, env));
  let result = await send(jsonRequest('/api/auth/register', 'POST', { name: 'Dana Trainer', organizationName: 'Quiz Manufacturing', email: 'dana@example.com', password: 'SecurePassword123' }));
  const orgId = result.body.organizationId;
  const manager = { cookie: cookieFrom(result.response) };
  const invite = async (email, name, role) => {
    let r = await send(jsonRequest('/api/invitations', 'POST', { ...nameParts(name), email, role, facilityScope: 'ALL', facilityIds: [] }, manager.cookie, orgId));
    r = await send(jsonRequest('/api/invitations/accept', 'POST', { token: new URL(r.body.inviteUrl).searchParams.get('invite'), name, password: 'EmployeePassword123' }));
    assert.equal(r.response.status, 200);
    const cookie = cookieFrom(r.response);
    return { cookie, id: (await send(jsonRequest('/api/auth/me', 'GET', null, cookie, orgId))).body.user.id };
  };
  const employee = await invite('sam@example.com', 'Sam Operator', 'EMPLOYEE');
  const coworker = await invite('lee@example.com', 'Lee Coworker', 'EMPLOYEE');
  const call = (who, path, method = 'GET', body = null) => send(jsonRequest(path, method, body, who.cookie, orgId));
  const upload = (who, path, fields, content = 'file-content') => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    form.set('file', new Blob([content], { type: 'application/pdf' }), 'loto.pdf');
    return send(formRequest(path, form, who.cookie, orgId));
  };
  const quizBody = (overrides = {}) => ({
    title: 'LOTO check', passingScore: 60, maxAttempts: 2,
    questions: [
      { type: 'SINGLE', prompt: 'First step?', options: ['Notify', 'Cut lock', 'Leave'], correct: [0], explanation: 'SECRET-WHY' },
      { type: 'MULTIPLE', prompt: 'Which need a lock?', options: ['Electrical', 'Hydraulic', 'Coffee'], correct: [0, 1] },
      { type: 'TRUE_FALSE', prompt: 'Tags alone are always enough.', correct: [1] }
    ], ...overrides
  });
  const createCourse = async (overrides = {}, quiz = quizBody()) => {
    const course = (await call(manager, '/api/training/courses', 'POST', { title: 'LOTO Authorized', deliveryType: 'ONLINE', ...overrides })).body.course;
    const material = (await upload(manager, `/api/training/courses/${course.id}/materials`, { title: 'LOTO Procedure', materialType: 'PROCEDURE', required: 'true' }, 'rev-1')).body.material;
    return { course, material, quizId: quiz ? await addQuiz(course.id, quiz) : null };
  };
  const addQuiz = async (courseId, quiz = quizBody()) => {
    const created = await call(manager, `/api/training/courses/${courseId}/quizzes`, 'POST', quiz);
    assert.equal(created.response.status, 201, JSON.stringify(created.body));
    const published = await call(manager, `/api/training/quizzes/${created.body.quiz.courseQuizId}/publish`, 'POST', {});
    assert.equal(published.response.status, 200, JSON.stringify(published.body));
    return created.body.quiz.courseQuizId;
  };
  const revise = (courseId, materialId, fields = {}, content = 'rev-2') => upload(manager, `/api/training/courses/${courseId}/materials`, { replacesMaterialId: materialId, ...fields }, content);
  const assign = async (courseId, who = employee) => (await call(manager, '/api/training/assignments', 'POST', { employeeUserId: who.id, courseId })).body.assignment;
  const review = async (who, assignmentId, material) => {
    for (const action of ['OPENED', 'REVIEWED']) {
      const r = await call(who, `/api/training/assignments/${assignmentId}/materials/${material.id}`, 'POST', { action, viewed: [[0, 1]], acknowledged: true, revisionId: material.revisionId });
      assert.equal(r.response.status, 200, JSON.stringify(r.body));
    }
  };
  const start = (who, assignmentId, quizId) => call(who, `/api/training/assignments/${assignmentId}/quizzes/${quizId}/attempts`, 'POST', {});
  const submit = (who, attemptId, answers) => call(who, `/api/training/quiz-attempts/${attemptId}/submit`, 'POST', { answers });
  const take = async (who, assignmentId, quizId, answers) => {
    const started = await start(who, assignmentId, quizId);
    assert.equal(started.response.status, 201, JSON.stringify(started.body));
    return submit(who, started.body.attempt.id, answers);
  };
  return { addQuiz, revise, env, orgId, manager, employee, coworker, call, upload, quizBody, createCourse, assign, review, start, submit, take };
}
const QUIZ_RIGHT = [[0], [0, 1], [1]];
const QUIZ_WRONG = [[1], [0, 1, 2], [0]];

test('training quizzes gate on material, grade on the server, and issue one timestamped certificate on completion', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse();
  const assignment = await t.assign(course.id);
  assert.equal(assignment.verificationRequired, false, 'a hand-made assignment on an auto-certify quiz course needs no separate verifier');
  assert.equal(assignment.progress.percent, 0);

  let r = await t.start(t.employee, assignment.id, quizId);
  assert.equal(r.body.code, 'TRAINING_STEP_LOCKED');
  r = await t.call(t.employee, `/api/training/assignments/${assignment.id}/materials/${material.id}`, 'POST', { action: 'REVIEWED', viewed: [[0, 1]], acknowledged: true, revisionId: material.revisionId });
  assert.equal(r.body.code, 'MATERIAL_NOT_OPENED');
  r = await t.call(t.manager, `/api/training/assignments/${assignment.id}/materials/${material.id}`, 'POST', { action: 'OPENED', revisionId: material.revisionId });
  assert.equal(r.response.status, 403, 'a manager cannot do the reading for an employee');
  await t.review(t.employee, assignment.id, material);
  r = await t.call(t.employee, `/api/training/assignments/${assignment.id}`);
  assert.equal(r.body.assignment.status, 'IN_PROGRESS', 'reviewing material starts the training');
  assert.equal(r.body.assignment.progress.percent, 33);
  assert.ok(r.body.path[0].reviewedAt);

  // Starting twice resumes the same attempt, and the key is never sent.
  r = await t.start(t.employee, assignment.id, quizId);
  assert.equal(r.response.status, 201);
  const attempt = r.body.attempt;
  assert.ok(!JSON.stringify(r.body).includes('correct":') && !JSON.stringify(r.body).includes('SECRET-WHY'));
  r = await t.call(t.employee, `/api/training/quiz-attempts/${attempt.id}`, 'PATCH', { answers: [[0]] });
  assert.equal(r.body.answered, 1);
  r = await t.start(t.employee, assignment.id, quizId);
  assert.equal(r.body.attempt.id, attempt.id);
  assert.deepEqual(r.body.attempt.answers, [[0], [], []]);

  assert.equal((await t.submit(t.coworker, attempt.id, QUIZ_RIGHT)).response.status, 404);
  assert.equal((await t.submit(t.manager, attempt.id, QUIZ_RIGHT)).response.status, 404);
  assert.equal((await t.submit(t.employee, attempt.id, [[0], [0, 1]])).body.code, 'QUIZ_UNANSWERED');

  r = await t.submit(t.employee, attempt.id, QUIZ_WRONG);
  assert.equal(r.body.attempt.score, 0);
  assert.equal(r.body.attempt.passed, false);
  assert.ok(!JSON.stringify(r.body).includes('SECRET-WHY') && r.body.attempt.questions.length === 0, 'a failed attempt is just its score');
  assert.deepEqual((await t.call(t.employee, `/api/training/assignments/${assignment.id}`)).body.quizAttempts, [], 'and is not offered to look at either');
  assert.equal((await t.submit(t.employee, attempt.id, QUIZ_RIGHT)).body.code, 'QUIZ_ALREADY_SUBMITTED');

  // Neither the score nor completion can be claimed by hand.
  r = await t.call(t.employee, `/api/training/assignments/${assignment.id}`, 'PATCH', { score: 100 });
  assert.equal(r.body.code, 'SCORE_SET_BY_QUIZ');
  r = await t.call(t.employee, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'COMPLETED', acknowledgmentText: 'Done' });
  assert.equal(r.body.code, 'QUIZ_PASS_REQUIRED');
  r = await t.call(t.manager, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'COMPLETED', acknowledgmentText: 'Done' });
  assert.equal(r.body.code, 'QUIZ_PASS_REQUIRED');

  r = await t.take(t.employee, assignment.id, quizId, [[0], [0, 1], [0]]); // 2 of 3 = 66%
  assert.equal(r.body.attempt.score, 66);
  assert.equal(r.body.attempt.passed, true);
  assert.deepEqual(r.body.attempt.questions[2].correct, [1], 'the key is shown once passed');
  assert.equal(r.body.assignment.status, 'IN_PROGRESS', 'still waiting for the acknowledgment');
  assert.equal((await t.start(t.employee, assignment.id, quizId)).body.code, 'QUIZ_ALREADY_PASSED');

  const before = Date.now();
  r = await t.call(t.employee, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'COMPLETED', acknowledgmentText: 'I understand.' });
  assert.equal(r.body.assignment.status, 'VERIFIED');
  assert.equal(r.body.assignment.score, 66);
  assert.equal(r.body.assignment.verifiedByName, null, 'nobody is recorded as having verified their own training');
  const certificateId = r.body.assignment.certificateId;
  r = await t.call(t.employee, `/api/training/certifications/${certificateId}`);
  const certificate = r.body.certification;
  assert.match(certificate.credentialNumber, /^TC-\d{8}-[A-Z2-9]{8}$/);
  assert.match(certificate.issuedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.ok(Date.parse(certificate.issuedAt) >= before && Date.parse(certificate.issuedAt) <= Date.now());
  assert.equal(certificate.issuer, 'Quiz Manufacturing');
  assert.equal(certificate.details.employeeName, 'Sam Operator');
  assert.equal(certificate.details.verification.method, 'QUIZ');
  assert.equal(certificate.details.quizzes[0].attemptNumber, 2);
  assert.equal(certificate.details.materials[0].revisionNumber, 1);
  assert.equal(certificate.details.completedAt, certificate.issuedAt, 'completing and certifying happen together when approval is automatic');
  assert.equal((await t.call(t.coworker, `/api/training/certifications/${certificateId}`)).response.status, 404);

  const count = await t.env.DB.prepare('SELECT COUNT(*) AS n FROM employee_certifications WHERE training_assignment_id=?').bind(assignment.id).first();
  assert.equal(count.n, 1);
  const events = (await t.call(t.manager, `/api/training/assignments/${assignment.id}`)).body.events.map((e) => e.eventType);
  for (const type of ['training.material_reviewed', 'training.quiz_failed', 'training.quiz_passed', 'training.certificate_issued']) assert.ok(events.includes(type), type);

  r = await t.call(t.manager, '/api/training');
  const progress = r.body.courseProgress.find((p) => p.courseId === course.id);
  assert.deepEqual([progress.assigned, progress.verified, progress.quizAttempts, progress.quizPasses, progress.averageQuizScore], [1, 1, 2, 1, 33]);
});

test('a passing quiz finishes training by itself when no acknowledgment is needed, within the D1 Free query ceiling', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse({ acknowledgmentRequired: false });
  const assignment = await t.assign(course.id);
  await t.review(t.employee, assignment.id, material);
  const attempt = (await t.start(t.employee, assignment.id, quizId)).body.attempt;
  const realDb = t.env.DB;
  const queries = countD1Queries(t.env);
  const r = await t.submit(t.employee, attempt.id, QUIZ_RIGHT);
  t.env.DB = realDb;
  assert.equal(r.body.assignment.status, 'VERIFIED');
  assert.ok(r.body.assignment.certificateId);
  assert.ok(queries() < 45, `quiz submission used ${queries()} queries`);
});

test('courses set to require a verifier hold the certificate until a different person verifies', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse({ autoVerifyQuiz: false });
  const assignment = await t.assign(course.id);
  await t.review(t.employee, assignment.id, material);
  await t.take(t.employee, assignment.id, quizId, QUIZ_RIGHT);
  let r = await t.call(t.employee, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'COMPLETED', acknowledgmentText: 'I understand.' });
  assert.equal(r.body.assignment.status, 'COMPLETED');
  assert.equal(r.body.assignment.certificateId, null);

  // A newer revision uploaded while waiting must not rewrite what this person was trained on.
  const completedAt = r.body.assignment.completedAt;
  r = await t.revise(course.id, material.id, { changeSummary: 'New isolation points' });
  assert.equal(r.response.status, 201);
  r = await t.call(t.manager, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'VERIFIED' });
  assert.equal(r.body.assignment.status, 'VERIFIED');
  const certificate = (await t.call(t.manager, `/api/training/certifications/${r.body.assignment.certificateId}`)).body.certification;
  assert.deepEqual([certificate.details.verification.method, certificate.details.verification.verifiedByName], ['VERIFIER', 'Dana Trainer']);
  assert.equal(certificate.details.materials[0].revisionNumber, 1);
  assert.equal(certificate.details.completedAt, completedAt, 'completion keeps the time the employee finished');
  assert.ok(certificate.issuedAt > completedAt, 'the certificate carries its own, later time');
});

test('hand-assigned training without a quiz waits for a separate verifier, and certificates can be switched off per course', async () => {
  const t = await trainingProgramFixture();
  const { course } = await t.createCourse({ certificateEnabled: false }, null);
  const assignment = await t.assign(course.id);
  assert.equal(assignment.verificationRequired, true);
  let r = await t.call(t.employee, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'COMPLETED', acknowledgmentText: 'I understand.' });
  assert.equal(r.body.assignment.status, 'COMPLETED', 'an employee cannot verify themselves by completing');
  r = await t.call(t.manager, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'VERIFIED' });
  assert.equal(r.body.assignment.status, 'VERIFIED');
  assert.equal(r.body.assignment.certificateId, null);
});

test('a training that repeats sets the certificate expiration, and waits for a person when told to', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse();
  let r = await t.call(t.manager, `/api/training/courses/${course.id}`, 'PATCH', { assignMode: 'EVERYONE', recurrenceMonths: 12, autoVerifyQuiz: false });
  assert.equal(r.response.status, 200);
  const assignment = (await t.call(t.employee, '/api/training')).body.assignments[0];
  await t.review(t.employee, assignment.id, material);
  await t.take(t.employee, assignment.id, quizId, QUIZ_RIGHT);
  r = await t.call(t.employee, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'COMPLETED', acknowledgmentText: 'I understand.' });
  assert.equal(r.body.assignment.status, 'COMPLETED');
  r = await t.call(t.manager, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'VERIFIED' });
  const certificate = (await t.call(t.manager, `/api/training/certifications/${r.body.assignment.certificateId}`)).body.certification;
  assert.equal(certificate.expirationDate, r.body.assignment.expiresAt, 'the certificate expires with the repeat interval');
  assert.equal(certificate.renewalTaskId, null, 'renewal comes from the training, not a duplicate task');
});

test('revisions number themselves, keep every file, and only ask for retraining when the manager says so', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse();
  const finish = async (who, assignmentId, current) => {
    await t.review(who, assignmentId, current);
    await t.take(who, assignmentId, quizId, QUIZ_RIGHT);
    return (await t.call(who, `/api/training/assignments/${assignmentId}`, 'PATCH', { status: 'COMPLETED', acknowledgmentText: 'I understand.' })).body.assignment;
  };
  const sam = await t.assign(course.id);
  await finish(t.employee, sam.id, material);
  const lee = await t.assign(course.id, t.coworker);
  await t.review(t.coworker, lee.id, material);

  // Unchecked: a small fix. Nobody already trained has to redo anything; people who have not finished get the new revision only.
  let r = await t.revise(course.id, material.id, { changeSummary: 'Fixed a typo' });
  assert.deepEqual([r.response.status, r.body.material.id, r.body.material.revisionNumber, r.body.reassigned], [201, material.id, 2, 0]);
  r = await t.call(t.coworker, `/api/training/assignments/${lee.id}`);
  assert.deepEqual([r.body.path.filter((p) => p.kind === 'MATERIAL').length, r.body.path[0].revisionNumber, r.body.path[0].done, r.body.path[1].unlocked], [1, 2, false, false]);
  r = await t.call(t.manager, `/api/training/courses/${course.id}`);
  assert.deepEqual([r.body.needsRetraining.length, r.body.trainedCount], [0, 1]);

  // Ticked: everyone already trained is reassigned, and people partway through must read the new revision.
  assert.equal((await t.revise(course.id, material.id, { requireRetraining: 'true', retrainBy: '2020-01-01' })).body.code, 'INVALID_DUE_DATE');
  r = await t.revise(course.id, material.id, { changeSummary: 'Added press brake', requireRetraining: 'true', retrainBy: '2099-02-01' }, 'rev-3');
  assert.deepEqual([r.body.material.revisionNumber, r.body.reassigned], [3, 1]);
  const revised = r.body.material;
  r = await t.call(t.employee, '/api/training');
  const [redo, original] = ['ASSIGNED', 'VERIFIED'].map((status) => r.body.assignments.find((a) => a.status === status));
  assert.deepEqual([redo.courseId, redo.dueDate, redo.sourceAssignmentId], [course.id, '2099-02-01', sam.id]);
  assert.equal(original.retrainingRequired, true);
  const reminders = await t.env.DB.prepare('SELECT COUNT(*) AS n FROM task_reminders WHERE task_id=?').bind(redo.taskId).first();
  assert.equal(reminders.n, 3, 'reassigned training gets the same reminders as any other');
  r = await t.call(t.coworker, `/api/training/assignments/${lee.id}`);
  assert.deepEqual([r.body.path[0].done, r.body.path[1].unlocked], [false, false]);
  assert.equal((await t.call(t.manager, `/api/training/courses/${course.id}`)).body.needsRetraining[0].employeeName, 'Sam Operator');

  const done = await finish(t.employee, redo.id, revised);
  assert.equal(done.completedWith.materials[0].revisionNumber, 3);
  assert.equal((await t.call(t.manager, `/api/training/courses/${course.id}`)).body.needsRetraining.length, 0);
  r = await t.call(t.manager, '/api/training');
  assert.ok(!r.body.assignments.some((a) => a.retrainingRequired), 'the older record stops being flagged once retraining is done');
  assert.equal((await t.call(t.employee, `/api/training/assignments/${sam.id}`)).body.assignment.retrainingRequired, false);

  r = await t.call(t.manager, `/api/training/courses/${course.id}`);
  const revisions = r.body.course.materials[0].revisions;
  assert.deepEqual(revisions.map((x) => [x.revisionNumber, x.retrainingRequired, Boolean(x.supersededAt)]), [[3, true, false], [2, false, true], [1, false, true]]);
  const download = async (url) => (await worker.fetch(jsonRequest(url, 'GET', null, t.employee.cookie, t.orgId), t.env)).text();
  assert.deepEqual([await download(revisions[2].url), await download(material.url)], ['rev-1', 'rev-3'], 'the first file is still retrievable');
  assert.equal((await t.call(t.employee, `/api/training/courses/${course.id}`)).response.status, 403, 'answer keys are manager-only');
  assert.equal((await t.upload(t.employee, `/api/training/courses/${course.id}/materials`, { replacesMaterialId: material.id })).response.status, 403);
});

test('a program is one ordered path: each file and quiz unlocks the next, and order can be changed', async () => {
  const t = await trainingProgramFixture();
  const { course, material: doc1, quizId: check1 } = await t.createCourse({}, t.quizBody({ title: 'Check 1' }));
  const doc2 = (await t.upload(t.manager, `/api/training/courses/${course.id}/materials`, { title: 'Doc 2', required: 'true' })).body.material;
  const extra = (await t.upload(t.manager, `/api/training/courses/${course.id}/materials`, { title: 'Optional reading' })).body.material;
  const final = await t.addQuiz(course.id, t.quizBody({ title: 'Final', questions: [{ type: 'TRUE_FALSE', prompt: 'Ready?', correct: [0] }] }));
  const assignment = await t.assign(course.id);
  const path = async () => (await t.call(t.employee, `/api/training/assignments/${assignment.id}`)).body.path;
  assert.deepEqual((await path()).map((p) => [p.title, p.step, p.unlocked]), [['LOTO Procedure', true, true], ['Check 1', true, false], ['Doc 2', true, false], ['Optional reading', false, false], ['Final', true, false]]);
  assert.equal((await path())[2].url, null, 'a locked file is not linked');

  let r = await t.call(t.employee, `/api/training/assignments/${assignment.id}/materials/${doc2.id}`, 'POST', { action: 'OPENED', revisionId: doc2.revisionId });
  assert.equal(r.body.code, 'TRAINING_STEP_LOCKED');
  await t.review(t.employee, assignment.id, doc1);
  assert.equal((await t.start(t.employee, assignment.id, final)).body.code, 'TRAINING_STEP_LOCKED');
  assert.equal((await t.call(t.employee, '/api/training')).body.assignments[0].nextStep.title, 'Check 1');
  await t.take(t.employee, assignment.id, check1, QUIZ_RIGHT);
  assert.ok((await path())[2].url);
  r = await t.call(t.employee, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'COMPLETED', acknowledgmentText: 'Done' });
  assert.equal(r.body.code, 'MATERIALS_NOT_REVIEWED');
  await t.review(t.employee, assignment.id, doc2);
  r = await t.call(t.employee, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'COMPLETED', acknowledgmentText: 'Done' });
  assert.equal(r.body.code, 'QUIZ_PASS_REQUIRED', 'passing the first quiz is not enough');
  await t.take(t.employee, assignment.id, final, [[0]]);
  r = await t.call(t.employee, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'COMPLETED', acknowledgmentText: 'Done' });
  assert.equal(r.body.assignment.status, 'VERIFIED');
  assert.deepEqual(r.body.assignment.completedWith.quizzes.map((q) => q.title), ['Check 1', 'Final']);

  // Reorder: Final first, everything else after.
  const order = [['QUIZ', final], ['MATERIAL', doc2.id], ['MATERIAL', doc1.id], ['QUIZ', check1], ['MATERIAL', extra.id]].map(([kind, id]) => ({ kind, id }));
  const put = (items) => t.call(t.manager, `/api/training/courses/${course.id}/content-order`, 'PUT', { items });
  assert.equal((await put(order.slice(1))).body.code, 'CONTENT_CHANGED');
  assert.equal((await put([...order.slice(1), order[1]])).body.code, 'CONTENT_CHANGED');
  assert.equal((await put(order)).response.status, 200);
  const second = await t.assign(course.id, t.coworker);
  r = await t.call(t.coworker, `/api/training/assignments/${second.id}`);
  assert.deepEqual(r.body.path.map((p) => p.id), order.map((o) => o.id));

  // Making a file optional or removing it takes it out of the way; its record survives.
  r = await t.call(t.manager, `/api/training/materials/${doc2.id}`, 'PATCH', { required: false, title: 'Doc 2 (reference)' });
  assert.deepEqual([r.body.material.required, r.body.material.title], [false, 'Doc 2 (reference)']);
  assert.equal((await t.call(t.manager, `/api/training/materials/${doc2.id}`, 'DELETE')).response.status, 200);
  r = await t.call(t.coworker, `/api/training/assignments/${second.id}`);
  assert.ok(!r.body.path.some((p) => p.id === doc2.id));
  assert.equal((await worker.fetch(jsonRequest(doc2.url, 'GET', null, t.employee.cookie, t.orgId), t.env)).status, 200);
});

test('videos upload in parts, stream by range, and abandoned uploads are cleaned up', async () => {
  const t = await trainingProgramFixture();
  const { course } = await t.createCourse({}, null);
  const PART = 8 * 1024 * 1024;
  const video = new Uint8Array(PART + 1000).map((_, i) => (i * 7) % 251);
  const begin = (body) => t.call(t.manager, `/api/training/courses/${course.id}/uploads`, 'POST', { fileName: 'press brake.mp4', contentType: 'video/mp4', sizeBytes: video.length, ...body });
  assert.equal((await begin({ contentType: 'video/x-msvideo' })).body.code, 'INVALID_FILE_TYPE');
  assert.equal((await begin({ sizeBytes: 251 * 1024 * 1024 })).body.code, 'FILE_TOO_LARGE');
  let r = await begin();
  const { id, partCount, partSize } = r.body.upload;
  assert.deepEqual([partCount, partSize], [2, PART]);
  const part = (n, bytes, who = t.manager) => worker.fetch(new Request(`http://local.test/api/training/uploads/${id}/parts/${n}`, { method: 'PUT', body: bytes, headers: { origin: 'http://local.test', cookie: who.cookie, 'x-organization-id': t.orgId } }), t.env);
  const post = (form) => worker.fetch(formRequest(`/api/training/courses/${course.id}/materials`, form, t.manager.cookie, t.orgId), t.env);
  const saveUpload = async () => { const form = new FormData(); form.set('uploadId', id); form.set('title', 'Press brake video'); form.set('required', 'true'); return responseJson(await post(form)); };
  assert.equal((await part(1, video.slice(0, PART))).status, 200);
  assert.equal((await part(2, video.slice(PART, PART + 10))).status, 400, 'a truncated part is refused');
  assert.equal((await saveUpload()).body.code, 'UPLOAD_INCOMPLETE');
  assert.equal((await part(2, video.slice(PART), t.employee)).status, 403);
  assert.equal((await part(2, video.slice(PART))).status, 200);
  r = await saveUpload();
  assert.equal(r.response.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.material.isVideo, true);
  const get = (range, url = r.body.material.url) => { const req = jsonRequest(url, 'GET', null, t.employee.cookie, t.orgId); if (range) req.headers.set('range', range); return worker.fetch(req, t.env); };
  const bytes = async (response) => new Uint8Array(await response.arrayBuffer());
  assert.deepEqual(await bytes(await get()), video, 'a full download joins the parts');
  let ranged = await get('bytes=0-');
  assert.deepEqual([ranged.status, ranged.headers.get('content-range')], [206, `bytes 0-${PART - 1}/${video.length}`]);
  ranged = await get(`bytes=${PART - 5}-${PART + 5}`);
  assert.deepEqual(await bytes(ranged), video.slice(PART - 5, PART), 'a range stops at a part boundary and says so');
  assert.deepEqual(await bytes(await get(`bytes=${PART}-${PART + 5}`)), video.slice(PART, PART + 6));
  assert.deepEqual(await bytes(await get('bytes=-4')), video.slice(-4));
  assert.equal((await get('bytes=99999999-')).status, 416);
  const url = new URL(`http://local.test${r.body.material.url}`);
  url.searchParams.set('org', t.orgId);
  assert.equal((await worker.fetch(new Request(url, { headers: { cookie: t.employee.cookie } }), t.env)).status, 200, 'players can name the organization in the URL');

  const stale = (await begin()).body.upload;
  await t.env.DB.prepare('UPDATE training_uploads SET created_at=? WHERE id=?').bind('2020-01-01T00:00:00.000Z', stale.id).run();
  await worker.scheduled({}, t.env, null);
  assert.equal((await t.env.DB.prepare('SELECT COUNT(*) AS n FROM training_uploads').first()).n, 0);
  assert.deepEqual(await bytes(await get('bytes=0-3')), video.slice(0, 4), 'saved videos are untouched by the clean-up');
});

test('training titles are unique and categories, job types, and equipment come from lists managed in Settings', async () => {
  const t = await trainingProgramFixture();
  const { course } = await t.createCourse({}, null);
  const create = (body) => t.call(t.manager, '/api/training/courses', 'POST', body);
  assert.equal((await create({ title: '  loto AUTHORIZED ' })).body.code, 'TRAINING_TITLE_TAKEN');
  const other = (await create({ title: 'Ladder Safety' })).body.course;
  assert.equal(other.category, 'Safety');
  assert.equal((await t.call(t.manager, `/api/training/courses/${other.id}`, 'PATCH', { title: 'LOTO Authorized' })).body.code, 'TRAINING_TITLE_TAKEN');
  assert.equal((await t.call(t.manager, `/api/training/courses/${other.id}`, 'PATCH', { title: 'Ladder safety' })).response.status, 200, 'a course can change the case of its own title');

  assert.equal((await create({ title: 'New one', category: 'Made up' })).body.code, 'INVALID_TRAINING_CATEGORY');
  const add = (type, name, more = {}) => t.call(t.manager, '/api/training/lists', 'POST', { type, name, ...more });
  const category = (await add('CATEGORY', 'Welding')).body.item;
  assert.equal((await add('CATEGORY', 'welding')).body.code, 'LIST_NAME_TAKEN');
  assert.equal((await create({ title: 'New one', category: 'welding' })).body.course.category, 'Welding');
  const edit = (id, body) => t.call(t.manager, `/api/training/lists/${id}`, 'PATCH', body);
  await edit(category.id, { name: 'Hot work' });
  let r = await t.call(t.manager, '/api/training');
  assert.equal(r.body.courses.find((c) => c.title === 'New one').category, 'Hot work', 'renaming follows through');
  assert.equal((await t.call(t.manager, `/api/training/lists/${category.id}`, 'DELETE')).body.code, 'LIST_ITEM_IN_USE');

  const equipment = (await add('EQUIPMENT', 'Press brake', { users: [{ jobTitle: 'Press operator' }] })).body.item;
  r = await t.call(t.manager, '/api/training/lists');
  const job = r.body.lists.find((l) => l.type === 'JOB_TYPE');
  assert.deepEqual([job.name, job.usedBy, equipment.users], ['Press operator', ['1 equipment'], [{ departmentId: null, jobTypeId: job.id }]], 'a job type named on equipment joins the list and is linked');
  await edit(equipment.id, { name: 'Brake press' });
  assert.deepEqual((await t.call(t.manager, '/api/training/lists')).body.lists.find((l) => l.id === equipment.id).users, equipment.users, 'a rename keeps every link');
  await t.call(t.manager, '/api/training/requirements', 'POST', { courseId: course.id, equipmentIds: [equipment.id] });
  await t.call(t.manager, '/api/training/requirements', 'POST', { courseId: course.id, jobTypeIds: [job.id] });
  assert.equal((await t.call(t.manager, `/api/training/lists/${equipment.id}`, 'DELETE')).body.code, 'LIST_ITEM_IN_USE');
  const deleteInUse = async (table, id) => { try { await t.env.DB.prepare(`DELETE FROM ${table} WHERE id=?`).bind(id).run(); return 'deleted'; } catch (err) { return String(err.message); } };
  assert.match(await deleteInUse('training_equipment', equipment.id), /FOREIGN KEY/, 'the database itself refuses to orphan a link');
  assert.match(await deleteInUse('training_categories', category.id), /FOREIGN KEY/);
  assert.equal((await t.call(t.manager, `/api/training/lists/${job.id}`, 'DELETE')).body.code, 'LIST_ITEM_IN_USE');
  const groups = (await t.call(t.manager, '/api/training')).body.requirements;
  assert.equal((await t.call(t.manager, '/api/training/requirements', 'POST', { courseId: course.id, facilityIds: [] })).body.code, 'EMPTY_TRAINING_GROUP', 'a group that names nobody is refused, not read as everyone');
  await t.call(t.manager, '/api/training/requirements', 'POST', { courseId: course.id, requiredRoles: ['EMPLOYEE'] });
  for (const g of groups) assert.equal((await t.call(t.manager, `/api/training/requirements/${g.id}`, 'DELETE')).response.status, 200);
  assert.equal((await t.call(t.manager, `/api/training/lists/${equipment.id}`, 'DELETE')).response.status, 200);
  assert.equal((await t.call(t.manager, `/api/training/lists/${job.id}`, 'DELETE')).response.status, 200);
  assert.equal((await t.call(t.employee, '/api/training/lists')).response.status, 403);
  assert.equal((await t.call(t.employee, '/api/training/lists', 'POST', { type: 'CATEGORY', name: 'X' })).response.status, 403);
  assert.ok(course.id);
});

async function rosterFixture() {
  const t = await trainingProgramFixture();
  const facility = async (name) => (await t.call(t.manager, '/api/facilities', 'POST', { name, city: 'X', state: 'MO' })).body.facility.id;
  const item = async (type, name, more = {}) => (await t.call(t.manager, '/api/training/lists', 'POST', { type, name, ...more })).body.item;
  const [north, south] = [await facility('North'), await facility('South')];
  const [operator, clerk] = [await item('JOB_TYPE', 'Press operator'), await item('JOB_TYPE', 'Clerk')];
  const press = (await item('EQUIPMENT', 'Press brake', { users: [{ jobTypeId: operator.id }] })).id;
  const setProfile = (who, body) => t.call(t.manager, `/api/training/profiles/${who.id}`, 'PATCH', body);
  await setProfile(t.employee, { jobTypeId: operator.id, primaryFacilityId: north });
  await setProfile(t.coworker, { jobTypeId: clerk.id, primaryFacilityId: south });
  const group = (courseId, body = {}) => t.call(t.manager, '/api/training/requirements', 'POST', { courseId, ...body });
  const patch = (courseId, body) => t.call(t.manager, `/api/training/courses/${courseId}`, 'PATCH', body);
  const held = async (who) => (await t.call(who, '/api/training')).body.assignments;
  return { ...t, item, north, south, operator, clerk, press, setProfile, group, patch, held };
}

test('training goes to everyone only when someone says so, and only once it is active', async () => {
  const t = await rosterFixture();
  let r = await t.call(t.manager, '/api/training/courses', 'POST', { title: 'Site orientation', assignMode: 'AUTO', active: false });
  const course = r.body.course;
  assert.deepEqual([r.body.assigned, course.assignMode, course.active], [0, 'AUTO', false], 'an unfinished training reaches nobody');
  r = await t.call(t.manager, `/api/training/courses/${course.id}`);
  assert.deepEqual([r.body.requiredCount, r.body.everyoneCount], [0, 3], 'nobody has been chosen yet');
  assert.equal(course.draft, true);
  // Turning it on without saying who it is for used to mean the whole company. Now it reaches nobody until somebody is chosen.
  r = await t.patch(course.id, { active: true });
  assert.deepEqual([r.body.course.active, r.body.course.draft, r.body.assigned], [true, false, 0]);
  assert.equal((await t.call(t.manager, '/api/training/courses', 'POST', { title: 'Unsaid', assignMode: 'AUTO' })).body.assigned, 0);
  await worker.scheduled({}, t.env, null);
  assert.equal((await t.env.DB.prepare('SELECT COUNT(*) AS n FROM training_assignments').first()).n, 0);
  // Training with nothing in it is not handed out. The first file is what people were waiting for.
  r = await t.patch(course.id, { active: true, assignMode: 'EVERYONE' });
  assert.deepEqual([r.body.assigned, r.body.course.assignMode], [0, 'EVERYONE']);
  r = await t.upload(t.manager, `/api/training/courses/${course.id}/materials`, { title: 'Welcome', materialType: 'TRAINING_DOCUMENT', required: 'true' });
  assert.deepEqual([r.response.status, r.body.assigned], [201, 3], 'manager, employee and coworker');
  assert.equal((await t.patch(course.id, { active: false })).body.course.draft, false, 'switched off is not a draft');
  await t.patch(course.id, { active: true });
  assert.equal((await t.held(t.employee))[0].source, 'AUTOMATIC');
  assert.equal((await t.patch(course.id, { active: true })).body.assigned, 0, 'saving again does not assign twice');

  // Hand-assigned trainings stay that way until someone says otherwise.
  const manual = (await t.createCourse({ title: 'Crane signals' }, null)).course;
  assert.equal(manual.assignMode, 'MANUAL');
  await worker.scheduled({}, t.env, null);
  assert.equal((await t.held(t.employee)).length, 1);
  assert.equal((await t.group(manual.id)).body.code, 'EMPTY_TRAINING_GROUP');
  assert.equal((await t.held(t.employee)).length, 1);
  const preview = (await t.call(t.manager, '/api/training/requirements/preview', 'POST', { courseId: manual.id, facilityIds: [t.north] })).body;
  assert.deepEqual([preview.people.map((p) => p.name), preview.unset.location], [['Sam Operator'], 1], 'someone with no location set is reported, not silently skipped');
});

test('training is required by job type, location, and the equipment a job type uses', async () => {
  const t = await rosterFixture();
  const { course } = await t.createCourse({}, null);
  const names = async (body) => (await t.call(t.manager, '/api/training/requirements/preview', 'POST', { courseId: course.id, ...body })).body.people.map((p) => p.name);
  assert.deepEqual(await names({ jobTypeIds: [t.operator.id] }), ['Sam Operator']);
  assert.deepEqual(await names({ jobTypeIds: [t.operator.id, t.clerk.id] }), ['Lee Coworker', 'Sam Operator']);
  assert.equal((await names({ facilityIds: [t.south] })).includes('Sam Operator'), false, 'location means where the person works');
  assert.deepEqual(await names({ equipmentIds: [t.press] }), ['Sam Operator'], 'equipment comes from the job type');
  assert.deepEqual(await names({ jobTypeIds: [t.operator.id], facilityIds: [t.south] }), []);
  assert.equal((await t.held(t.manager)).length, 0, 'previewing assigns nobody');
  assert.equal((await t.group(course.id, { jobTypeIds: ['nope'] })).body.code, 'INVALID_LIST_ENTRY');

  let r = await t.group(course.id, { equipmentIds: [t.press] });
  assert.deepEqual([r.body.assigned, r.body.requirement.equipmentIds], [1, [t.press]]);
  const second = (await t.group(course.id, { facilityIds: [t.north] })).body;
  assert.equal(second.assigned, 0, 'matching two groups is still one assignment');
  // Letting another job type use the equipment, or moving someone into the job, assigns too.
  assert.equal((await t.call(t.manager, `/api/training/lists/${t.press}`, 'PATCH', { users: [{ jobTypeId: t.operator.id }, { jobTypeId: t.clerk.id }] })).body.assigned, 1);
  assert.equal((await t.held(t.coworker)).length, 1);
  assert.equal((await t.call(t.manager, `/api/training/requirements/${second.requirement.id}`, 'DELETE')).response.status, 200);
  assert.equal((await t.call(t.manager, `/api/training/requirements/${r.body.requirement.id}`, 'DELETE')).body.code, 'LAST_TRAINING_GROUP');

  // Training already done by hand counts, and repeats for whoever holds it.
  const ladder = (await t.createCourse({ title: 'Ladders' }, null)).course;
  const manual = await t.assign(ladder.id);
  await t.call(t.employee, `/api/training/assignments/${manual.id}`, 'PATCH', { status: 'COMPLETED', acknowledged: true });
  await t.call(t.manager, `/api/training/assignments/${manual.id}`, 'PATCH', { status: 'VERIFIED' });
  assert.equal((await t.group(ladder.id, { jobTypeIds: [t.operator.id] })).body.assigned, 0);
  const other = (await t.createCourse({ title: 'Harness' }, null)).course;
  const old = await t.assign(other.id);
  await t.env.DB.prepare(`UPDATE training_assignments SET status='VERIFIED', completed_at='2024-01-01T00:00:00.000Z' WHERE id=?`).bind(old.id).run();
  assert.equal((await t.patch(other.id, { recurrenceMonths: 12 })).body.assigned, 1, 'a yearly training comes round again even when it was assigned by hand');
});

test('a revision that requires retraining gives existing certificates one more week', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse({ autoVerifyQuiz: true });
  const finish = async (who) => {
    const a = await t.assign(course.id, who);
    await t.review(who, a.id, material);
    await t.take(who, a.id, quizId, QUIZ_RIGHT);
    return (await t.call(who, `/api/training/assignments/${a.id}`, 'PATCH', { status: 'COMPLETED', acknowledged: true })).body.assignment;
  };
  const sam = await finish(t.employee), lee = await finish(t.coworker);
  const soon = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10), week = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  await t.env.DB.prepare('UPDATE employee_certifications SET expiration_date=? WHERE id=?').bind(soon, lee.certificateId).run();
  await t.env.DB.prepare('UPDATE training_assignments SET expires_at=? WHERE id=?').bind(soon, lee.id).run();
  const certificate = async (id) => (await t.call(t.manager, `/api/training/certifications/${id}`)).body.certification;
  const before = await certificate(sam.certificateId);
  assert.equal(before.expirationDate, null);

  let r = await t.revise(course.id, material.id, { changeSummary: 'Typo' });
  assert.deepEqual([r.body.certificatesExpire, (await certificate(sam.certificateId)).expirationDate], [null, null], 'a small fix leaves certificates alone');
  r = await t.revise(course.id, material.id, { requireRetraining: 'true' });
  assert.deepEqual([r.body.certificatesExpire, r.body.reassigned], [week, 2]);
  const after = await certificate(sam.certificateId);
  assert.deepEqual([after.expirationDate, after.status, after.issuedAt], [week, 'ACTIVE', before.issuedAt], 'still valid, still issued when it was');
  assert.equal((await certificate(lee.certificateId)).expirationDate, soon, 'one that already ends sooner is not extended');
  r = await t.call(t.employee, '/api/training');
  const [redo, old] = ['ASSIGNED', 'VERIFIED'].map((s) => r.body.assignments.find((a) => a.status === s));
  assert.deepEqual([redo.dueDate, redo.source, old.expiresAt], [week, 'RETRAINING', week], 'the new assignment is due the same day');
  assert.ok((await t.call(t.manager, `/api/training/assignments/${sam.id}`)).body.events.some((e) => e.eventType === 'training.expiration_shortened'));
  await t.call(t.manager, `/api/training/assignments/${sam.id}`, 'PATCH', { status: 'VERIFIED', dueDate: '2031-01-01' });
  assert.equal((await t.call(t.manager, `/api/training/assignments/${sam.id}`)).body.assignment.expiresAt, week, 'editing the record does not lift the cutoff');

  await t.env.DB.prepare(`UPDATE employee_certifications SET expiration_date='2020-01-01' WHERE id=?`).bind(sam.certificateId).run();
  await t.call(t.manager, '/api/training');
  assert.equal((await certificate(sam.certificateId)).status, 'EXPIRED');
});

test('completions approved after a retraining revision do not get a full-length certificate', async () => {
  const t = await trainingProgramFixture();
  const { course, material } = await t.createCourse({ recurrenceMonths: 12 }, null);
  const a = await t.assign(course.id);
  await t.review(t.employee, a.id, material);
  await t.call(t.employee, `/api/training/assignments/${a.id}`, 'PATCH', { status: 'COMPLETED', acknowledged: true });
  await t.revise(course.id, material.id, { requireRetraining: 'true' });
  const r = await t.call(t.manager, `/api/training/assignments/${a.id}`, 'PATCH', { status: 'VERIFIED' });
  assert.equal(r.body.assignment.expiresAt, new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
});

test('file types are limited to five, and a quiz can belong to a file and follow it', async () => {
  const t = await trainingProgramFixture();
  const { course, material: doc1 } = await t.createCourse({}, null);
  const upload = async (fields, type = 'application/pdf') => { const form = new FormData(); for (const [k, v] of Object.entries(fields)) form.set(k, v); form.set('file', new Blob(['x'], { type }), 'f'); return responseJson(await worker.fetch(formRequest(`/api/training/courses/${course.id}/materials`, form, t.manager.cookie, t.orgId), t.env)); };
  for (const old of ['QUIZ', 'ROSTER_TEMPLATE', 'ANYTHING']) assert.equal((await upload({ title: 'x', materialType: old })).body.code, 'INVALID_MATERIAL_TYPE');
  assert.equal((await upload({ title: 'Clip', materialType: 'TRAINING_DOCUMENT' }, 'video/mp4')).body.material.materialType, 'TRAINING_VIDEO', 'a video is always a Training Video');
  const guide = (await upload({ title: 'Guide', materialType: 'INSTRUCTOR_GUIDE' })).body.material;
  assert.equal(guide.trainerOnly, true);
  const doc2 = (await upload({ title: 'Doc 2', required: 'true' })).body.material;
  const quiz = await t.addQuiz(course.id, t.quizBody({ title: 'Doc 1 check', materialId: doc1.id }));
  const a = await t.assign(course.id);
  const titles = async (who = t.employee) => (await t.call(who, `/api/training/assignments/${a.id}`)).body.path.map((p) => p.title);
  assert.deepEqual(await titles(), ['LOTO Procedure', 'Doc 1 check', 'Clip', 'Doc 2'], 'the quiz comes right after its file, and employees never see the guide');
  assert.ok((await titles(t.manager)).includes('Guide'));

  const clip = (await t.call(t.manager, `/api/training/courses/${course.id}`)).body.course.materials.find((m) => m.title === 'Clip');
  const items = [doc2, clip, guide, doc1].map((m) => ({ kind: 'MATERIAL', id: m.id }));
  assert.equal((await t.call(t.manager, `/api/training/courses/${course.id}/content-order`, 'PUT', { items })).response.status, 200);
  assert.deepEqual(await titles(), ['Doc 2', 'Clip', 'LOTO Procedure', 'Doc 1 check'], 'moving the file moves its quiz');
  await t.call(t.manager, `/api/training/quizzes/${quiz}`, 'PUT', t.quizBody({ title: 'Doc 1 check', materialId: doc2.id }));
  await t.call(t.manager, `/api/training/quizzes/${quiz}/publish`, 'POST', {});
  assert.deepEqual(await titles(), ['Doc 2', 'Doc 1 check', 'Clip', 'LOTO Procedure']);
  assert.equal((await t.call(t.manager, `/api/training/courses/${course.id}/quizzes`, 'POST', t.quizBody({ materialId: 'nope' }))).body.code, 'INVALID_QUIZ_MATERIAL');
  await t.call(t.manager, `/api/training/materials/${doc2.id}`, 'DELETE');
  assert.deepEqual(await titles(), ['Clip', 'LOTO Procedure'], 'removing a file removes its quiz');
});

test('in-person training needs a typed first and last name; other types only need the box checked', async () => {
  const t = await trainingProgramFixture();
  const online = await t.assign((await t.createCourse({}, null)).course.id);
  const done = (who, id, body) => t.call(who, `/api/training/assignments/${id}`, 'PATCH', { status: 'COMPLETED', ...body });
  assert.equal((await done(t.employee, online.id, {})).body.code, 'ACKNOWLEDGMENT_REQUIRED');
  let r = await done(t.employee, online.id, { acknowledged: true });
  assert.deepEqual([r.body.assignment.status, r.body.assignment.signature.via, r.body.assignment.signature.firstName], ['COMPLETED', 'ACCOUNT', '']);
  for (const deliveryType of ['INSTRUCTOR_LED', 'TOOLBOX_TALK', 'ON_THE_JOB']) {
    const a = await t.assign((await t.createCourse({ title: deliveryType, deliveryType }, null)).course.id);
    assert.equal(a.inPerson, true);
    assert.equal((await done(t.employee, a.id, { acknowledged: true, firstName: 'Sam' })).body.code, 'SIGNATURE_REQUIRED');
    r = await done(t.employee, a.id, { acknowledged: true, firstName: ' Samuel ', lastName: 'Operator' });
    assert.deepEqual([r.body.assignment.signature.firstName, r.body.assignment.signature.lastName], ['Samuel', 'Operator']);
    assert.ok(r.body.assignment.signature.at);
  }
  r = await t.call(t.manager, `/api/training/assignments/${r.body.assignment.id}`, 'PATCH', { status: 'VERIFIED' });
  assert.equal((await t.call(t.manager, `/api/training/certifications/${r.body.assignment.certificateId}`)).body.certification.details.signature.name, 'Samuel Operator');
});

test('a sign-in link lets someone with no email take the whole training and get a certificate', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse({ deliveryType: 'INSTRUCTOR_LED' });
  await t.assign(course.id, { id: (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Ana', middleName: 'Rosa', lastName: 'Flores' })).body.profile.userId });
  const link = (await t.call(t.manager, `/api/training/courses/${course.id}/link`, 'POST', {})).body.link;
  const token = link.url.split('/').pop();
  const pub = async (path, method = 'GET', body = null, session = '') => {
    const headers = new Headers({ origin: 'http://local.test', 'content-type': 'application/json' });
    if (session) headers.set('x-training-session', session);
    const response = await worker.fetch(new Request(`http://local.test/api/public/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), t.env);
    return { status: response.status, body: await response.json().catch(() => ({})) };
  };
  let r = await pub(`training/${token}`);
  assert.deepEqual([r.body.training.title, r.body.training.organizationName, Object.keys(r.body.training).sort().join()], ['LOTO Authorized', 'Quiz Manufacturing', 'description,durationMinutes,organizationName,title,trainingType']);
  assert.equal((await pub(`training/${token}/start`, 'POST', { firstName: 'Ana' })).body.code, 'NAME_REQUIRED');
  const { session } = (await pub(`training/${token}/start`, 'POST', { firstName: 'Ana', lastName: 'Flores' })).body;
  const call = (path, method, body) => pub(`training-session${path}`, method, body, session);
  r = await call('');
  assert.deepEqual([r.body.signedInAs, r.body.path.map((p) => p.unlocked), r.body.path[1].url ?? null], ['Ana Rosa Flores', [true, false], null]);
  assert.ok(!JSON.stringify(r.body).includes('@'), 'no email addresses are sent to a link');

  assert.equal((await call(`/quizzes/${quizId}/attempts`, 'POST', {})).body.code, 'TRAINING_STEP_LOCKED');
  assert.equal((await call('/complete', 'POST', { acknowledged: true })).body.code, 'TRAINING_STEP_LOCKED');
  for (const action of ['OPENED', 'REVIEWED']) r = await call(`/materials/${material.id}`, 'POST', { action, viewed: [[0, 1]], acknowledged: true, revisionId: material.revisionId });
  assert.equal(r.body.path[0].done, true);
  const file = await worker.fetch(new Request(`http://local.test/api/public/training-session/files/${material.revisionId}?session=${session}`), t.env);
  assert.equal(await file.text(), 'rev-1');
  const attempt = (await call(`/quizzes/${quizId}/attempts`, 'POST', {})).body.attempt;
  assert.ok(!JSON.stringify(attempt).includes('correct"'));
  assert.equal((await call(`/quiz-attempts/${attempt.id}`, 'PATCH', { answers: [[0]] })).body.saved, true);
  r = await call(`/quiz-attempts/${attempt.id}/submit`, 'POST', { answers: QUIZ_RIGHT });
  assert.deepEqual([r.body.attempt.passed, r.body.assignment], [true, undefined]);
  assert.equal((await call('/complete', 'POST', {})).body.code, 'ACKNOWLEDGMENT_REQUIRED');
  r = await call('/complete', 'POST', { acknowledged: true });
  assert.equal(r.body.assignment.status, 'VERIFIED');
  assert.match(r.body.certificate.credentialNumber, /^TC-/);
  assert.equal(r.body.certificate.details.signature.name, 'Ana Flores');

  // The trainer sees the sign-in, the person is on the roster, and she cannot sign in to the app or reach other modules.
  assert.deepEqual((await t.call(t.manager, `/api/training/courses/${course.id}/link`)).body.signIns.map((s) => [s.name, s.status]), [['Ana Rosa Flores', 'VERIFIED']]);
  const ana = (await t.call(t.manager, '/api/training')).body.profiles.find((p) => p.userName === 'Ana Rosa Flores');
  assert.deepEqual([ana.noLogin, ana.email], [true, null]);
  assert.ok(!(await t.call(t.manager, '/api/members')).body.members.some((m) => m.name === 'Ana Rosa Flores'));
  assert.ok(!(await t.call(t.manager, '/api/task-assignees')).body.assignees.some((m) => m.name === 'Ana Rosa Flores'));
  const email = (await t.env.DB.prepare('SELECT email FROM users WHERE id=?').bind(ana.userId).first()).email;
  const login = await worker.fetch(jsonRequest('/api/auth/login', 'POST', { email, password: 'NO_LOGIN' }), t.env);
  assert.equal(login.status, 401);

  // Same name again: there is nothing left to do. Nobody else gets in, and nobody is added.
  const done = (await pub(`training/${token}/start`, 'POST', { firstName: ' ana ', lastName: 'FLORES' })).body;
  assert.deepEqual([done.alreadyCompleted, done.name], [true, 'Ana Rosa Flores']);
});

test('sign-in links cannot be used to reach anything else', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse({ deliveryType: 'TOOLBOX_TALK' });
  const createLink = () => t.call(t.manager, `/api/training/courses/${course.id}/link`, 'POST', {});
  const token = (await createLink()).body.link.url.split('/').pop();
  const raw = (path, { method = 'GET', body = null, session = '', cookie = '' } = {}) => worker.fetch(new Request(`http://local.test${path}`, { method, headers: { origin: 'http://local.test', 'content-type': 'application/json', ...(session ? { 'x-training-session': session } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }), t.env);
  const start = async (body) => (await (await raw(`/api/public/training/${token}/start`, { method: 'POST', body })).json());
  await t.assign(course.id, { id: (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Ana', lastName: 'Flores' })).body.profile.userId });
  const { session } = await start({ firstName: 'Ana', lastName: 'Flores' });

  for (const path of ['/api/training', '/api/dashboard', '/api/members', `/api/training/courses/${course.id}`, `/api/training-material-revisions/${material.revisionId}`, '/api/training/lists']) {
    assert.equal((await raw(path, { session })).status, 401, `${path} is not open to a link session`);
  }
  // Naming someone else's record or attempt does not work.
  const sam = await t.assign(course.id);
  await t.review(t.employee, sam.id, material);
  const samAttempt = (await t.start(t.employee, sam.id, quizId)).body.attempt.id;
  assert.equal((await raw(`/api/public/training-session/quiz-attempts/${samAttempt}/submit`, { method: 'POST', body: { answers: QUIZ_RIGHT }, session })).status, 404);
  // Files outside the training, and locked files, stay closed.
  const other = await t.createCourse({ title: 'Other' }, null);
  assert.equal((await raw(`/api/public/training-session/files/${other.material.revisionId}`, { session })).status, 404);

  // Replacing, disabling, deactivating, or changing the type all close the old code at once.
  const live = async () => [(await raw(`/api/public/training/${token}`)).status, (await raw('/api/public/training-session', { session })).status];
  assert.deepEqual(await live(), [200, 200]);
  await t.call(t.manager, `/api/training/courses/${course.id}`, 'PATCH', { active: false });
  assert.deepEqual(await live(), [404, 404]);
  await t.call(t.manager, `/api/training/courses/${course.id}`, 'PATCH', { active: true, deliveryType: 'ONLINE' });
  assert.deepEqual(await live(), [404, 404]);
  assert.equal((await createLink()).body.code, 'TRAINING_NOT_IN_PERSON');
  await t.call(t.manager, `/api/training/courses/${course.id}`, 'PATCH', { deliveryType: 'TOOLBOX_TALK' });
  assert.deepEqual(await live(), [200, 200]);
  await createLink();
  assert.deepEqual(await live(), [404, 404]);
  assert.equal((await t.call(t.manager, `/api/training/courses/${course.id}/link`, 'DELETE')).body.link, null);
  await t.env.DB.prepare(`UPDATE training_links SET disabled_at=NULL WHERE token=?`).bind(token).run();
  await t.env.DB.prepare(`UPDATE training_link_sessions SET expires_at='2020-01-01T00:00:00.000Z'`).run();
  assert.deepEqual(await live(), [200, 401], 'a session ends by itself');
  assert.equal((await t.call(t.employee, `/api/training/courses/${course.id}/link`)).response.status, 403);
});

test('people without a login can be added, assigned, reminded about, and taken off the list', async () => {
  const t = await rosterFixture();
  const add = (body) => t.call(t.manager, '/api/training/people', 'POST', body);
  let r = await add({ firstName: 'Ana', lastName: 'Flores', jobTypeId: t.operator.id, primaryFacilityId: t.north });
  assert.deepEqual([r.response.status, r.body.profile.noLogin, r.body.profile.jobTypeName], [201, true, 'Press operator']);
  const ana = r.body.profile;
  assert.equal((await add({ firstName: 'ana', lastName: 'flores' })).body.code, 'PERSON_EXISTS');
  assert.equal((await add({ firstName: 'sam', lastName: 'operator' })).body.code, 'PERSON_EXISTS', 'people with accounts count too');
  const { course } = await t.createCourse({ title: 'Press basics', deliveryType: 'INSTRUCTOR_LED' }, null);
  assert.equal((await t.group(course.id, { jobTypeIds: [t.operator.id] })).body.assigned, 2);
  const list = (await t.call(t.manager, '/api/training')).body.assignments;
  const hers = list.find((a) => a.employeeUserId === ana.userId);
  assert.deepEqual([hers.employeeName, hers.employeeEmail], ['Ana Flores', null]);
  // Overdue reminders go to managers, never to an address that does not exist.
  await t.env.DB.prepare(`UPDATE task_reminders SET remind_at=datetime('now','-1 hour') WHERE task_id=? AND reminder_type='OVERDUE_ESCALATION'`).bind(hers.taskId).run();
  await worker.scheduled({}, t.env, null);
  const sent = (await t.env.DB.prepare('SELECT * FROM notification_outbox').all()).results;
  assert.ok(sent.length > 0 && !JSON.stringify(sent).includes('no-login'), 'the escalation went out, but not to her');
  // Someone else can record a class on their behalf, still signed with a name.
  r = await t.call(t.manager, `/api/training/assignments/${hers.id}`, 'PATCH', { status: 'COMPLETED', acknowledged: true, firstName: 'Ana', lastName: 'Flores' });
  assert.equal(r.body.assignment.status, 'COMPLETED');
  await t.assign((await t.createCourse({ title: 'Extra' }, null)).course.id, { id: ana.userId });
  assert.equal((await t.call(t.manager, `/api/people/${ana.userId}`, 'DELETE')).response.status, 200);
  r = await t.call(t.manager, '/api/training');
  assert.ok(!r.body.profiles.some((p) => p.userId === ana.userId));
  assert.deepEqual(r.body.assignments.filter((a) => a.employeeUserId === ana.userId).map((a) => a.status).sort(), ['COMPLETED', 'WAIVED'], 'finished training stays, open training is closed');
});

test('assigning a large workforce stays within the D1 Free query ceiling', async () => {
  const t = await trainingProgramFixture();
  const { course, material } = await t.createCourse({}, null);
  for (let i = 0; i < 120; i += 1) {
    t.env.DB.prepare('INSERT INTO users (id,email,name,password_hash,password_salt) VALUES (?,?,?,?,?)').bind(`u${i}`, `u${i}@example.com`, `Worker ${i}`, 'h', 's').run();
    t.env.DB.prepare("INSERT INTO memberships (id,user_id,organization_id,role,facility_scope) VALUES (?,?,?,'EMPLOYEE','ALL')").bind(`m${i}`, `u${i}`, t.orgId).run();
  }
  const realDb = t.env.DB;
  let queries = countD1Queries(t.env);
  const r = await t.call(t.manager, '/api/training/requirements', 'POST', { courseId: course.id, requiredRoles: ['EMPLOYEE'] });
  t.env.DB = realDb;
  assert.equal(r.body.assigned, 122);
  assert.ok(queries() + 5 < 45, `assigning used ${queries()} queries plus one batch`);
  await t.env.DB.prepare(`UPDATE training_assignments SET status='VERIFIED', completed_at='2026-01-01T00:00:00.000Z'`).run();
  queries = countD1Queries(t.env);
  const revised = await t.revise(course.id, material.id, { requireRetraining: 'true' });
  t.env.DB = realDb;
  assert.equal(revised.body.reassigned, 122);
  assert.ok(queries() + 10 < 45, `retraining used ${queries()} queries plus batches`);
});

test('quiz attempts are limited, managers can grant one more, and publishing a new version never rewrites past results', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse();
  const assignment = await t.assign(course.id);
  await t.review(t.employee, assignment.id, material);
  const failed = (await t.take(t.employee, assignment.id, quizId, QUIZ_WRONG)).body.attempt;
  assert.equal((await t.call(t.manager, `/api/training/assignments/${assignment.id}/quizzes/${quizId}/extra-attempt`, 'POST', {})).body.code, 'QUIZ_ATTEMPT_NOT_NEEDED');
  await t.take(t.employee, assignment.id, quizId, QUIZ_WRONG);
  assert.equal((await t.start(t.employee, assignment.id, quizId)).body.code, 'QUIZ_ATTEMPTS_EXHAUSTED');
  assert.equal((await t.call(t.employee, `/api/training/assignments/${assignment.id}/quizzes/${quizId}/extra-attempt`, 'POST', {})).response.status, 403);
  let r = await t.call(t.manager, `/api/training/assignments/${assignment.id}/quizzes/${quizId}/extra-attempt`, 'POST', {});
  assert.equal((await t.call(t.employee, `/api/training/assignments/${assignment.id}`)).body.path[1].attemptsLeft, 1);
  const open = (await t.start(t.employee, assignment.id, quizId)).body.attempt;

  // Editing works on a separate draft; the live quiz is untouched until publishing.
  const v2 = t.quizBody({ passingScore: 100, questions: [{ type: 'TRUE_FALSE', prompt: 'Replaced question', correct: [0] }] });
  r = await t.call(t.manager, `/api/training/quizzes/${quizId}`, 'PUT', { ...v2, questions: [{ type: 'SINGLE', prompt: '', options: ['a'], correct: [] }] });
  assert.equal(r.body.quiz.version, 2);
  assert.ok(r.body.problems.length >= 3);
  assert.equal((await t.call(t.manager, `/api/training/quizzes/${quizId}/publish`, 'POST', {})).body.code, 'QUIZ_INCOMPLETE');
  assert.equal((await t.start(t.employee, assignment.id, quizId)).body.attempt.quizVersion, 1);
  await t.call(t.manager, `/api/training/quizzes/${quizId}`, 'PUT', v2);
  r = await t.call(t.manager, `/api/training/quizzes/${quizId}/publish`, 'POST', {});
  assert.equal(r.body.quiz.version, 2);

  assert.equal((await t.submit(t.employee, open.id, QUIZ_RIGHT)).body.code, 'QUIZ_UPDATED');
  r = await t.call(t.manager, `/api/training/quiz-attempts/${failed.id}`);
  assert.deepEqual([r.body.attempt.quizVersion, r.body.attempt.score, r.body.attempt.questions[0].prompt], [1, 0, 'First step?']);
  assert.deepEqual(r.body.attempt.questions[0].correct, [0], 'managers can see the key on a failed attempt');
  assert.equal((await t.call(t.employee, `/api/training/quiz-attempts/${failed.id}`)).body.code, 'QUIZ_NOT_PASSED_YET');
  assert.equal((await t.call(t.coworker, `/api/training/quiz-attempts/${failed.id}`)).response.status, 404);

  r = await t.take(t.employee, assignment.id, quizId, [[0]]);
  assert.deepEqual([r.body.attempt.quizVersion, r.body.attempt.passed], [2, true], 'a corrected quiz starts with fresh attempts');
  r = await t.call(t.manager, `/api/training/quizzes/${quizId}`, 'DELETE');
  assert.equal(r.response.status, 200);
  assert.equal((await t.call(t.manager, `/api/training/courses/${course.id}`)).body.course.quizzes.length, 0);
  assert.equal((await t.call(t.employee, `/api/training/quiz-attempts/${failed.id}`)).response.status, 200, 'results from a removed quiz stay on record');
});

test('a quiz cannot be published for a course with no training material', async () => {
  const t = await trainingProgramFixture();
  const course = (await t.call(t.manager, '/api/training/courses', 'POST', { title: 'No material yet' })).body.course;
  const quizId = (await t.call(t.manager, `/api/training/courses/${course.id}/quizzes`, 'POST', t.quizBody())).body.quiz.courseQuizId;
  assert.equal((await t.call(t.manager, `/api/training/quizzes/${quizId}/publish`, 'POST', {})).body.code, 'TRAINING_DOCUMENTATION_REQUIRED');
});

test('issued certificates are locked, revocable with a reason, and withdrawn when training is reopened', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse();
  const finish = async (assignmentId) => {
    await t.review(t.employee, assignmentId, material);
    await t.take(t.employee, assignmentId, quizId, QUIZ_RIGHT);
    return (await t.call(t.employee, `/api/training/assignments/${assignmentId}`, 'PATCH', { status: 'COMPLETED', acknowledgmentText: 'I understand.' })).body.assignment;
  };
  const assignment = await t.assign(course.id);
  const first = await finish(assignment.id);
  const url = `/api/training/certifications/${first.certificateId}`;
  for (const change of [{ title: 'Forged' }, { issuedDate: '2020-01-01' }, { expirationDate: '2099-01-01' }, { status: 'EXPIRED' }]) {
    assert.equal((await t.call(t.manager, url, 'PATCH', change)).body.code, 'CERTIFICATE_LOCKED', JSON.stringify(change));
  }

  // Editing the due date of a verified record leaves the certificate alone.
  let r = await t.call(t.manager, `/api/training/assignments/${assignment.id}`, 'PATCH', { dueDate: '2030-01-01' });
  assert.equal(r.body.assignment.certificateId, first.certificateId);
  r = await t.call(t.manager, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'VERIFIED', dueDate: '2030-02-01' });
  assert.deepEqual([r.response.status, r.body.assignment.status, r.body.assignment.dueDate], [200, 'VERIFIED', '2030-02-01'], 'saving a verified record unchanged keeps it verified');
  assert.equal((await t.call(t.manager, url)).body.certification.status, 'ACTIVE');

  r = await t.call(t.manager, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'ASSIGNED' });
  assert.deepEqual([r.body.assignment.status, r.body.assignment.progress.percent, r.body.assignment.score], ['ASSIGNED', 0, null]);
  const withdrawn = (await t.call(t.manager, url)).body.certification;
  assert.equal(withdrawn.status, 'REVOKED');
  assert.ok(withdrawn.revokedAt && withdrawn.revokedReason.includes('Dana Trainer'));
  assert.equal(withdrawn.issuedAt, (await t.env.DB.prepare('SELECT issued_at FROM employee_certifications WHERE id=?').bind(first.certificateId).first()).issued_at);
  assert.equal((await t.start(t.employee, assignment.id, quizId)).body.code, 'TRAINING_STEP_LOCKED', 'reopened training starts over');

  const second = await finish(assignment.id);
  assert.notEqual(second.certificateId, first.certificateId);
  const secondUrl = `/api/training/certifications/${second.certificateId}`;
  assert.equal((await t.call(t.manager, secondUrl, 'PATCH', { status: 'REVOKED' })).body.code, 'REVOCATION_REASON_REQUIRED');
  r = await t.call(t.manager, secondUrl, 'PATCH', { status: 'REVOKED', revokedReason: 'Observed unsafe practice' });
  assert.equal(r.body.certification.status, 'REVOKED');
  assert.equal((await t.call(t.manager, secondUrl, 'PATCH', { status: 'ACTIVE' })).body.code, 'CERTIFICATE_LOCKED');
});

test('training quiz and revision endpoints are isolated between organizations', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse();
  const assignment = await t.assign(course.id);
  await t.review(t.employee, assignment.id, material);
  const attempt = (await t.start(t.employee, assignment.id, quizId)).body.attempt;
  const reg = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', { name: 'Outsider', organizationName: 'Other Quiz Org', email: 'outsider@example.com', password: 'SecurePassword123' }), t.env));
  const cookie = cookieFrom(reg.response);
  const listId = (await t.call(t.manager, '/api/training/lists')).body.lists[0].id;
  const groupId = (await t.call(t.manager, '/api/training/requirements', 'POST', { courseId: course.id, requiredRoles: ['EMPLOYEE'] })).body.requirement.id;
  for (const [method, path, body] of [
    ['GET', `/api/training/courses/${course.id}`, null], ['POST', `/api/training/courses/${course.id}/quizzes`, t.quizBody()], ['PUT', `/api/training/quizzes/${quizId}`, t.quizBody()], ['DELETE', `/api/training/quizzes/${quizId}`, null],
    ['POST', `/api/training/quizzes/${quizId}/publish`, {}], ['PUT', `/api/training/courses/${course.id}/content-order`, { items: [] }], ['POST', `/api/training/courses/${course.id}/uploads`, { fileName: 'a.mp4', contentType: 'video/mp4', sizeBytes: 5 }],
    ['PATCH', `/api/training/materials/${material.id}`, { title: 'x' }], ['DELETE', `/api/training/materials/${material.id}`, null],
    ['GET', `/api/training/courses/${course.id}/link`, null], ['POST', `/api/training/courses/${course.id}/link`, {}], ['DELETE', `/api/training/courses/${course.id}/link`, null],
    ['PATCH', `/api/training/requirements/${groupId}`, {}], ['DELETE', `/api/training/requirements/${groupId}`, null], ['DELETE', `/api/people/${t.employee.id}`, null],
    ['PATCH', `/api/training/lists/${listId}`, { name: 'x' }], ['DELETE', `/api/training/lists/${listId}`, null], ['GET', `/api/training-material-revisions/${material.revisionId}`, null],
    ['POST', `/api/training/assignments/${assignment.id}/quizzes/${quizId}/attempts`, {}], ['POST', `/api/training/assignments/${assignment.id}/quizzes/${quizId}/extra-attempt`, {}],
    ['POST', `/api/training/assignments/${assignment.id}/materials/${material.id}`, { action: 'OPENED', revisionId: material.revisionId }],
    ['GET', `/api/training/quiz-attempts/${attempt.id}`, null], ['PATCH', `/api/training/quiz-attempts/${attempt.id}`, { answers: [] }], ['POST', `/api/training/quiz-attempts/${attempt.id}/submit`, { answers: QUIZ_RIGHT }]
  ]) {
    const response = await worker.fetch(jsonRequest(path, method, body, cookie, reg.body.organizationId), t.env);
    assert.equal(response.status, 404, `${method} ${path}`);
  }
  const form = new FormData();
  form.set('replacesMaterialId', material.id);
  form.set('file', new Blob(['x'], { type: 'application/pdf' }), 'x.pdf');
  assert.equal((await worker.fetch(formRequest(`/api/training/courses/${course.id}/materials`, form, cookie, reg.body.organizationId), t.env)).status, 404);
});

// ---- People, invitations and hierarchy ----
const inviteToken = (r) => new URL(r.body.inviteUrl).searchParams.get('invite');
const peopleList = async (t, who = t.manager) => (await t.call(who, '/api/people')).body.people.filter((p) => p.status !== 'REMOVED');
const removedList = async (t) => (await t.call(t.manager, '/api/people')).body.people.filter((p) => p.status === 'REMOVED');

test('inviting someone twice never makes a second employee, and the invitation can be changed, renewed, or removed', async () => {
  const t = await trainingProgramFixture();
  const body = { firstName: 'Nora', middleName: 'Jane', lastName: 'Quinn', email: 'nora@example.com', role: 'EMPLOYEE', facilityScope: 'ALL', managerUserId: t.employee.id, department: 'Assembly', jobTitle: 'Assembler', startDate: '2026-02-01' };
  for (const missing of ['firstName', 'lastName']) assert.equal((await t.call(t.manager, '/api/invitations', 'POST', { ...body, [missing]: ' ' })).body.code, 'NAME_REQUIRED');
  const results = await Promise.all([1, 2, 3].map(() => t.call(t.manager, '/api/invitations', 'POST', body)));
  assert.deepEqual(results.map((r) => r.response.status).sort(), [201, 409, 409], 'pressing save again does nothing');
  assert.ok(results.filter((r) => r.response.status === 409).every((r) => ['INVITATION_PENDING', 'PERSON_EXISTS'].includes(r.body.code)));
  let list = (await peopleList(t)).filter((p) => p.name.endsWith(' Quinn'));
  assert.equal(list.length, 1);
  const nora = list[0];
  assert.deepEqual([nora.name, nora.status, nora.email, nora.managerName, nora.department, nora.jobTypeName, /^SO-\d{5}$/.test(nora.employeeId)], ['Nora Jane Quinn', 'INVITED', 'nora@example.com', 'Sam Operator', 'Assembly', 'Assembler', true]);

  // Training can be assigned before she joins.
  const { course } = await t.createCourse({}, null);
  await t.assign(course.id, { id: nora.userId });

  let r = await t.call(t.manager, `/api/invitations/${nora.invitation.id}/link`, 'POST', {});
  const first = inviteToken(results.find((x) => x.response.status === 201)), second = inviteToken(r);
  const preview = async (token) => (await t.call(t.manager, `/api/invitations/preview?token=${token}`));
  assert.equal((await preview(first)).response.status, 404, 'a new link replaces the old one');
  assert.equal((await preview(second)).body.invitation.name, 'Nora Jane Quinn');
  r = await t.call(t.manager, `/api/invitations/${nora.invitation.id}`, 'PATCH', { email: 'nora.quinn@example.com', role: 'SUPERVISOR' });
  assert.equal((await preview(second)).response.status, 404, 'a corrected address gets its own link');
  const accepted = await t.call({ cookie: '' }, '/api/invitations/accept', 'POST', { token: inviteToken(r), password: 'EmployeePassword123' });
  assert.equal(accepted.response.status, 200, JSON.stringify(accepted.body));
  const cookie = cookieFrom(accepted.response);
  const me = (await t.call({ cookie }, '/api/auth/me')).body.user;
  assert.deepEqual([me.id, me.name], [nora.userId, 'Nora Jane Quinn'], 'the invited record became the account');
  assert.equal((await t.call({ cookie }, '/api/training')).body.assignments.filter((a) => a.employeeUserId === me.id).length, 1);
  list = (await peopleList(t)).filter((p) => p.name.endsWith(' Quinn'));
  assert.deepEqual([list.length, list[0].status, list[0].role, list[0].employeeId, list[0].managerName], [1, 'ACTIVE', 'SUPERVISOR', nora.employeeId, 'Sam Operator']);
  assert.equal((await t.call(t.manager, '/api/invitations', 'POST', { ...body, allowSameName: true, email: 'nora.quinn@example.com' })).body.code, 'ALREADY_MEMBER');

  // Removing an invited person: off the list, link dead, address free again.
  r = await t.call(t.manager, '/api/invitations', 'POST', { ...body, firstName: 'Omar', email: 'omar@example.com' });
  const token = inviteToken(r);
  const omar = (await peopleList(t)).find((p) => p.name.startsWith('Omar '));
  await t.assign(course.id, { id: omar.userId });
  assert.equal((await t.call(t.employee, `/api/people/${omar.userId}`, 'DELETE')).response.status, 403);
  assert.equal((await t.call(t.manager, `/api/people/${omar.userId}`, 'DELETE')).response.status, 200);
  assert.ok(!(await peopleList(t)).some((p) => p.name.startsWith('Omar ')));
  assert.equal((await preview(token)).response.status, 404);
  assert.equal((await t.call({ cookie: '' }, '/api/invitations/accept', 'POST', { token, password: 'EmployeePassword123' })).body.code, 'INVALID_INVITATION');
  assert.equal((await t.env.DB.prepare('SELECT status FROM training_assignments WHERE employee_user_id=?').bind(omar.userId).first()).status, 'WAIVED');
  for (const [method, path] of [['PATCH', ''], ['POST', '/link']]) assert.equal((await t.call(t.manager, `/api/invitations/${omar.invitation.id}${path}`, method, {})).response.status, 404);
  assert.equal((await t.call(t.manager, '/api/invitations', 'POST', { ...body, firstName: 'Omar', email: 'omar@example.com' })).response.status, 201);
});

test('someone on the list without a login can be invited later and keeps their training', async () => {
  const t = await trainingProgramFixture();
  const ana = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Ana', lastName: 'Flores', department: 'Paint' })).body.profile;
  assert.equal((await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'ana', lastName: 'FLORES' })).body.code, 'PERSON_EXISTS');
  const r = await t.call(t.manager, '/api/invitations', 'POST', { personUserId: ana.userId, email: 'ana@example.com', role: 'EMPLOYEE', department: 'Paint' });
  assert.equal(r.response.status, 201, JSON.stringify(r.body));
  const list = (await peopleList(t)).filter((p) => p.name.endsWith(' Flores'));
  assert.deepEqual(list.map((p) => [p.userId, p.status, p.employeeId]), [[ana.userId, 'INVITED', ana.employeeId]]);
  assert.equal((await t.call(t.manager, '/api/invitations', 'POST', { personUserId: t.employee.id, email: 'x@example.com' })).body.code, 'ALREADY_MEMBER');
});

test('an invitation accepted with an account from another organization brings its training along', async () => {
  const t = await trainingProgramFixture();
  const other = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', { name: 'Pat Two-Jobs', organizationName: 'Elsewhere', email: 'pat@example.com', password: 'SecurePassword123' }), t.env));
  const patId = (await t.call({ cookie: cookieFrom(other.response) }, '/api/auth/me')).body.user.id;
  const r = await t.call(t.manager, '/api/invitations', 'POST', { firstName: 'Pat', lastName: 'Smith', email: 'PAT@example.com', role: 'EMPLOYEE', department: 'Shipping', managerUserId: t.employee.id });
  const invited = (await peopleList(t)).find((p) => p.name.endsWith(' Smith'));
  const { course } = await t.createCourse({}, null);
  const assignment = await t.assign(course.id, { id: invited.userId });
  const accepted = await t.call({ cookie: '' }, '/api/invitations/accept', 'POST', { token: inviteToken(r), password: 'SecurePassword123' });
  assert.equal(accepted.response.status, 200, JSON.stringify(accepted.body));
  const row = (await peopleList(t)).filter((p) => p.userId === patId);
  assert.deepEqual([row.length, row[0].department, row[0].status, row[0].managerName], [1, 'Shipping', 'ACTIVE', 'Sam Operator']);
  assert.ok(!(await peopleList(t)).some((p) => p.userId === invited.userId), 'one record, not two');
  assert.equal((await t.env.DB.prepare('SELECT employee_user_id FROM training_assignments WHERE id=?').bind(assignment.id).first()).employee_user_id, patId);
});

test('managers form a hierarchy that stays valid when people leave', async () => {
  const t = await trainingProgramFixture();
  const add = async (firstName, managerUserId) => (await t.call(t.manager, '/api/training/people', 'POST', { firstName, lastName: 'Team', managerUserId })).body.profile.userId;
  const setManager = (userId, managerUserId) => t.call(t.manager, `/api/training/profiles/${userId}`, 'PATCH', { managerUserId });
  const lead = await add('Lead', t.employee.id), worker1 = await add('Worker', lead);
  assert.equal((await setManager(t.employee.id, worker1)).body.code, 'MANAGER_LOOP');
  assert.equal((await setManager(lead, lead)).body.code, 'MANAGER_LOOP');
  assert.equal((await setManager(lead, 'nobody')).response.status, 400);
  assert.equal((await t.call(t.manager, `/api/people/${lead}`, 'DELETE')).response.status, 200);
  assert.equal((await peopleList(t)).find((p) => p.userId === worker1).managerUserId, t.employee.id, 'the team moves up to the next manager');

  // Removing and restoring, with and without an account.
  const owner = (await peopleList(t)).find((p) => p.role === 'OWNER');
  assert.equal((await t.call(t.manager, `/api/people/${owner.userId}`, 'DELETE')).body.code, 'OWNER_PROTECTED');
  assert.equal((await t.call(t.employee, `/api/people/${t.coworker.id}`, 'DELETE')).response.status, 403);
  assert.equal((await t.call(t.manager, `/api/people/${t.coworker.id}`, 'DELETE')).response.status, 200);
  assert.equal((await t.call(t.coworker, '/api/training')).response.status, 403, 'access ends at once');
  assert.deepEqual((await removedList(t)).map((p) => p.userId).sort(), [lead, t.coworker.id].sort());
  assert.equal((await t.call(t.manager, '/api/invitations', 'POST', { firstName: 'Lee', lastName: 'Coworker', email: 'lee@example.com' })).body.code, 'MEMBER_REMOVED');
  for (const userId of [lead, t.coworker.id]) assert.equal((await t.call(t.manager, `/api/people/${userId}/restore`, 'POST', {})).response.status, 200);
  assert.equal((await t.call(t.coworker, '/api/training')).response.status, 200);
  assert.equal((await t.call(t.manager, `/api/people/${t.coworker.id}/restore`, 'POST', {})).body.code, 'NOT_REMOVED');
  // A manager can have a manager, all the way up.
  assert.equal((await setManager(t.employee.id, t.coworker.id)).response.status, 200);
  assert.equal((await setManager(t.coworker.id, owner.userId)).response.status, 200);
});

async function signInFixture() {
  const t = await rosterFixture();
  const { course, material, quizId } = await t.createCourse({ deliveryType: 'TOOLBOX_TALK' });
  const token = (await t.call(t.manager, `/api/training/courses/${course.id}/link`, 'POST', {})).body.link.url.split('/').pop();
  const raw = async (path, { method = 'GET', body = null, session = '' } = {}) => { const request = jsonRequest(`/api/public/${path}`, method, body); if (session) request.headers.set('x-training-session', session); return responseJson(await worker.fetch(request, t.env)); };
  const start = async (firstName, lastName, answers) => (await raw(`training/${token}/start`, { method: 'POST', body: { firstName, lastName, answers } })).body;
  const add = async (fields, assigned = true) => { const r = await t.call(t.manager, '/api/training/people', 'POST', { allowSameName: true, ...fields }); assert.equal(r.response.status, 201, JSON.stringify(r.body)); if (assigned) await t.assign(course.id, { id: r.body.profile.userId }); return r.body.profile.userId; };
  const whoIs = async () => (await t.env.DB.prepare('SELECT user_id FROM training_link_sessions ORDER BY rowid DESC LIMIT 1').first())?.user_id;
  const headcount = async () => (await t.env.DB.prepare('SELECT COUNT(*) AS n FROM employee_training_profiles').first()).n;
  return { ...t, course, material, quizId, token, raw, start, add, whoIs, headcount };
}

test('only people the training is assigned to can sign in with its code, and signing in never adds anybody', async () => {
  const t = await signInFixture();
  const bo = await t.add({ firstName: 'Bo', lastName: 'Reed' });
  await t.add({ firstName: 'Cy', lastName: 'Dee' }, false);
  const before = await t.headcount(), records = async () => (await t.env.DB.prepare('SELECT COUNT(*) AS n FROM training_assignments').first()).n, had = await records();
  assert.ok((await t.start('bo', 'REED')).session);
  assert.equal(await t.whoIs(), bo);
  // On the employee list without this training, or not on it at all: the same answer.
  for (const [first, last] of [['Cy', 'Dee'], ['Somebody', 'Unknown']]) { const r = await t.start(first, last); assert.equal(r.code, 'NOT_ON_LIST'); assert.match(r.error, new RegExp(`^${first} ${last} is not on the list for this training`)); }
  // A middle name that is not his is somebody else's.
  const other = await t.add({ firstName: 'Di', middleName: 'Ann', lastName: 'Ng' });
  assert.equal((await t.start('Di', 'Ng', { middleName: 'Rose' })).code, 'NOT_ON_LIST');
  for (const middleName of ['A', 'a.', 'ANN']) { assert.ok((await t.start('Di', 'Ng', { middleName })).session); assert.equal(await t.whoIs(), other); }
  // Taken off the training again: the code no longer works for him.
  await t.env.DB.prepare("UPDATE training_assignments SET status='WAIVED', withdrawn_at=datetime('now') WHERE employee_user_id=?").bind(bo).run();
  assert.equal((await t.start('Bo', 'Reed')).code, 'NOT_ON_LIST');
  assert.deepEqual([await t.headcount(), await records()], [before + 1, had + 1], 'besides the one added by hand, nobody and nothing was added');
  assert.equal((await t.call(t.manager, `/api/training/courses/${t.course.id}/link`)).body.waiting, 1);
});

test('“Not you?” ends the sign-in and takes back what was done, without adding anybody', async () => {
  const t = await signInFixture();
  const a = await t.add({ firstName: 'Employee', middleName: 'a', lastName: 'Test' }), before = await t.headcount();
  const { session } = await t.start('Employee', 'Test'), record = () => t.env.DB.prepare('SELECT status, started_at, (SELECT COUNT(*) FROM training_material_reviews r WHERE r.assignment_id=ta.id) AS seen, (SELECT COUNT(*) FROM training_quiz_attempts q WHERE q.assignment_id=ta.id) AS tries, (SELECT status FROM tasks WHERE id=ta.task_id) AS task FROM training_assignments ta WHERE employee_user_id=?').bind(a).first();
  assert.equal((await t.raw('training-session', { session })).body.signedInAs, 'Employee a Test', 'the middle name shows whose training this is');
  for (const action of ['OPENED', 'REVIEWED']) await t.raw(`training-session/materials/${t.material.id}`, { method: 'POST', session, body: { action, viewed: [[0, 1]], acknowledged: true, revisionId: t.material.revisionId } });
  await t.raw(`training-session/quizzes/${t.quizId}/attempts`, { method: 'POST', session, body: {} });
  assert.deepEqual([(await record()).status, (await record()).seen, (await record()).tries], ['IN_PROGRESS', 1, 1]);
  assert.deepEqual((await t.raw('training-session/not-me', { method: 'POST', session, body: {} })).body, { name: 'Employee a Test', undone: false });
  assert.deepEqual({ ...(await record()) }, { status: 'ASSIGNED', started_at: null, seen: 0, tries: 0, task: 'OPEN' });
  assert.equal((await t.raw('training-session', { session })).response.status, 401);
  for (let i = 0; i < 5; i += 1) { const again = (await t.start('Employee', 'Test')).session; assert.equal((await t.raw('training-session/not-me', { method: 'POST', session: again, body: {} })).response.status, 200); }
  assert.equal(await t.headcount(), before, 'however often it is clicked');
  // What the right person did earlier stays.
  const own = (await t.start('Employee', 'Test')).session;
  for (const action of ['OPENED', 'REVIEWED']) await t.raw(`training-session/materials/${t.material.id}`, { method: 'POST', session: own, body: { action, viewed: [[0, 1]], acknowledged: true, revisionId: t.material.revisionId } });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const wrong = (await t.start('Employee', 'Test')).session;
  await t.raw('training-session/not-me', { method: 'POST', session: wrong, body: {} });
  assert.deepEqual([(await record()).status, (await record()).seen], ['IN_PROGRESS', 1]);
});

test('people on the list who share a name are asked about themselves, middle name first, until it is clear', async () => {
  const t = await signInFixture();
  const base = { firstName: 'Maria', lastName: 'Lopez', primaryFacilityId: t.north, department: 'Press', jobTypeId: t.operator.id, startDate: '2025-06-02' };
  const elena = await t.add({ ...base, middleName: 'E', email: 'maria.private@example.com' }), sofia = await t.add({ ...base, middleName: 'Sofia', hrEmployeeId: 'HR-9001', department: 'Tool room', jobTypeId: t.clerk.id, startDate: '2019-03-20' });
  await t.add({ ...base, middleName: 'Zoe' }, false); // Has the name, but not this training.
  let r = await t.start('Maria', 'Lopez');
  assert.deepEqual([r.question.field, r.question.options], ['middleName', undefined]);
  // Only the initial is on record, and she types the whole name. The other way around works as well.
  assert.ok((await t.start('Maria', 'Lopez', { middleName: 'Elena' })).session);
  assert.equal(await t.whoIs(), elena);
  assert.ok((await t.start('Maria', 'Lopez', { middleName: 's.' })).session);
  assert.equal(await t.whoIs(), sofia);
  assert.equal((await t.start('Maria', 'Lopez', { middleName: 'Zoe' })).code, 'NOT_ON_LIST');
  // Without a middle name, the other questions. Departments, job types and locations are picked from the whole lists.
  const asked = [], answers = {}, options = {};
  r = await t.start('Maria', 'Lopez');
  while (r.question) { asked.push(r.question.field); options[r.question.field] = r.question.options; answers[r.question.field] = ''; assert.ok(!/private|HR-9001|Sofia|2025|2019/.test(JSON.stringify(r))); r = await t.start('Maria', 'Lopez', answers); }
  assert.deepEqual(asked, ['middleName', 'employeeId', 'department', 'jobType', 'location', 'startDate', 'email']);
  assert.deepEqual([options.department, options.jobType.includes('Clerk'), options.location.includes('North'), options.startDate], [['Press', 'Tool room'], true, true, undefined]);
  assert.match(r.error, /We could not tell which Maria Lopez you are/);
  const skip = { middleName: '', employeeId: '' }, says = async (more) => { const x = await t.start('Maria', 'Lopez', { ...skip, ...more }); return x.session ? t.whoIs() : x.code || x.question.field; };
  assert.equal(await says({ department: 'Press' }), 'jobType', 'one thing in common is not enough while there is more to ask');
  assert.equal(await says({ department: 'Press', jobType: 'Press operator' }), elena);
  assert.equal(await says({ department: '', jobType: '', location: '', startDate: '2019-03-20' }), sofia, 'the exact day somebody started is enough');
  assert.equal(await says({ department: '', jobType: '', location: '', startDate: '2025-06-05', email: '' }), 'NOT_IDENTIFIED', 'a few days off proves nothing');
  assert.equal(await says({ department: 'Press', jobType: '', location: '', startDate: '2025-06-05', email: '' }), elena, 'and takes nothing away from what does');
  assert.equal(await says({ department: 'Press', jobType: 'Clerk' }), 'NOT_IDENTIFIED');
  assert.equal(await says({ employeeId: 'hr-9001' }), sofia);
  // Trying out answers until something fits is stopped.
  let last;
  for (let i = 0; i < 125; i += 1) last = await t.start('Maria', 'Lopez', { middleName: '', employeeId: `${i}` });
  assert.equal(last.code, 'RATE_LIMITED');
  assert.ok((await t.start('Maria', 'Lopez')).question, 'people who have not guessed are not in the way');
});

test('two records of one person can be joined, and their training with them', async () => {
  const t = await signInFixture();
  const first = await t.add({ firstName: 'Maria', lastName: 'Lopez', hrEmployeeId: '1' }), second = await t.add({ firstName: 'Maria', lastName: 'Lopez' });
  const merge = (who, from, into) => t.call(who, `/api/training/people/${from}/merge`, 'POST', { intoUserId: into });
  assert.equal((await merge(t.employee, second, first)).response.status, 403);
  assert.equal((await merge(t.manager, second, second)).body.code, 'SAME_PERSON');
  assert.equal((await merge(t.manager, t.coworker.id, first)).body.code, 'PERSON_HAS_LOGIN');
  const records = async (userId) => (await t.env.DB.prepare('SELECT status FROM training_assignments WHERE course_id=? AND employee_user_id=? ORDER BY status').bind(t.course.id, userId).all()).results.map((a) => a.status);
  assert.deepEqual([await records(first), await records(second)], [['ASSIGNED'], ['ASSIGNED']]);
  assert.equal((await merge(t.manager, second, first)).response.status, 200);
  assert.deepEqual([await records(first), await records(second)], [['ASSIGNED', 'WAIVED'], []], 'both records are hers now, and one of them is the duplicate');
});

test('an employee ID is optional and can always be given to the person it belongs to', async () => {
  const t = await rosterFixture();
  const add = async (firstName, lastName, more = {}) => (await t.call(t.manager, '/api/training/people', 'POST', { firstName, lastName, ...more })).body.profile;
  const ana = await add('Ana', 'Flores', { hrEmployeeId: '1042' }), bo = await add('Bo', 'Reed'), cy = await add('Cy', 'Dee', { hrEmployeeId: 'SO-00004' });
  assert.deepEqual([ana.employeeId, /^SO-/.test(bo.employeeId), cy.employeeId], ['1042', true, 'SO-00004'], 'an HR ID that looks like one of ours is no problem');
  const give = (person, hrEmployeeId, more = {}) => t.call(t.manager, `/api/training/profiles/${person.userId}`, 'PATCH', { firstName: person.firstName, lastName: person.lastName, hrEmployeeId, ...more });
  let r = await give(bo, '1042');
  assert.deepEqual([r.response.status, r.body.code, r.body.error], [409, 'EMPLOYEE_ID_IN_USE', 'Employee ID 1042 is on Ana Flores now.']);
  r = await give(bo, '1042', { moveEmployeeId: true });
  assert.equal(r.body.profile.employeeId, '1042');
  const idOf = async (person) => (await t.call(t.manager, '/api/training')).body.profiles.find((p) => p.userId === person.userId).employeeId;
  assert.equal(await idOf(ana), ana.systemEmployeeId, 'Ana goes back to the ID she was given here');
  assert.equal((await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Di', lastName: 'Ng', hrEmployeeId: '1042', moveEmployeeId: true })).body.profile.employeeId, '1042');
  assert.equal((await t.call(t.manager, '/api/invitations', 'POST', { firstName: 'Ed', lastName: 'Oh', email: 'ed@example.com', hrEmployeeId: '1042' })).body.code, 'EMPLOYEE_ID_IN_USE');
  assert.equal((await give(bo, '')).body.profile.employeeId, bo.systemEmployeeId, 'and it can be left blank again');
});

test('equipment training reaches everybody its rules name, also people who start later, however they get there', async () => {
  const t = await historyFixture();
  const course = (await t.createCourse({ title: 'Lathe' }, null)).course, dept = await t.item('DEPARTMENT', 'Manufacturing');
  const lathe = await t.item('EQUIPMENT', 'Lathe', { users: [{ departmentId: dept.id }], courseIds: [course.id] });
  const has = async () => (await t.env.DB.prepare("SELECT u.name FROM training_assignments ta JOIN users u ON u.id=ta.employee_user_id WHERE ta.course_id=? AND ta.withdrawn_at IS NULL ORDER BY u.name").bind(course.id).all()).results.map((x) => x.name);
  await t.send('employees', `Employee ID,First name,Last name,Department,Start date\n1,Ana,Now,Manufacturing,2020-01-01\n2,Bo,Later,Manufacturing,${daysFromNow(5)}\n3,Cy,Other,Office,\n`);
  assert.deepEqual(await has(), ['Ana Now', 'Bo Later'], 'by an import');
  const di = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Di', lastName: 'Hand', department: 'Manufacturing', startDate: daysFromNow(9) })).body.profile.userId;
  assert.deepEqual(await has(), ['Ana Now', 'Bo Later', 'Di Hand'], 'by hand');
  const cy = (await t.person('Cy Other')).userId;
  await t.call(t.manager, `/api/training/lists/${lathe.id}`, 'PATCH', { employeeIds: [cy] });
  assert.deepEqual(await has(), ['Ana Now', 'Bo Later', 'Cy Other', 'Di Hand'], 'by name on the equipment');
  await t.call(t.manager, `/api/training/profiles/${di}`, 'PATCH', { firstName: 'Di', lastName: 'Hand', department: 'Office' });
  assert.deepEqual(await has(), ['Ana Now', 'Bo Later', 'Cy Other'], 'and gone when it no longer applies');
  await t.call(t.manager, `/api/training/lists/${lathe.id}`, 'PATCH', { users: [{ departmentId: dept.id }, { jobTypeId: t.operator.id }] });
  await t.call(t.manager, `/api/training/profiles/${di}`, 'PATCH', { firstName: 'Di', lastName: 'Hand', department: 'Office', jobTypeId: t.operator.id });
  assert.deepEqual(await has(), ['Ana Now', 'Bo Later', 'Cy Other', 'Di Hand', 'Sam Operator'], 'by job type as well, also for Sam, who had that job already');
});

test('training finished under somebody else’s name is taken back with “Not you?”, by the sign-in that finished it only', async () => {
  const t = await signInFixture();
  const b = await t.add({ firstName: 'Employee', middleName: 'b', lastName: 'Test' });
  const record = async () => t.env.DB.prepare('SELECT ta.status, ta.completed_at, ta.score, ta.signed_via, (SELECT status FROM tasks WHERE id=ta.task_id) AS task, (SELECT group_concat(c.status) FROM employee_certifications c WHERE c.training_assignment_id=ta.id) AS certificates, (SELECT COUNT(*) FROM training_quiz_attempts q WHERE q.assignment_id=ta.id) AS tries FROM training_assignments ta WHERE ta.employee_user_id=?').bind(b).first();
  const finish = async (session) => {
    for (const action of ['OPENED', 'REVIEWED']) await t.raw(`training-session/materials/${t.material.id}`, { method: 'POST', session, body: { action, viewed: [[0, 1]], acknowledged: true, revisionId: t.material.revisionId } });
    const { attempt } = (await t.raw(`training-session/quizzes/${t.quizId}/attempts`, { method: 'POST', session, body: {} })).body;
    await t.raw(`training-session/quiz-attempts/${attempt.id}/submit`, { method: 'POST', session, body: { answers: QUIZ_RIGHT } });
    return t.raw('training-session/complete', { method: 'POST', session, body: { acknowledged: true } });
  };
  const notMe = (session, keep) => t.raw('training-session/not-me', { method: 'POST', session, body: { keep } });
  // Somebody only signs in, in the meantime, and never finishes anything.
  const bystander = (await t.start('Employee', 'Test')).session;
  await new Promise((resolve) => setTimeout(resolve, 5));
  const wrong = (await t.start('Employee', 'Test')).session;
  assert.equal((await finish(wrong)).body.assignment.status, 'VERIFIED');
  assert.deepEqual([(await record()).status, (await record()).certificates], ['VERIFIED', 'ACTIVE']);
  assert.equal((await notMe(bystander)).response.status, 409, 'what somebody else finished is not theirs to take back');
  // The same device recognizes it when the name is typed again; another one does not.
  const again = async (session) => (await t.raw(`training/${t.token}/start`, { method: 'POST', session, body: { firstName: 'Employee', lastName: 'Test' } })).body;
  assert.deepEqual([(await again(wrong)).here, (await again(bystander)).here, (await again('')).here], [true, false, false]);
  assert.deepEqual((await notMe(wrong)).body, { name: 'Employee b Test', undone: true });
  assert.deepEqual({ ...(await record()) }, { status: 'ASSIGNED', completed_at: null, score: null, signed_via: null, task: 'OPEN', certificates: 'REVOKED', tries: 0 });
  assert.equal((await t.raw('training-session', { session: wrong })).response.status, 401);
  // The right person takes it and gets a certificate of their own. Signing out afterwards can leave it as it is.
  const right = (await t.start('Employee', 'Test')).session;
  assert.equal((await finish(right)).body.assignment.status, 'VERIFIED');
  assert.deepEqual((await notMe(right, true)).body, { name: 'Employee b Test', undone: false });
  assert.deepEqual([(await record()).status, (await record()).certificates.split(',').sort()], ['VERIFIED', ['ACTIVE', 'REVOKED']]);
});

test('training that comes with equipment is assigned to the departments and job types that use it', async () => {
  const t = await rosterFixture();
  const press = (await t.createCourse({ title: 'Hydraulic press safety' }, null)).course, crane = (await t.createCourse({ title: 'Crane signals' }, null)).course;
  const everyone = (await t.createCourse({ title: 'Orientation' }, null)).course;
  const manufacturing = await t.item('DEPARTMENT', 'Manufacturing'), office = await t.item('DEPARTMENT', 'Office');
  const add = async (firstName, departmentId, jobTypeId) => (await t.call(t.manager, '/api/training/people', 'POST', { firstName, lastName: 'Test', departmentId, jobTypeId })).body.profile;
  const [both, otherDepartment, otherJob] = [await add('Ada', manufacturing.id, t.operator.id), await add('Ben', office.id, t.operator.id), await add('Cal', manufacturing.id, t.clerk.id)];
  // Every record there is, also the ones taken back, so nothing that went to the wrong person goes unnoticed.
  const ledger = async (course) => Object.fromEntries((await t.env.DB.prepare('SELECT u.name, ta.status, ta.withdrawn_at FROM training_assignments ta JOIN users u ON u.id=ta.employee_user_id WHERE ta.course_id=? ORDER BY u.name, ta.created_at, ta.rowid').bind(course.id).all()).results.map((a) => [a.name, a.withdrawn_at ? 'TAKEN BACK' : a.status]));

  // The situation that went wrong: a training everybody was assigned is the one that comes with the press.
  const all = { 'Dana Trainer': 'ASSIGNED', 'Lee Coworker': 'ASSIGNED', 'Sam Operator': 'ASSIGNED', 'Ada Test': 'ASSIGNED', 'Ben Test': 'ASSIGNED', 'Cal Test': 'ASSIGNED' };
  assert.equal((await t.patch(everyone.id, { assignMode: 'EVERYONE' })).body.assigned, 6);
  assert.deepEqual(await ledger(everyone), all);
  const begun = (await t.held(t.coworker)).find((a) => a.courseId === everyone.id);
  await t.env.DB.prepare("UPDATE training_assignments SET status='IN_PROGRESS' WHERE id=?").bind(begun.id).run();
  await t.env.DB.prepare("UPDATE training_assignments SET source='MANUAL' WHERE course_id=? AND employee_user_id=?").bind(everyone.id, t.employee.id).run();

  let r = await t.call(t.manager, '/api/training/lists', 'POST', { type: 'EQUIPMENT', name: 'Hydraulic Metal Press', users: [{ departmentId: manufacturing.id, jobTypeId: t.operator.id }, { departmentId: manufacturing.id, jobTypeId: t.operator.id }, {}], courseIds: [press.id, everyone.id] });
  assert.deepEqual([r.response.status, r.body.assigned, r.body.withdrawn, r.body.item.users, r.body.item.courseIds.sort()], [201, 1, 3, [{ departmentId: manufacturing.id, jobTypeId: t.operator.id }], [press.id, everyone.id].sort()]);
  const equipment = r.body.item;
  assert.deepEqual(await ledger(press), { 'Ada Test': 'ASSIGNED' }, 'only the one press operator in manufacturing');
  assert.deepEqual(await ledger(everyone), { ...all, 'Dana Trainer': 'TAKEN BACK', 'Ben Test': 'TAKEN BACK', 'Cal Test': 'TAKEN BACK', 'Lee Coworker': 'IN_PROGRESS' }, 'who needs it, has begun, or was given it by hand keeps it; the others lose it');
  assert.equal((await t.call(t.manager, `/api/training/courses/${everyone.id}`)).body.course.assignMode, 'AUTO');
  assert.ok((await t.call(t.manager, '/api/training')).body.profiles.find((p) => p.userId === both.userId).roleEquipmentIds.includes(equipment.id));
  await worker.scheduled({}, t.env, null);
  assert.deepEqual([await ledger(press), (await ledger(everyone))['Ben Test']], [{ 'Ada Test': 'ASSIGNED' }, 'TAKEN BACK'], 'the schedule does not bring anybody back in');
  // New people are not swept up either.
  await add('Dee', office.id, t.clerk.id);
  assert.equal((await ledger(everyone))['Dee Test'], undefined);

  // Someone who moves into the job gets it, also when it was taken back before; moving out takes it back.
  const move = (departmentId, jobTypeId) => t.call(t.manager, `/api/training/profiles/${otherDepartment.userId}`, 'PATCH', { departmentId, jobTypeId });
  r = await move(manufacturing.id, t.operator.id);
  assert.equal(r.body.assigned, 2);
  assert.deepEqual([(await ledger(press))['Ben Test'], (await ledger(everyone))['Ben Test']], ['ASSIGNED', 'ASSIGNED']);
  r = await move(office.id, t.operator.id);
  assert.deepEqual([r.body.withdrawn, (await ledger(press))['Ben Test']], [2, 'TAKEN BACK']);
  await move(manufacturing.id, t.operator.id);
  // A manager's waiver is a decision about that person, and holds.
  const waived = (await t.call(t.manager, '/api/training')).body.assignments.find((a) => a.courseId === press.id && a.employeeUserId === both.userId);
  await t.call(t.manager, `/api/training/assignments/${waived.id}`, 'PATCH', { status: 'WAIVED', waiverReason: 'Trained on this press elsewhere.' });
  await worker.scheduled({}, t.env, null);
  assert.equal((await t.env.DB.prepare('SELECT COUNT(*) AS n FROM training_assignments WHERE course_id=? AND employee_user_id=?').bind(press.id, both.userId).first()).n, 1);
  assert.equal((await ledger(press))['Ada Test'], 'WAIVED');
  const progress = (await t.call(t.manager, '/api/training')).body.courseProgress.find((c) => c.courseId === press.id);
  assert.deepEqual([progress.assigned, progress.waived, progress.withdrawn], [1, 1, 1], 'waived and taken back are counted, apart from each other');
  // Given back by a manager, it is by hand from then on and stays.
  const back = (await t.env.DB.prepare('SELECT id FROM training_assignments WHERE course_id=? AND withdrawn_at IS NOT NULL AND employee_user_id=?').bind(everyone.id, otherJob.userId).first()).id;
  await t.call(t.manager, `/api/training/assignments/${back}`, 'PATCH', { status: 'ASSIGNED' });
  await worker.scheduled({}, t.env, null);
  assert.equal((await ledger(everyone))['Cal Test'], 'ASSIGNED');

  // The whole department, when that is who uses it.
  const edit = (body) => t.call(t.manager, `/api/training/lists/${equipment.id}`, 'PATCH', body);
  assert.equal((await edit({ users: [{ departmentId: manufacturing.id }], courseIds: [press.id, crane.id] })).body.assigned, 4, 'one more person for the press, three for the crane');
  assert.deepEqual(await ledger(crane), { 'Ada Test': 'ASSIGNED', 'Ben Test': 'ASSIGNED', 'Cal Test': 'ASSIGNED' });

  // Equipment one person uses besides their job comes from the same list, with its training.
  const extra = (await t.call(t.manager, `/api/training/profiles/${t.coworker.id}`, 'PATCH', { equipmentIds: [equipment.id] })).body;
  assert.deepEqual([extra.assigned, extra.profile.equipmentIds, (await ledger(crane))['Lee Coworker']], [2, [equipment.id], 'ASSIGNED']);
  const count = async () => (await t.env.DB.prepare("SELECT COUNT(*) AS n FROM training_equipment WHERE name LIKE 'hydraulic metal press'").first()).n;
  await t.call(t.manager, `/api/training/profiles/${t.coworker.id}`, 'PATCH', { equipmentTags: ['hydraulic metal PRESS', 'Band saw'] });
  assert.equal(await count(), 1, 'typing a name that exists uses the one on the list');
  assert.ok((await t.call(t.manager, '/api/training/lists')).body.lists.some((l) => l.type === 'EQUIPMENT' && l.name === 'Band saw'), 'and a new one joins it for everybody');

  // Taking training off equipment never turns it into training for everybody.
  await edit({ courseIds: [crane.id] });
  r = await t.call(t.manager, `/api/training/courses/${press.id}`);
  assert.deepEqual([r.body.course.assignMode, r.body.groups.length, (await ledger(press))['Dana Trainer']], ['MANUAL', 0, undefined]);
  assert.deepEqual(await ledger(press), { 'Ada Test': 'WAIVED', 'Ben Test': 'TAKEN BACK', 'Cal Test': 'TAKEN BACK', 'Lee Coworker': 'TAKEN BACK' });
  assert.equal((await edit({ courseIds: ['nope'] })).body.code, 'INVALID_COURSE');
  assert.equal((await t.call(t.employee, `/api/training/lists/${equipment.id}`, 'PATCH', { users: [] })).response.status, 403);
  assert.equal((await t.call(t.manager, `/api/training/lists/${manufacturing.id}`, 'DELETE')).body.code, 'LIST_ITEM_IN_USE');
});

const csvOf = (rows) => [['Employee ID', 'First Name', 'Middle Name', 'Last Name', 'Work Email', 'Job Title', 'Department', 'Location', 'Manager', 'Start Date', 'Last Day', 'Status'], ...rows].map((row) => row.map((cell) => `"${cell ?? ''}"`).join(',')).join('\n');
const daysFromNow = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

async function syncFixture(config = {}) {
  const t = await rosterFixture();
  const source = { rows: [], status: 200, calls: [] };
  t.env.INTEGRATION_FETCH = async (url, init) => { source.calls.push({ url, init }); return source.status === 200 ? new Response(csvOf(source.rows)) : new Response('no', { status: source.status }); };
  const body = { source: 'REPORT', name: 'HR list', config: { url: 'https://hr.example.com/staff.csv', auth: 'BEARER', ...config }, secret: 'very-secret-token', timeZone: 'America/Chicago' };
  const preview = () => t.call(t.manager, '/api/employee-sync/preview', 'POST', body);
  const connect = async () => { const r = await t.call(t.manager, '/api/employee-sync', 'POST', body); assert.equal(r.response.status, 201, JSON.stringify(r.body)); return r.body.connectionId; };
  const reviews = async () => (await t.call(t.manager, '/api/employee-reviews')).body.items.map((x) => ({ ...x, entry: { ...x.entry, name: [x.entry.firstName, x.entry.lastName].filter(Boolean).join(' ') } }));
  const settle = (items) => t.call(t.manager, '/api/employee-reviews', 'POST', { items });
  // What the sync says, and next to it what the review page shows afterwards.
  const run = async (id) => { const r = await t.call(t.manager, `/api/employee-sync/${id}/run`, 'POST', {}); assert.equal(r.response.status, 200, JSON.stringify(r.body)); return { ...r.body.summary, review: await reviews() }; };
  const list = async () => new Map((await peopleList(t)).map((p) => [p.name, p]));
  // Settles entries the way the review page does, and syncs again: what was decided has to hold.
  const decide = async (id, decisions) => {
    const waiting = await reviews(), item = (externalId) => waiting.find((x) => x.externalId === externalId)?.id || 'gone';
    const r = await settle(decisions.map(({ externalId, userId }) => ({ id: item(externalId), action: userId ? 'MATCH' : 'NEW', userId, moveEmployeeId: true })));
    return r.response.status === 200 ? { response: r.response, body: { ...r.body, summary: await run(id) } } : r;
  };
  // Who everybody is and what they were trained in. Nothing about training may move in a sync.
  const training = async () => Object.fromEntries((await t.env.DB.prepare('SELECT id, employee_user_id FROM training_assignments').all()).results.map((a) => [a.id, a.employee_user_id]));
  return { ...t, source, body, preview, connect, run, list, decide, reviews, settle, training };
}

test('an employee sync fills the list from a shared file, previews first, and changes nobody twice', async () => {
  const t = await syncFixture();
  const kim = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Kim', lastName: 'Park' })).body.profile;
  t.source.rows = [
    ['HR-1', 'Samuel', '', 'Operator', 'sam@example.com', 'Press operator', 'Press', 'North', 'Dana Trainer'], ['HR-2', 'Kim', '', 'Park', 'kim@example.com', 'Packer', 'Shipping', 'Dock 9', 'HR-1', '05/01/2023'],
    ['HR-3', 'Maria', '', 'Lopez', '', '', '', '', 'sam@example.com'], ['HR-4', 'Maria', '', 'Lopez', '', '', '', '', 'Park, Kim'], ['HR-5', 'Gone', '', 'Already', '', '', '', '', '', '', '2020-01-01']
  ];
  const before = JSON.stringify(await peopleList(t));
  let r = await t.preview();
  assert.equal(r.response.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.summary.total, r.body.summary.added, r.body.summary.changed, r.body.columns.lastDay, r.body.headings.length], [5, 2, 1, 'Last Day', 12]);
  assert.deepEqual([r.body.summary.waiting, r.body.changes.find((c) => c.change === 'REVIEW')], [1, { key: 'id:hr-2|kim park', name: 'Kim Park', change: 'REVIEW', details: 'Could be Kim Park' }], 'a shared name alone is a question, not a match');
  assert.match(r.body.summary.problems.join(), /not set up here: Dock 9/);
  assert.deepEqual(r.body.changes.filter((c) => c.change === 'NEW').map((c) => c.name), ['Maria Lopez', 'Maria Lopez']);
  assert.equal(JSON.stringify(await peopleList(t)), before, 'a preview changes nothing');

  const id = await t.connect();
  let summary = await t.run(id);
  assert.deepEqual([summary.added, summary.changed, summary.unchanged, summary.leaving, summary.waiting], [2, 1, 0, 0, 1]);
  assert.deepEqual([(await t.list()).get('Kim Park').employeeId, (await t.list()).get('Kim Park').department], [kim.systemEmployeeId, ''], 'nothing changes until somebody decides');
  r = await t.decide(id, [{ externalId: 'HR-2', userId: kim.userId }]);
  assert.deepEqual([r.response.status, r.body.summary.waiting, r.body.summary.changed], [200, 0, 0]);
  let people = await t.list();
  assert.deepEqual([people.get('Sam Operator').userId, people.get('Sam Operator').employeeId, people.get('Sam Operator').department, people.get('Sam Operator').managerName], [t.employee.id, 'HR-1', 'Press', 'Dana Trainer'], 'matched by email; the account keeps its own display name');
  assert.deepEqual([people.get('Kim Park').userId, people.get('Kim Park').employeeId, people.get('Kim Park').managerName, people.get('Kim Park').email, people.get('Kim Park').status], [kim.userId, 'HR-2', 'Sam Operator', 'kim@example.com', 'NO_LOGIN'], 'matched by the administrator');
  assert.deepEqual((await peopleList(t)).filter((p) => p.name === 'Maria Lopez').map((p) => p.managerName).sort(), ['Kim Park', 'Sam Operator']);
  assert.ok((await t.call(t.manager, '/api/training/lists')).body.lists.some((l) => l.type === 'DEPARTMENT' && l.name === 'Shipping'), 'new departments join the list');
  summary = await t.run(id);
  assert.deepEqual([summary.added, summary.changed, summary.unchanged], [0, 0, 4], 'syncing again changes nobody');

  // The credential is used, encrypted at rest, and never sent back.
  assert.equal(new Headers(t.source.calls.at(-1).init.headers).get('authorization'), 'Bearer very-secret-token');
  const stored = await t.env.DB.prepare('SELECT * FROM integration_connections WHERE id=?').bind(id).first();
  assert.ok(stored.secret_ciphertext && !JSON.stringify(stored).includes('very-secret'));
  r = await t.call(t.manager, '/api/employee-sync');
  assert.ok(r.body.connections[0].hasSecret && r.body.connections[0].lastSyncedAt && !JSON.stringify(r.body).includes('very-secret'));
  assert.ok(r.body.sources.length >= 9);

  // A person is followed through a new ID, name, and email.
  t.source.rows[1] = ['HR-2', 'Kim', '', 'Park-Reyes', 'kim.reyes@example.com', 'Packer', '', '', '', '05/01/2023'];
  await t.run(id);
  people = await t.list();
  assert.deepEqual([people.get('Kim Park-Reyes').userId, people.get('Kim Park-Reyes').department, people.get('Kim Park-Reyes').managerName], [kim.userId, 'Shipping', 'Sam Operator'], 'blank cells leave what is there');

  // Failures are kept with the source and leave people alone.
  t.source.status = 401;
  r = await t.call(t.manager, `/api/employee-sync/${id}/run`, 'POST', {});
  assert.match(r.body.error, /hr\.example\.com refused access/);
  assert.match((await t.call(t.manager, '/api/employee-sync')).body.connections[0].lastError, /refused access/);
  assert.equal((await peopleList(t)).length, people.size + 1);

  // The schedule picks it up when it is due, unless it is paused.
  t.source.status = 200;
  t.source.rows.push(['HR-9', 'Nia', '', 'New']);
  assert.equal((await t.call(t.manager, `/api/employee-sync/${id}`, 'PATCH', { paused: true, config: { everyHours: 1 } })).response.status, 200);
  await t.env.DB.prepare("UPDATE integration_sync_cursors SET next_sync_at=datetime('now','-1 minute')").run();
  await worker.scheduled({}, t.env, null);
  assert.ok(!(await t.list()).has('Nia New'));
  await t.call(t.manager, `/api/employee-sync/${id}`, 'PATCH', { paused: false });
  await worker.scheduled({}, t.env, null);
  assert.ok((await t.list()).has('Nia New'));
  assert.equal((await t.call(t.manager, `/api/employee-sync/${id}`, 'DELETE')).response.status, 200);
  assert.ok((await t.list()).has('Nia New'), 'people stay when a source is removed');
});

test('a sync ends access on the last day, and never removes the owner or half the company by mistake', async () => {
  const t = await syncFixture({ whenMissing: 'REMOVE' });
  const staff = Array.from({ length: 12 }, (_, i) => [`W-${i}`, `Worker${i}`, '', 'Team']);
  const sam = (lastDay = '', status = 'Active') => ['HR-1', 'Sam', '', 'Operator', 'sam@example.com', '', '', 'North', '', '', lastDay, status];
  t.source.rows = [sam(daysFromNow(40)), ['HR-0', 'Dana', '', 'Trainer', 'dana@example.com', '', '', '', '', '', '2020-01-01', 'Terminated'], ...staff];
  const id = await t.connect();
  let summary = await t.run(id);
  assert.match(summary.problems.join(), /Dana Trainer is the organization owner and keeps access/);
  assert.equal((await t.list()).get('Sam Operator').lastDay, daysFromNow(40));
  assert.equal((await t.call(t.employee, '/api/training')).response.status, 200, 'access continues until then');
  t.source.rows[0] = sam();
  await t.run(id);
  assert.equal((await t.list()).get('Sam Operator').lastDay, null, 'HR took the last day back');
  await t.call(t.manager, `/api/training/profiles/${t.employee.id}`, 'PATCH', { firstName: 'Sam', lastName: 'Operator', lastDay: daysFromNow(60) });
  await t.run(id);
  assert.equal((await t.list()).get('Sam Operator').lastDay, daysFromNow(60), 'a last day set here stays when HR has none');
  t.source.rows[0] = sam('', 'Terminated');
  summary = await t.run(id);
  assert.match(summary.problems[0], /^1 row says in “[^”]+” that the person is not active, but has no last day/);
  assert.deepEqual([summary.leaving, (await t.call(t.employee, '/api/training')).response.status], [0, 200], 'a status column says nothing; the last day does');
  t.source.rows[0] = sam(daysFromNow(-1)); // Past in every time zone.
  summary = await t.run(id);
  assert.equal(summary.leaving, 1);
  assert.equal((await t.call(t.employee, '/api/training')).response.status, 403, 'the last day has come');
  assert.equal((await t.call({ cookie: '' }, '/api/auth/login', 'POST', { email: 'sam@example.com', password: 'EmployeePassword123' })).body.code, 'NO_ACTIVE_ORG');

  t.source.rows = t.source.rows.filter((row) => row[0] !== 'W-3');
  summary = await t.run(id);
  assert.deepEqual([summary.leaving, (await t.list()).has('Worker3 Team')], [1, false], 'no longer listed');
  const all = t.source.rows;
  t.source.rows = all.slice(0, 4);
  summary = await t.run(id);
  assert.match(summary.problems.join(), /missing from the list all at once/);
  assert.equal((await t.list()).size, 13);
  t.source.rows = [...all, ['W-3', 'Worker3', '', 'Team']];
  await t.run(id);
  assert.ok((await t.list()).has('Worker3 Team'), 'someone rehired comes back');
});

test('columns that cannot be recognised can be matched by hand, and a swapped employee ID is followed', async () => {
  const t = await syncFixture();
  t.env.INTEGRATION_FETCH = async () => new Response('Vorname,Nachname,Nr\nAna,Flores,7\nBo,Reed,8\n');
  let r = await t.preview();
  assert.deepEqual([r.response.status, r.body.summary, r.body.headings], [200, null, ['Vorname', 'Nachname', 'Nr']]);
  t.body.config.columns = { firstName: 'Vorname', lastName: 'Nachname', employeeId: 'Nr' };
  r = await t.preview();
  assert.equal(r.body.summary.added, 2);
  await t.run(await t.connect());
  assert.equal((await t.list()).get('Ana Flores').employeeId, '7');
  const before = await t.list();
  const id = (await t.call(t.manager, '/api/employee-sync')).body.connections[0].id;
  const ids = Object.fromEntries([...before].map(([name, p]) => [name, p.userId]));
  t.env.INTEGRATION_FETCH = async () => new Response('Vorname,Nachname,Nr\nAna,Flores,8\nBo,Reed,7\n');
  // The IDs say one thing and the names another. Only a person can tell which of them was corrected.
  let summary = await t.run(id);
  assert.deepEqual([summary.waiting, summary.changed, (await t.list()).get('Ana Flores').employeeId], [2, 0, '7']);
  assert.deepEqual(summary.review.map((x) => [x.entry.name, x.candidates.map((c) => [c.name, c.reason]).sort()]), [['Ana Flores', [['Ana Flores', 'NAME_OTHER_ID'], ['Bo Reed', 'SAME_ID']]], ['Bo Reed', [['Ana Flores', 'SAME_ID'], ['Bo Reed', 'NAME_OTHER_ID']]]]);
  assert.equal((await t.decide(id, [{ externalId: '8', userId: ids['Ana Flores'] }, { externalId: '7', userId: ids['Ana Flores'] }])).body.code, 'MATCHED_TWICE');
  assert.equal((await t.decide(id, [{ externalId: '8', userId: 'nobody' }])).body.code, 'REVIEW_CHANGED');
  assert.equal((await t.decide(id, [{ externalId: '12', userId: ids['Ana Flores'] }])).body.code, 'REVIEW_CHANGED');
  assert.equal((await t.decide(id, [])).body.code, 'INVALID_REVIEW');
  summary = (await t.decide(id, [{ externalId: '8', userId: ids['Ana Flores'] }, { externalId: '7', userId: ids['Bo Reed'] }])).body.summary;
  let people = await t.list();
  assert.deepEqual([people.get('Ana Flores').employeeId, people.get('Bo Reed').employeeId, people.size, summary.problems, summary.waiting], ['8', '7', 5, [], 0]);
  assert.deepEqual(['Ana Flores', 'Bo Reed'].map((n) => people.get(n).userId), ['Ana Flores', 'Bo Reed'].map((n) => ids[n]), 'each person keeps their own training record');
  assert.equal((await t.run(id)).waiting, 0, 'and it is not asked again');

  // An ID typed in here for the wrong person goes to the right one, and nobody is renamed.
  const kim = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Kim', lastName: 'Park', hrEmployeeId: '9' })).body.profile;
  t.env.INTEGRATION_FETCH = async () => new Response('Vorname,Nachname,Nr\nAna,Flores,8\nBo,Reed,7\nLou,Vega,9\n');
  summary = await t.run(id);
  assert.deepEqual(summary.review.map((x) => [x.entry.name, x.candidates[0].name, x.candidates[0].reason]), [['Lou Vega', 'Kim Park', 'SAME_ID']]);
  const settled = await t.decide(id, [{ externalId: '9', userId: null }]);
  people = await t.list();
  assert.deepEqual([people.get('Lou Vega').employeeId, people.get('Kim Park').userId, people.get('Kim Park').employeeId], ['9', kim.userId, kim.systemEmployeeId]);
  assert.match(settled.body.problems.join(), /Employee ID 9 goes to Lou Vega\. Kim Park had it here\./);
  // Kim's real ID arrives later and replaces the one this app gave her.
  t.env.INTEGRATION_FETCH = async () => new Response('Vorname,Nachname,Nr\nAna,Flores,8\nBo,Reed,7\nLou,Vega,9\nKim,Park,10\n');
  assert.equal((await t.run(id)).review[0].candidates[0].reason, 'NAME_ONLY');
  summary = (await t.decide(id, [{ externalId: '10', userId: kim.userId }])).body.summary;
  people = await t.list();
  assert.deepEqual([people.get('Kim Park').employeeId, people.get('Kim Park').userId, summary.added, people.size], ['10', kim.userId, 0, 7]);
  // Another ID under the same name: a correction, or a second Kim Park. That is asked, and until then she counts as listed.
  t.env.INTEGRATION_FETCH = async () => new Response('Vorname,Nachname,Nr\nAna,Flores,8\nBo,Reed,7\nLou,Vega,9\nKim,Park,11\n');
  summary = await t.run(id);
  assert.deepEqual([(await t.list()).get('Kim Park').employeeId, summary.added, summary.missing, summary.review[0].candidates[0].reason], ['10', 0, 0, 'NAME_OTHER_ID']);
  await t.decide(id, [{ externalId: '11', userId: kim.userId }]);
  assert.deepEqual([(await t.list()).get('Kim Park').employeeId, (await t.list()).get('Kim Park').userId], ['11', kim.userId]);
});

// ---- Employee IDs, namesakes and training records together ----

// People who have done training here, and a list from HR that says something about them.
async function recordsFixture(config = {}) {
  const t = await syncFixture(config);
  const { course } = await t.createCourse({ title: 'Press safety' }, null);
  const person = async (firstName, lastName, more = {}) => {
    const profile = (await t.call(t.manager, '/api/training/people', 'POST', { firstName, lastName, allowSameName: true, ...more })).body.profile;
    const assignment = (await t.call(t.manager, '/api/training/assignments', 'POST', { employeeUserId: profile.userId, courseId: course.id })).body.assignment;
    await t.env.DB.prepare("UPDATE training_assignments SET status='VERIFIED', completed_at='2026-01-05T10:00:00.000Z', acknowledgment_text=? WHERE id=?").bind(`signed by ${firstName} ${lastName} ${more.hrEmployeeId || ''}`.trim(), assignment.id).run();
    return { ...profile, assignmentId: assignment.id };
  };
  const row = (id, name, email = '', more = {}) => { const [first, ...last] = name.split(' '); return [id, first, more.middle || '', last.join(' '), email, more.job || '', more.department || '', '', more.manager || '', more.start || '', more.lastDay || '', more.status || '']; };
  const sync = async (id, ...rows) => { t.source.rows = rows; return t.run(id); };
  const who = async (userId) => (await peopleList(t)).find((p) => p.userId === userId);
  // Every certificate-relevant record is still with the person who earned it.
  const intact = async (...people) => { const owners = await t.training(); for (const p of people) assert.equal(owners[p.assignmentId], p.userId, `${p.userName}'s training`); };
  return { ...t, course, person, row, sync, who, intact };
}

test('two employees with one name keep their own HR ID and training, whatever order things arrive in', async () => {
  const t = await recordsFixture();
  const older = await t.person('Maria', 'Lopez', { email: 'maria.lopez@example.com' }), newer = await t.person('Maria', 'Lopez', { email: 'mlopez2@example.com' });
  const id = (t.source.rows = [t.row('1042', 'Maria Lopez', 'maria.lopez@example.com'), t.row('2001', 'Maria Lopez', 'mlopez2@example.com')], await t.connect());
  let summary = await t.run(id);
  assert.deepEqual([summary.waiting, summary.added, (await t.who(older.userId)).employeeId, (await t.who(newer.userId)).employeeId], [0, 0, '1042', '2001']);
  // The other way around, and without the emails.
  summary = await t.sync(id, t.row('2001', 'Maria Lopez'), t.row('1042', 'Maria Lopez'));
  assert.deepEqual([summary.waiting, summary.unchanged, (await t.who(older.userId)).employeeId, (await t.who(newer.userId)).employeeId], [0, 2, '1042', '2001']);
  // A third one is hired: neither of the others fits, so she is added without asking, and takes nobody's record.
  summary = await t.sync(id, t.row('3000', 'Maria Lopez', 'm3@example.com'), t.row('2001', 'Maria Lopez'), t.row('1042', 'Maria Lopez'));
  assert.deepEqual([summary.added, summary.waiting], [1, 0]);
  // One leaves the list and another namesake appears on the same day. That used to be read as a new ID for the same person.
  summary = await t.sync(id, t.row('3000', 'Maria Lopez', 'm3@example.com'), t.row('2001', 'Maria Lopez'), t.row('4000', 'Maria Lopez', 'm4@example.com'));
  assert.deepEqual([summary.waiting, summary.review[0].candidates.map((c) => [c.userId, c.reason, c.trainings])], [1, [[older.userId, 'NAME_OTHER_ID', 1]]]);
  assert.equal((await t.who(older.userId)).employeeId, '1042');
  summary = (await t.decide(id, [{ externalId: '4000', userId: null }])).body.summary;
  assert.deepEqual([summary.added, summary.waiting, (await peopleList(t)).filter((p) => p.name === 'Maria Lopez').map((p) => p.employeeId).sort()], [0, 0, ['1042', '2001', '3000', '4000']]);
  assert.equal((await t.run(id)).waiting, 0, 'it is settled');
  await t.intact(older, newer);
  // Two rows with a name and nothing else cannot be told apart, so neither is used.
  summary = await t.sync(id, t.row('', 'Pat Doe'), t.row('', 'Pat Doe'), t.row('2001', 'Maria Lopez'));
  assert.deepEqual([summary.total, summary.waiting, (await t.list()).has('Pat Doe')], [3, 2, false]);
  assert.ok(summary.review.every((x) => /Pat Doe is listed 2 times without an employee ID or email/.test(x.problem)));
  summary = await t.sync(id, t.row('2001', 'Maria Lopez'), t.row('2001', 'Bo Reed'), t.row('3000', 'Maria Lopez', 'm3@example.com'));
  assert.deepEqual(summary.review.map((x) => [x.entry.name, x.problem]), [['Maria Lopez', 'Maria Lopez and Bo Reed are listed with employee ID 2001. Correct the ones that are wrong.'], ['Bo Reed', 'Maria Lopez and Bo Reed are listed with employee ID 2001. Correct the ones that are wrong.']]);
  assert.deepEqual([(await t.who(newer.userId)).name, (await t.list()).has('Bo Reed')], ['Maria Lopez', false]);
});

test('a new name, a new email, or both at once stay with the same person and their training', async () => {
  const t = await recordsFixture();
  const maria = await t.person('Maria', 'Lopez', { email: 'maria.lopez@example.com', startDate: '2020-03-02' }), ana = await t.person('Ana', 'Flores', { email: 'ana@example.com' });
  t.source.rows = [t.row('1042', 'Maria Lopez', 'maria.lopez@example.com'), t.row('1043', 'Ana Flores', 'ana@example.com')];
  const id = await t.connect();
  await t.run(id);
  // Married: last name and email in one go. The same ID and start date make it certain.
  let summary = await t.sync(id, t.row('1042', 'Maria Smith', 'maria.smith@example.com', { start: '03/02/2020' }), t.row('1043', 'Ana Flores', 'ana.flores@example.com'));
  assert.deepEqual([summary.changed, summary.waiting, summary.added], [2, 0, 0]);
  assert.deepEqual([(await t.who(maria.userId)).name, (await t.who(maria.userId)).email, (await t.who(ana.userId)).email], ['Maria Smith', 'maria.smith@example.com', 'ana.flores@example.com']);
  // An older export with the previous name and address still finds her, even without the ID.
  summary = await t.sync(id, t.row('', 'Maria Lopez', 'maria.lopez@example.com'), t.row('1043', 'Ana Flores', 'ana.flores@example.com'));
  assert.deepEqual([summary.added, summary.waiting, (await t.who(maria.userId)).employeeId], [0, 0, '1042']);
  await t.sync(id, t.row('1042', 'Maria Smith', 'maria.smith@example.com'), t.row('1043', 'Ana Flores', 'ana.flores@example.com'));
  // A legal change of the whole name and the address: with the start date it is certain, without it somebody is asked.
  summary = await t.sync(id, t.row('1042', 'Mario Reyes', 'mario@example.com', { start: '2020-03-02' }), t.row('1043', 'Alex Stone', 'alex@example.com'));
  assert.equal((await t.who(maria.userId)).name, 'Mario Reyes');
  assert.deepEqual([summary.review.length, summary.review[0].candidates[0].userId, summary.review[0].candidates[0].reason, (await t.who(ana.userId)).name], [1, ana.userId, 'SAME_ID', 'Ana Flores']);
  await t.decide(id, [{ externalId: '1043', userId: ana.userId }]);
  assert.deepEqual([(await t.who(ana.userId)).name, (await t.who(ana.userId)).email, (await t.run(id)).waiting], ['Alex Stone', 'alex@example.com', 0]);
  await t.intact(maria, ana);
  // A decision is about what the entry said. When the line names somebody else the next time, that is asked again.
  await t.sync(id, t.row('1042', 'Zoe Hart', 'zoe@example.com'), t.row('1043', 'Alex Stone', 'alex@example.com'));
  t.source.rows = [t.row('1042', 'Ivan Petrov', 'ivan@example.com'), t.row('1043', 'Alex Stone', 'alex@example.com')];
  summary = (await t.decide(id, [{ externalId: '1042', userId: maria.userId }])).body.summary;
  assert.deepEqual([summary.waiting, (await t.who(maria.userId)).name], [1, 'Zoe Hart']);

  // The same by hand: a name and email changed here are recognized when HR still has the old ones.
  const bo = await t.person('Bo', 'Reed', { email: 'bo@example.com' });
  await t.call(t.manager, `/api/training/profiles/${bo.userId}`, 'PATCH', { firstName: 'Bo', lastName: 'Carter', email: 'bo.carter@example.com', hrEmployeeId: '' });
  summary = await t.sync(id, t.row('1050', 'Bo Reed', 'bo@example.com'), t.row('1043', 'Alex Stone', 'alex@example.com'));
  assert.deepEqual([summary.added, summary.waiting, (await t.who(bo.userId)).employeeId], [0, 0, '1050']);
  await t.intact(bo);
});

test('an employee ID that moves to somebody else never takes training along', async () => {
  const t = await recordsFixture({ whenMissing: 'REMOVE' });
  const maria = await t.person('Maria', 'Lopez', { email: 'maria@example.com' }), kim = await t.person('Kim', 'Park', { hrEmployeeId: '9' }), zero = await t.person('Zed', 'Null', { hrEmployeeId: '00123' });
  t.source.rows = [t.row('1042', 'Maria Lopez', 'maria@example.com'), t.row('123', 'Zed Null')];
  const id = await t.connect();
  let summary = await t.run(id);
  assert.deepEqual([summary.waiting, (await t.who(zero.userId)).employeeId], [0, '123'], 'zeros lost in Excel, and the name agrees');
  // She leaves, and HR gives her ID to somebody new.
  await t.sync(id, t.row('1042', 'Maria Lopez', 'maria@example.com', { lastDay: '2026-02-01' }), t.row('123', 'Zed Null'));
  assert.equal(await t.who(maria.userId), undefined);
  summary = await t.sync(id, t.row('1042', 'Bo Reed', 'bo@example.com', { start: '2026-03-01' }), t.row('123', 'Zed Null'));
  assert.deepEqual([summary.added, summary.review[0].candidates.map((c) => [c.name, c.left])], [0, [['Maria Lopez', true]]]);
  summary = (await t.decide(id, [{ externalId: '1042', userId: null }])).body.summary;
  const bo = (await t.list()).get('Bo Reed');
  assert.deepEqual([summary.waiting, bo.employeeId, bo.userId === maria.userId], [0, '1042', false]);
  assert.ok(!Object.entries(await t.training()).some(([assignment, owner]) => assignment === maria.assignmentId && owner === bo.userId));
  // An ID typed here for the wrong person, while HR knows the right one by email: it moves, with a note.
  summary = await t.sync(id, t.row('1042', 'Bo Reed', 'bo@example.com'), t.row('123', 'Zed Null'), t.row('9', 'Lou Vega', 'lou@example.com'));
  assert.deepEqual([summary.review[0].entry.name, summary.review[0].candidates[0].userId], ['Lou Vega', kim.userId]);
  await t.decide(id, [{ externalId: '9', userId: null }]);
  assert.deepEqual([(await t.list()).get('Lou Vega').employeeId, (await t.who(kim.userId)).employeeId], ['9', kim.systemEmployeeId]);
  // ID and email point at two different people here.
  summary = await t.sync(id, t.row('1042', 'Bo Reed', 'lou@example.com'), t.row('123', 'Zed Null'));
  assert.deepEqual([(await t.list()).get('Bo Reed').employeeId, (await t.list()).get('Lou Vega')?.employeeId ?? 'gone'], ['1042', 'gone']);
  await t.intact(maria, kim, zero);
  // A row that cannot be used is still on the list: nobody loses access over a typing mistake.
  summary = await t.sync(id, t.row('1042', 'Bo Reed', 'bo@example.com'), t.row('123', 'Zed Null', '', { lastDay: 'soon' }));
  assert.deepEqual([summary.leaving, (await t.who(zero.userId)).lastDay], [0, null]);
  summary = await t.sync(id, t.row('1042', 'Bo Reed', 'bo@example.com'), t.row('123', 'Zed Null'), t.row('123', 'Ann Other'));
  assert.deepEqual([summary.leaving, (await t.who(zero.userId)).name], [0, 'Zed Null']);
});

test('entries that wait for a decision are not removed, ended, or given training meanwhile', async () => {
  const t = await recordsFixture({ whenMissing: 'REMOVE' });
  const press = await t.item('EQUIPMENT', 'Shear', { users: [{ jobTypeId: t.operator.id }] });
  await t.call(t.manager, '/api/training/requirements', 'POST', { courseId: t.course.id, equipmentIds: [press.id] });
  const maria = await t.person('Maria', 'Lopez', { hrEmployeeId: '1042' });
  t.source.rows = [t.row('1042', 'Maria Lopez')];
  const id = await t.connect();
  await t.run(id);
  const before = await t.training();
  const summary = await t.sync(id, t.row('5000', 'Maria Lopez', 'new@example.com', { job: 'Press operator' }), t.row('6000', 'Bo Reed', '', { job: 'Press operator', manager: 'Maria Lopez' }));
  assert.deepEqual([summary.waiting, summary.leaving, summary.added], [1, 0, 1]);
  const still = await t.who(maria.userId);
  assert.deepEqual([still.employeeId, still.lastDay, still.jobTypeName], ['1042', null, null]);
  assert.match(summary.problems.join(), /Bo Reed: who they report to is set once “Maria Lopez” is matched\./);
  const added = Object.entries(await t.training()).filter(([assignment]) => !before[assignment]).map(([, owner]) => owner);
  assert.deepEqual(added, [(await t.list()).get('Bo Reed').userId], 'required training goes to whoever is certain, and to nobody else');
  // Administrators are told about it; others are not.
  assert.deepEqual([(await t.call(t.manager, '/api/people')).body.toReview, (await t.call(t.employee, '/api/people')).body.toReview ?? 0], [1, 0]);
  assert.equal((await t.call(t.manager, '/api/employee-sync')).body.connections[0].toReview, 1);
  for (const method of ['GET', 'POST']) assert.equal((await t.call(t.employee, '/api/employee-reviews', method, method === 'GET' ? null : { items: [] })).response.status, 403);
  // Said to be her: the details are updated, her record stays, and now her own required training is worked out.
  await t.decide(id, [{ externalId: '5000', userId: maria.userId }]);
  const now = await t.who(maria.userId);
  assert.deepEqual([now.employeeId, now.jobTypeName, now.email], ['5000', 'Press operator', 'new@example.com']);
  assert.deepEqual((await t.env.DB.prepare('SELECT status FROM training_assignments WHERE employee_user_id=? AND course_id=?').bind(maria.userId, t.course.id).all()).results.map((a) => a.status), ['VERIFIED'], 'and what she has done counts');
  await t.intact(maria);
});

test('training records and HR entries that were put together by mistake can be taken apart', async () => {
  const t = await recordsFixture();
  const maria = await t.person('Maria', 'Lopez');
  t.source.rows = [t.row('1042', 'Maria Lopez', 'other@example.com', { job: 'Clerk' })];
  const id = await t.connect();
  await t.run(id);
  await t.decide(id, [{ externalId: '1042', userId: maria.userId }]);
  const profile = async () => (await t.call(t.manager, '/api/training')).body.profiles.find((p) => p.userId === maria.userId);
  assert.deepEqual([(await profile()).hrLinks, (await profile()).hrEmployeeId], [[{ source: 'HR list', name: 'Maria Lopez', employeeId: '1042', email: 'other@example.com' }], '1042']);
  assert.equal((await t.call(t.employee, `/api/training/people/${maria.userId}/unlink`, 'POST', {})).response.status, 403);
  assert.equal((await t.call(t.manager, `/api/training/people/${maria.userId}/unlink`, 'POST', {})).response.status, 200);
  assert.deepEqual([(await profile()).hrLinks, (await profile()).hrEmployeeId], [[], '']);
  let summary = await t.run(id);
  const both = (await peopleList(t)).filter((p) => p.name === 'Maria Lopez');
  assert.deepEqual([summary.added, summary.waiting, both.length, both.find((p) => p.userId !== maria.userId).employeeId], [1, 0, 2, '1042']);
  assert.deepEqual([(await t.run(id)).unchanged, (await t.run(id)).waiting], [1, 0], 'they stay apart');
  assert.equal((await t.call(t.manager, `/api/training/people/${maria.userId}/unlink`, 'POST', {})).body.code, 'NOT_LINKED');
  await t.intact(maria);
  // Joining records that HR or their IDs tell apart is refused, because it cannot be undone.
  const other = both.find((p) => p.userId !== maria.userId), bo = await t.person('Bo', 'Reed', { hrEmployeeId: '77' });
  assert.equal((await t.call(t.manager, `/api/training/people/${bo.userId}/merge`, 'POST', { intoUserId: other.userId })).body.code, 'DIFFERENT_EMPLOYEE_IDS');
  await t.intact(maria, bo);
  // Joining her records for real moves the HR entry along, so the next sync does not start over.
  assert.equal((await t.call(t.manager, `/api/training/people/${other.userId}/merge`, 'POST', { intoUserId: maria.userId })).response.status, 200);
  summary = await t.run(id);
  assert.deepEqual([summary.added, summary.waiting, (await profile()).hrEmployeeId, (await peopleList(t)).filter((p) => p.name === 'Maria Lopez').length], [0, 0, '1042', 1]);
  await t.intact(maria, bo);
});

test('two HR systems with their own numbers do not mix people up', async () => {
  const t = await recordsFixture();
  const ana = await t.person('Ana', 'Flores', { email: 'ana@example.com' }), bo = await t.person('Bo', 'Reed', { email: 'bo@example.com' });
  t.source.rows = [t.row('1', 'Ana Flores', 'ana@example.com'), t.row('2', 'Bo Reed', 'bo@example.com')];
  const payroll = await t.connect();
  await t.run(payroll);
  // The second system counts the other way around, and has somebody of its own with number 3.
  const second = (await t.call(t.manager, '/api/employee-sync', 'POST', { ...t.body, name: 'Badges' })).body.connectionId;
  let summary = await t.sync(second, t.row('2', 'Ana Flores', 'ana@example.com'), t.row('1', 'Bo Reed', 'bo@example.com'), t.row('3', 'Cy Dee', 'cy@example.com'));
  assert.deepEqual([summary.waiting, summary.added, (await t.who(ana.userId)).employeeId, (await t.who(bo.userId)).employeeId], [0, 1, '1', '2'], 'the first system’s IDs stay');
  summary = await t.run(second);
  assert.deepEqual([summary.added, summary.changed, summary.waiting], [0, 0, 0]);
  // Without emails the link from last time is what counts, not the number.
  summary = await t.sync(second, t.row('2', 'Ana Flores'), t.row('1', 'Bo Reed'), t.row('3', 'Cy Dee'));
  assert.deepEqual([summary.added, summary.changed, summary.waiting], [0, 0, 0]);
  await t.intact(ana, bo);
});

test('the spreadsheet can move to another place without anybody being matched again', async () => {
  const t = await recordsFixture();
  const ana = await t.person('Ana', 'Flores', { email: 'ana@example.com' });
  t.source.rows = [t.row('1', 'Ana Flores', 'ana@example.com'), t.row('2', 'Bo Reed')];
  const id = await t.connect();
  await t.run(id);
  const seen = [];
  const read = t.env.INTEGRATION_FETCH;
  t.env.INTEGRATION_FETCH = async (url, init) => { seen.push([new URL(url).host, new Headers(init.headers).get('authorization')]); return read(url, init); };
  // From a protected address to a shared link: the old key is forgotten, the people are not.
  let r = await t.call(t.manager, `/api/employee-sync/${id}`, 'PATCH', { source: 'SHARED_LINK', config: { url: 'https://files.example.com/staff.csv' } });
  assert.equal(r.response.status, 200, JSON.stringify(r.body));
  let connection = (await t.call(t.manager, '/api/employee-sync')).body.connections[0];
  assert.deepEqual([connection.id, connection.source, connection.hasSecret, connection.config.url], [id, 'SHARED_LINK', false, 'https://files.example.com/staff.csv']);
  let summary = await t.run(id);
  assert.deepEqual([summary.unchanged, summary.added, summary.waiting, seen], [2, 0, 0, [['files.example.com', null]]]);
  // To another address with a password. A key is never carried to a new address by itself.
  assert.equal((await t.call(t.manager, '/api/employee-sync/preview', 'POST', { connectionId: id, source: 'WEB_FILE', config: { url: 'https://box.example.com/a.csv', auth: 'BEARER' }, secret: 'k1' })).response.status, 200);
  await t.call(t.manager, `/api/employee-sync/${id}`, 'PATCH', { source: 'WEB_FILE', config: { url: 'https://box.example.com/a.csv', auth: 'BEARER' }, secret: 'k1' });
  await t.run(id);
  await t.call(t.manager, `/api/employee-sync/${id}`, 'PATCH', { config: { url: 'https://box.example.com/b.csv' } });
  summary = await t.run(id);
  assert.deepEqual([seen.at(-1), summary.unchanged], [['box.example.com', 'Bearer k1'], 2], 'another file at the same address keeps it');
  await t.call(t.manager, `/api/employee-sync/${id}`, 'PATCH', { config: { url: 'https://elsewhere.example.net/b.csv' } });
  assert.equal((await t.call(t.manager, '/api/employee-sync')).body.connections[0].hasSecret, false);
  // A place that is not set up completely is refused, and the saved one stays.
  assert.equal((await t.call(t.manager, `/api/employee-sync/${id}`, 'PATCH', { source: 'MICROSOFT_FILE', config: { url: 'https://acme.sharepoint.com/x' } })).body.code, 'SYNC_FIELD_REQUIRED');
  connection = (await t.call(t.manager, '/api/employee-sync')).body.connections[0];
  assert.equal(connection.source, 'WEB_FILE');
  await t.intact(ana);
});

test('an administrator can change a sign-in email, and the person keeps their password, training and HR match', async () => {
  const t = await recordsFixture();
  const member = (await peopleList(t)).find((p) => p.userId === t.employee.id);
  const assignment = await t.assign(t.course.id);
  t.source.rows = [t.row('1', 'Sam Operator', 'sam@example.com')];
  const id = await t.connect();
  await t.run(id);
  // Name and address both new, and no start date to confirm it: somebody is asked once.
  let summary = await t.sync(id, t.row('1', 'Sam Carter', 'sam.carter@example.com'));
  assert.deepEqual([summary.waiting, summary.added], [1, 0]);
  const settled = (await t.decide(id, [{ externalId: '1', userId: t.employee.id }])).body;
  assert.equal(settled.summary.waiting, 0);
  assert.match(settled.problems.join(), /Sam Carter has a new work email, sam\.carter@example\.com, and still signs in with sam@example\.com/);
  const login = (email) => t.call({ cookie: '' }, '/api/auth/login', 'POST', { email, password: 'EmployeePassword123' });
  assert.equal((await login('sam@example.com')).response.status, 200, 'a list never locks anybody out');
  const change = (email) => t.call(t.manager, `/api/members/${member.memberId}`, 'PATCH', { role: 'EMPLOYEE', facilityScope: 'ALL', email });
  assert.equal((await change('lee@example.com')).body.code, 'EMAIL_TAKEN');
  assert.equal((await change('nonsense')).response.status, 400);
  assert.equal((await change('sam.carter@example.com')).response.status, 200);
  assert.deepEqual([(await login('sam@example.com')).response.status, (await login('sam.carter@example.com')).response.status], [401, 200]);
  assert.equal((await t.env.DB.prepare('SELECT employee_user_id FROM training_assignments WHERE id=?').bind(assignment.id).first()).employee_user_id, t.employee.id);
  // HR is behind: the old address still finds them.
  summary = await t.sync(id, t.row('', 'Sam Operator', 'sam@example.com'));
  assert.deepEqual([summary.added, summary.waiting], [0, 0]);
  assert.ok((await t.call(t.manager, '/api/audit')).body.events.some((e) => e.action === 'person.email_changed'));
});

test('signing in with a former name reaches the same person, or asks when somebody else has that name now', async () => {
  const t = await recordsFixture();
  const maria = await t.person('Maria', 'Lopez', { department: 'Press', jobTitle: 'Welder' });
  await t.call(t.manager, `/api/training/profiles/${maria.userId}`, 'PATCH', { firstName: 'Maria', lastName: 'Smith', department: 'Press', jobTitle: 'Welder' });
  const { course } = await t.createCourse({ title: 'Ladder talk', deliveryType: 'TOOLBOX_TALK' }, null);
  await t.assign(course.id, { id: maria.userId });
  const token = (await t.call(t.manager, `/api/training/courses/${course.id}/link`, 'POST', {})).body.link.url.split('/').pop();
  const start = async (firstName, lastName, answers) => (await responseJson(await worker.fetch(jsonRequest(`/api/public/training/${token}/start`, 'POST', { firstName, lastName, answers }), t.env))).body;
  const whoIs = async () => (await t.env.DB.prepare('SELECT user_id FROM training_link_sessions ORDER BY rowid DESC LIMIT 1').first()).user_id;
  for (const last of ['Lopez', 'Smith']) { assert.ok((await start('Maria', last)).session); assert.equal(await whoIs(), maria.userId); }
  const namesake = await t.person('Maria', 'Lopez', { department: 'Office', jobTitle: 'Clerk' });
  await t.assign(course.id, { id: namesake.userId });
  assert.ok((await start('Maria', 'Lopez')).question);
  await start('Maria', 'Lopez', { middleName: '', employeeId: '', department: 'Office', jobType: 'Clerk' });
  assert.equal(await whoIs(), namesake.userId);
  await start('Maria', 'Lopez', { middleName: '', employeeId: '', department: 'Press', jobType: 'Welder' });
  assert.equal(await whoIs(), maria.userId);
});

test('until training is submitted, a quiz has to meet the passing score it has now', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse();
  const mark = async (passingScore) => { const r = await t.call(t.manager, `/api/training/quizzes/${quizId}`, 'PUT', { ...t.quizBody(), passingScore, maxAttempts: 5 }); assert.equal(r.response.status, 200, JSON.stringify(r.body)); return (await t.call(t.manager, `/api/training/quizzes/${quizId}/publish`, 'POST', {})).body; };
  await mark(80);
  const HALF = [[0], [0], [1]]; // 2.5 of 3 points: 83%
  const [sam, lee] = [await t.assign(course.id), await t.assign(course.id, t.coworker)];
  for (const [who, a] of [[t.employee, sam], [t.coworker, lee]]) { await t.review(who, a.id, material); const r = await t.take(who, a.id, quizId, HALF); assert.deepEqual([r.body.attempt.score, r.body.attempt.passed], [83, true]); }
  const finish = (who, a) => t.call(who, `/api/training/assignments/${a.id}`, 'PATCH', { status: 'COMPLETED', acknowledged: true });
  // Lee submits while 83% is enough. That result stands, whatever happens later.
  assert.equal((await finish(t.coworker, lee)).body.assignment.status, 'VERIFIED');

  const published = await mark(90);
  assert.equal(published.mustRetake, 1, 'only the one who has not submitted');
  let detail = (await t.call(t.employee, `/api/training/assignments/${sam.id}`)).body;
  assert.equal(detail.quizAttempts.length, 0);
  const [seen] = (await t.call(t.manager, `/api/training/assignments/${sam.id}`)).body.quizAttempts;
  assert.deepEqual([detail.path[1].done, detail.path[1].passMarkRaised, detail.path[1].bestScore, detail.path[1].attemptsLeft, seen.passed, seen.passedBefore, seen.passingScore], [false, true, 83, 5, false, true, 90]);
  const refused = await finish(t.employee, sam);
  assert.deepEqual([refused.response.status, refused.body.code], [409, 'QUIZ_PASS_REQUIRED']);
  assert.match(refused.body.error, /90%/);
  assert.equal((await t.call(t.manager, `/api/training/assignments/${sam.id}`, 'PATCH', { status: 'COMPLETED', acknowledged: true })).body.code, 'QUIZ_PASS_REQUIRED', 'nor can a manager record it as done');
  assert.equal((await t.env.DB.prepare('SELECT COUNT(*) AS n FROM employee_certifications WHERE training_assignment_id=?').bind(sam.id).first()).n, 0);
  assert.equal((await t.call(t.employee, `/api/training/quiz-attempts/${seen.id}`)).body.code, 'QUIZ_NOT_PASSED_YET', 'the answers are hidden again');
  assert.equal((await t.call(t.manager, '/api/training')).body.courseProgress.find((c) => c.courseId === course.id).quizPasses, 1);
  assert.ok((await t.call(t.manager, `/api/training/assignments/${sam.id}`)).body.events.some((e) => e.eventType === 'training.quiz_pass_mark_raised' && e.details.score === 83 && e.details.to === 90));
  detail = (await t.call(t.coworker, `/api/training/assignments/${lee.id}`)).body;
  assert.deepEqual([detail.assignment.status, detail.assignment.score, detail.path[1].done, detail.quizAttempts[0].passed, detail.quizAttempts[0].passingScore], ['VERIFIED', 83, true, true, 80]);

  // Taken again and passed at the new score; the record and certificate say which score was needed.
  assert.equal((await t.take(t.employee, sam.id, quizId, HALF)).body.attempt.passed, false);
  assert.equal((await t.take(t.employee, sam.id, quizId, QUIZ_RIGHT)).body.attempt.passed, true);
  const done = (await finish(t.employee, sam)).body.assignment;
  assert.deepEqual([done.status, done.score, done.completedWith.quizzes[0].passingScore], ['VERIFIED', 100, 90]);
  // Lowered: a score that is enough now counts too.
  const again = await t.assign(course.id);
  await t.review(t.employee, again.id, material);
  assert.equal((await t.take(t.employee, again.id, quizId, HALF)).body.attempt.passed, false);
  assert.equal((await mark(70)).mustRetake, 0);
  assert.deepEqual([(await finish(t.employee, again)).body.assignment.status], ['VERIFIED']);

  // A score entered by hand is held to the passing score of the moment as well.
  const plain = (await t.createCourse({ title: 'Hands-on check', passingScore: 70 }, null)).course;
  const byHand = await t.assign(plain.id);
  await t.call(t.manager, `/api/training/assignments/${byHand.id}`, 'PATCH', { score: 75 });
  await t.call(t.manager, `/api/training/courses/${plain.id}`, 'PATCH', { passingScore: 80 });
  assert.equal((await finish(t.employee, byHand)).body.code, 'PASSING_SCORE_REQUIRED');
});

// ---- Uploaded files ----

async function importFixture() {
  const t = await rosterFixture();
  const send = async (kind, csv, options = {}, { path = '', who = t.manager, name = 'list.csv' } = {}) => {
    const form = new FormData();
    form.set('file', csv instanceof Uint8Array ? new Blob([csv]) : new Blob([csv], { type: 'text/csv' }), name);
    form.set('options', JSON.stringify(options));
    return responseJson(await worker.fetch(formRequest(`/api/imports/${kind}${path}`, form, who.cookie, t.orgId), t.env));
  };
  const look = (kind, csv, options, more = {}) => send(kind, csv, options, { ...more, path: '/preview' });
  const listOf = async (type) => (await t.call(t.manager, '/api/training/lists')).body.lists.filter((x) => x.type === type);
  const picked = (body) => Object.fromEntries(body.fields.filter((f) => f.heading).map((f) => [f.field, f.heading]));
  const reviews = async () => (await t.call(t.manager, '/api/employee-reviews')).body;
  const settle = (items, who = t.manager) => t.call(who, '/api/employee-reviews', 'POST', { items });
  const person = async (name) => (await peopleList(t)).find((p) => p.name === name);
  return { ...t, send, look, listOf, picked, reviews, settle, person };
}

test('departments and job types are imported from a file, once each, and the columns are remembered', async () => {
  const t = await importFixture();
  await t.item('DEPARTMENT', 'Fabrication');
  const file = 'Kostenstelle,Abteilung,Leiter\n100,Fabrication,Ana\n200, shipping ,Bo\n300,Shipping,Cy\n400,"Paint, Powder",Di\n,,\n';
  // Names nobody knows: somebody has to say which column it is. Nothing is imported on a guess.
  let r = await t.look('departments', file);
  assert.deepEqual([r.response.status, r.body.missing, r.body.summary, r.body.headings.map((h) => h.heading)], [200, 'Choose the column with the departments.', null, ['Kostenstelle', 'Abteilung', 'Leiter']]);
  assert.deepEqual(r.body.headings[1].samples, ['Fabrication', 'shipping', 'Shipping']);
  assert.equal((await t.send('departments', file)).body.code, 'COLUMNS_REQUIRED');
  r = await t.look('departments', file, { columns: { name: 'Abteilung' } });
  assert.deepEqual([r.body.summary.added, r.body.summary.unchanged, r.body.summary.repeated, r.body.changes.map((c) => c.name)], [2, 1, 1, ['shipping', 'Paint, Powder']]);
  assert.equal((await t.listOf('DEPARTMENT')).length, 1, 'looking changes nothing');
  // Chosen once: the next file is matched by itself, for everybody here, in any order and any case.
  r = await t.send('departments', 'LEITER,abteilung\nEve,Assembly\n');
  assert.deepEqual([r.response.status, t.picked(r.body), r.body.fields[0].remembered, r.body.summary.added], [200, { name: 'abteilung' }, true, 1]);
  r = await t.send('departments', file);
  assert.deepEqual([r.body.applied, r.body.summary.added, (await t.listOf('DEPARTMENT')).map((x) => x.name)], [true, 2, ['Assembly', 'Fabrication', 'Paint, Powder', 'shipping']]);
  r = await t.send('departments', file);
  assert.deepEqual([r.body.summary.added, r.body.summary.unchanged], [0, 3], 'the same file again adds nothing');
  // What is remembered belongs to this kind of file. Job types are asked about on their own.
  assert.equal((await t.look('job-types', 'Abteilung\nWelder\n')).body.missing, 'Choose the column with the job types.');
  // A file without column names.
  r = await t.look('job-types', 'Welder\nPress operator\nPacker\n');
  assert.ok(r.body.missing);
  r = await t.send('job-types', 'Welder\nPress operator\nPacker\n', { header: false, columns: { name: 'Column 1' } });
  assert.deepEqual([r.body.summary.added, r.body.summary.unchanged, (await t.listOf('JOB_TYPE')).map((x) => x.name)], [2, 1, ['Clerk', 'Packer', 'Press operator', 'Welder']]);
  assert.deepEqual(t.picked((await t.look('job-types', 'Driver\n', { header: false })).body), { name: 'Column 1' }, 'that is remembered too');
  // Changing one's mind, and leaving a column out, are remembered as well.
  await t.look('departments', 'Department,Area\nA,B\n', { columns: { name: 'Area' } });
  assert.deepEqual(t.picked((await t.look('departments', 'Department,Area\nA,B\n')).body), { name: 'Area' });
});

test('files that cannot be used are refused with a reason, and only by people who may import', async () => {
  const t = await importFixture();
  const refused = async (content, options, kind = 'departments') => { const r = await t.send(kind, content, options); assert.equal(r.response.status, 400, JSON.stringify(r.body)); return r.body.error; };
  assert.match(await refused(''), /empty/);
  assert.match(await refused('Department\n'), /no rows below/);
  assert.match(await refused('%PDF-1.4'), /not a spreadsheet/);
  assert.match(await refused('<html><body>Sign in</body></html>'), /web page/);
  assert.match(await refused('Department\n"Open,\nB\n'), /never closed/);
  assert.match(await refused('Department\nA\n', { columns: { name: 'Nope' } }), /no column “Nope”/);
  assert.match(await refused('Equipment,Department\nA,B\n', { columns: { name: 'Equipment', department: 'Equipment' } }, 'equipment'), /chosen twice/);
  assert.match(await refused(`Department\n${'A\n'.repeat(20001)}`), /Split it/);
  const excel = new Uint8Array(await (await import('node:fs/promises')).readFile(new URL('./fixtures/employees.xlsx', import.meta.url)));
  assert.match(await refused(excel, { sheet: 'Nope' }, 'employees'), /no sheet named/);
  let r = await t.look('employees', excel, {}, { name: 'staff.xlsx' });
  assert.deepEqual([r.body.sheets, r.body.sheet, r.body.summary?.total > 0], [['Notes', 'Staff'], 'Staff', true], 'the sheet with the list is found');
  assert.equal((await t.look('employees', excel, { sheet: 'Notes' }, { name: 'staff.xlsx' })).body.summary ?? null, null);
  r = await t.look('employees', excel, { sheet: 'Staff' }, { name: 'staff.xlsx' });
  assert.ok(r.body.summary?.total > 0, JSON.stringify(r.body).slice(0, 400));
  const big = new Uint8Array(15 * 1024 * 1024 + 1).fill(65);
  assert.equal((await t.send('departments', big)).response.status, 413);
  for (const kind of ['employees', 'equipment', 'departments', 'job-types']) for (const path of ['', '/preview']) assert.equal((await t.send(kind, 'Name\nA\n', {}, { who: t.employee, path })).response.status, 403, kind);
  assert.equal((await t.send('categories', 'Name\nA\n')).response.status, 404);
  assert.equal((await worker.fetch(jsonRequest('/api/imports/departments', 'POST', {}, t.manager.cookie, t.orgId), t.env)).status >= 400, true);
  assert.equal((await t.listOf('DEPARTMENT')).length, 0);
});

test('equipment is imported with who uses it and its training, and only those people are assigned', async () => {
  const t = await importFixture();
  const fab = await t.item('DEPARTMENT', 'Fabrication');
  const press = (await t.createCourse({ title: 'Press safety' }, null)).course, all = (await t.createCourse({ title: 'Orientation' }, null)).course;
  await t.patch(all.id, { assignMode: 'EVERYONE' });
  const person = async (firstName, departmentId, jobTypeId) => (await t.call(t.manager, '/api/training/people', 'POST', { firstName, lastName: 'Test', departmentId, jobTypeId })).body.profile.userId;
  const [user, other] = [await person('Ada', fab.id, t.operator.id), await person('Ben', fab.id, t.clerk.id)];
  const holders = async (course) => (await t.env.DB.prepare('SELECT employee_user_id AS id FROM training_assignments WHERE course_id=? ORDER BY employee_user_id').bind(course.id).all()).results.map((x) => x.id);
  const file = 'Machine,Dept,Job,Course\nHydraulic Press,fabrication,PRESS OPERATOR,press safety\nhydraulic press,Tool room,Lead,Press Safety\nPress brake,,Press operator,Orientation\nBand saw,Fabrication; Tool room,,Blade care\nHoist,,,\n,Fabrication,,\n';
  let r = await t.look('equipment', file);
  assert.deepEqual(t.picked(r.body), { name: 'Machine', department: 'Dept', jobType: 'Job', training: 'Course' });
  assert.deepEqual([r.body.summary.added, r.body.summary.unchanged, r.body.summary.repeated], [3, 1, 1]);
  const notes = r.body.problems.join(' ');
  for (const expected of [/Row 7 has no equipment name/, /department is added as well: Tool room/, /job type is added as well: Lead/, /No training here is called “Blade care”/, /“Orientation” is for everyone/]) assert.match(notes, expected);
  assert.equal((await t.listOf('EQUIPMENT')).length, 1, 'still only the one there was');
  r = await t.send('equipment', file);
  assert.deepEqual([r.response.status, r.body.summary.assigned], [200, 1]);
  const list = await t.listOf('EQUIPMENT'), [departments, jobs] = [await t.listOf('DEPARTMENT'), await t.listOf('JOB_TYPE')];
  const named = (x) => x.users.map((u) => [departments.find((d) => d.id === u.departmentId)?.name || '', jobs.find((j) => j.id === u.jobTypeId)?.name || '']).sort();
  assert.deepEqual(list.map((x) => [x.name, named(x), x.courseIds]), [
    ['Band saw', [['Fabrication', ''], ['Tool room', '']], []], ['Hoist', [], []], ['Hydraulic Press', [['Fabrication', 'Press operator'], ['Tool room', 'Lead']], [press.id]], ['Press brake', [['', 'Press operator']], []]]);
  assert.deepEqual(await holders(press), [user], 'the press operator in fabrication, and nobody else');
  assert.equal((await holders(all)).length, 5, 'what is for everyone stays for everyone');
  assert.equal((await t.call(t.manager, `/api/training/courses/${all.id}`)).body.course.assignMode, 'EVERYONE');
  // Again, and with something more: it adds, and never takes away what was set up by hand.
  assert.equal((await t.send('equipment', file)).body.summary.unchanged, 4);
  r = await t.send('equipment', 'Equipment,Job type\nHydraulic Press,Clerk\n');
  assert.deepEqual([r.body.summary.changed, r.body.changes[0].details, r.body.summary.assigned], [1, 'used by Clerk', 2]);
  assert.equal((await t.listOf('EQUIPMENT')).find((x) => x.name === 'Hydraulic Press').users.length, 3);
  assert.ok((await holders(press)).includes(other));
  assert.ok((await t.call(t.manager, '/api/audit')).body.events.some((e) => e.action === 'training.list_imported'));
});

test('employees are imported from a file: new ones added, known ones updated, unclear ones left for a person', async () => {
  const t = await importFixture();
  const kim = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Kim', lastName: 'Park' })).body.profile;
  const file = ['Personalnummer;Vorname;Nachname;Mail;Stelle;Werk;Chef;Eintritt', '0101;Ana;Flores;ana@example.com;Welder;North;Kim Park;01.02.2024', '0102;Kim;Park;kim@example.com;Lead;North;;', '0103;Bo;;bo@example.com;Welder;North;Kim Park;', 'HR-9;Sam;Operator;sam@example.com;Press operator;Dock 9;0101;', '0104;Cy;Dee;not-an-email;Clerk;South;;gestern'].join('\r\n');
  const columns = { employeeId: 'Personalnummer', firstName: 'Vorname', lastName: 'Nachname', email: 'Mail', jobTitle: 'Stelle', location: 'Werk', manager: 'Chef', startDate: 'Eintritt' };
  assert.match((await t.look('employees', file)).body.missing, /first and last name/);
  let r = await t.look('employees', file, { columns });
  assert.deepEqual([r.body.summary.added, r.body.summary.changed, r.body.summary.waiting], [2, 1, 2], JSON.stringify(r.body.summary));
  assert.equal((await peopleList(t)).length, 4, 'looking adds nobody');
  assert.equal((await t.reviews()).items.length, 0);
  // Columns are remembered, so the import itself needs no choices.
  r = await t.send('employees', file);
  assert.deepEqual([r.response.status, r.body.summary.added, r.body.fields.filter((f) => f.remembered).length], [200, 2, 8]);
  assert.match(r.body.problems.join(' '), /“not-an-email” is not an email address, so it was left out/);
  assert.match(r.body.problems.join(' '), /start date “gestern” cannot be read/);
  assert.match(r.body.problems.join(' '), /not set up here: Dock 9/);
  const ana = await t.person('Ana Flores'), sam = await t.person('Sam Operator');
  assert.deepEqual([ana.employeeId, ana.jobTypeName, ana.locationName, ana.managerName], ['0101', 'Welder', 'North', null], 'zeros are kept');
  assert.deepEqual([sam.userId, sam.employeeId, sam.managerName], [t.employee.id, 'HR-9', 'Ana Flores'], 'known by their email');
  // The two that wait, with everything needed to settle them.
  let { items } = await t.reviews();
  assert.deepEqual(items.map((x) => [x.source, x.entry.firstName, x.entry.employeeId, x.problem, x.candidates.map((c) => [c.userId, c.reason])]), [
    ['Uploaded file', 'Kim', '0102', '', [[kim.userId, 'NAME_ONLY']]], ['Uploaded file', 'Bo', '0103', 'Row 4 has no last name.', []]]);
  assert.equal((await t.call(t.manager, '/api/people')).body.toReview, 2);
  const [forKim, forBo] = items;
  assert.match((await t.settle([{ id: forBo.id, action: 'NEW' }])).body.error, /Bo has no last name/);
  assert.equal((await t.settle([{ id: forKim.id, action: 'MATCH' }])).body.code, 'INVALID_REVIEW');
  assert.equal((await t.settle([{ id: forKim.id, action: 'MATCH', userId: kim.userId }])).response.status, 200);
  assert.deepEqual([(await t.person('Kim Park')).userId, (await t.person('Kim Park')).employeeId, (await t.person('Ana Flores')).managerName], [kim.userId, '0102', 'Kim Park'], 'and Ana gets the manager the file named');
  assert.equal((await t.settle([{ id: forBo.id, action: 'NEW', entry: { lastName: 'Reed', jobTitle: 'Lead' } }])).response.status, 200);
  const bo = await t.person('Bo Reed');
  assert.deepEqual([bo.employeeId, bo.jobTypeName, bo.managerName, (await t.reviews()).items.length], ['0103', 'Lead', 'Kim Park', 0]);
  assert.equal((await t.settle([{ id: forBo.id, action: 'NEW' }])).body.code, 'REVIEW_CHANGED', 'settled is settled');
  // The file still has the mistake. The correction holds, and nobody is added twice.
  r = await t.send('employees', file);
  assert.deepEqual([r.body.summary.added, r.body.summary.waiting, r.body.summary.unchanged, (await t.person('Bo Reed')).userId, (await t.person('Bo Reed')).jobTypeName], [0, 0, 5, bo.userId, 'Lead']);
  // Until the file itself says something else there.
  r = await t.send('employees', file.replace('0103;Bo;;bo@example.com;Welder', '0103;Bo;;bo@example.com;Driver'));
  assert.deepEqual([(await t.person('Bo Reed')).jobTypeName, (await t.person('Bo Reed')).userId], ['Driver', bo.userId]);
  // People who are not in a file are left alone: it need not be the whole company.
  await t.send('employees', 'Employee ID,First name,Last name\n0105,Eve,Fox\n');
  assert.equal((await peopleList(t)).length, 9 - 1);
  assert.ok(!(await t.call(t.manager, '/api/employee-sync')).body.connections.length && !(await t.call(t.manager, '/api/integrations')).body.connections.some((c) => /upload/i.test(c.name)), 'an upload is not a connected system');
});

test('the review page: correcting, mapping to anybody, leaving out, and what is refused', async () => {
  const t = await importFixture();
  const people = {};
  for (const [first, last, hrEmployeeId] of [['Maria', 'Lopez', ''], ['Maria', 'Smith', '77'], ['Omar', 'Diaz', '']]) people[`${first} ${last}`] = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: first, lastName: last, hrEmployeeId })).body.profile.userId;
  const course = (await t.createCourse({ title: 'LOTO 1' }, null)).course, record = await t.assign(course.id, { id: people['Omar Diaz'] });
  const file = 'Employee ID,First name,Last name,Work email\n200,Maria,Lopez,\n201,Omar J.,Dias,\n201,Eve,Fox,\n202,Test,Account,test@example.com\n77,Lou,Vega,\n1.2E+11,Gus,Hall,\n,Pat,Doe,\n,Pat,Doe,\n';
  let r = await t.send('employees', file);
  assert.deepEqual([r.body.summary.added, r.body.summary.waiting], [1, 7]);
  let { items } = await t.reviews();
  const of = (first, n = 0) => items.filter((x) => x.entry.firstName === first)[n];
  assert.match(of('Omar J.').problem, /Omar J\. Dias and Eve Fox are listed with employee ID 201/);
  assert.match(of('Gus').problem, /Excel shortened/);
  assert.match(of('Pat', 1).problem, /listed 2 times without an employee ID/);
  assert.deepEqual(of('Lou').candidates.map((c) => [c.name, c.reason]), [['Maria Smith', 'SAME_ID']]);
  // Mapped to somebody nobody suggested, with the name corrected. The training stays where it is.
  assert.equal((await t.settle([{ id: of('Omar J.').id, action: 'MATCH', userId: people['Omar Diaz'], entry: { firstName: 'Omar', lastName: 'Diaz' } }])).response.status, 200);
  assert.deepEqual([(await t.person('Omar Diaz')).employeeId, (await t.env.DB.prepare('SELECT employee_user_id AS id FROM training_assignments WHERE id=?').bind(record.id).first()).id], ['201', people['Omar Diaz']]);
  // The other half of that pair needs an ID of her own: 201 is his now.
  r = await t.settle([{ id: of('Eve').id, action: 'NEW' }]);
  assert.deepEqual([r.response.status, r.body.code, r.body.error], [409, 'EMPLOYEE_ID_IN_USE', 'Employee ID 201 is on Omar Diaz now.']);
  assert.equal((await t.settle([{ id: of('Eve').id, action: 'NEW', entry: { employeeId: '205' } }])).response.status, 200);
  assert.deepEqual([(await t.person('Eve Fox')).employeeId, (await t.person('Omar Diaz')).employeeId], ['205', '201']);
  // One employee cannot be two entries, at once or one after the other.
  const [p1, p2] = [of('Pat'), of('Pat', 1)];
  assert.equal((await t.settle([{ id: p1.id, action: 'MATCH', userId: people['Maria Lopez'], entry: { employeeId: '1' } }, { id: p2.id, action: 'MATCH', userId: people['Maria Lopez'], entry: { employeeId: '2' } }])).body.code, 'MATCHED_TWICE');
  assert.equal((await t.settle([{ id: p1.id, action: 'NEW', entry: { employeeId: '300' } }, { id: p2.id, action: 'NEW', entry: { employeeId: '300' } }])).body.code, 'SAME_ENTRY_TWICE');
  assert.equal((await t.settle([{ id: of('Maria').id, action: 'MATCH', userId: people['Omar Diaz'] }])).body.code, 'ALREADY_MATCHED');
  assert.equal((await t.settle([{ id: p1.id, action: 'NEW', entry: { employeeId: '300' } }, { id: p2.id, action: 'NEW', entry: { employeeId: '301' } }])).response.status, 200);
  assert.deepEqual((await peopleList(t)).filter((p) => p.name === 'Pat Doe').map((p) => p.employeeId).sort(), ['300', '301']);
  // Moving an ID has to be said.
  assert.equal((await t.settle([{ id: of('Lou').id, action: 'NEW' }])).body.code, 'EMPLOYEE_ID_IN_USE');
  assert.equal((await t.settle([{ id: of('Lou').id, action: 'NEW', moveEmployeeId: true }])).response.status, 200);
  assert.deepEqual([(await t.person('Lou Vega')).employeeId, (await t.person('Maria Smith')).employeeId.startsWith('SO-')], ['77', true]);
  // Left out, for good or for now.
  assert.equal((await t.settle([{ id: of('Gus').id, action: 'IGNORE' }])).response.status, 200);
  assert.deepEqual([(await t.reviews()).ignored.map((x) => x.entry.firstName), (await t.reviews()).items.map((x) => x.entry.firstName)], [['Gus'], ['Maria']]);
  r = await t.send('employees', file);
  assert.deepEqual([r.body.summary.waiting, r.body.summary.added, r.body.summary.ignored, (await t.reviews()).items.length], [1, 0, 1, 1], 'everything else holds when the same file comes again');
  const gus = (await t.reviews()).ignored[0];
  await t.settle([{ id: gus.id, action: 'REOPEN' }]);
  assert.equal((await t.settle([{ id: gus.id, action: 'NEW', entry: { employeeId: '120000000000' } }])).response.status, 200);
  assert.equal((await t.person('Gus Hall')).employeeId, '120000000000');
  // Nonsense, strangers, and other organizations.
  ({ items } = await t.reviews());
  for (const bad of [[], [{}], [{ id: items[0].id, action: 'DELETE' }], Array.from({ length: 501 }, () => ({ id: 'x', action: 'NEW' }))]) assert.equal((await t.settle(bad)).response.status >= 400, true);
  assert.equal((await t.settle([{ id: items[0].id, action: 'NEW' }], t.employee)).response.status, 403);
  const reg = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', { name: 'Out Sider', organizationName: 'Other Import Org', email: 'outsider9@example.com', password: 'SecurePassword123' }), t.env));
  const outside = (path, method = 'GET', body = null) => worker.fetch(jsonRequest(path, method, body, cookieFrom(reg.response), reg.body.organizationId), t.env).then(responseJson);
  assert.equal((await outside('/api/employee-reviews')).body.items.length, 0);
  assert.equal((await outside('/api/employee-reviews', 'POST', { items: [{ id: items[0].id, action: 'IGNORE' }] })).body.code, 'REVIEW_CHANGED');
  // Nobody comes back as somebody else, and every entry is one person.
  const links = (await t.env.DB.prepare('SELECT matched_user_id FROM external_directory_people').all()).results.map((x) => x.matched_user_id);
  assert.equal(new Set(links).size, links.length);
});

test('corrections and entries left out also hold for a connected system, until it says something else', async () => {
  const t = await syncFixture({ whenMissing: 'REMOVE' });
  t.source.rows = [['1', 'Ana', '', 'Flores'], ['2', 'Bo', '', ''], ['3', 'Temp', '', 'Badge']];
  const id = await t.connect();
  let summary = await t.run(id);
  assert.deepEqual([summary.added, summary.waiting], [2, 1]);
  const bo = summary.review[0];
  await t.settle([{ id: bo.id, action: 'NEW', entry: { lastName: 'Reed' } }]);
  const before = (await t.list()).get('Bo Reed').userId;
  for (let i = 0; i < 3; i += 1) { summary = await t.run(id); assert.deepEqual([summary.added, summary.waiting, summary.leaving, (await t.list()).get('Bo Reed').userId], [0, 0, 0, before]); }
  // The system corrects it by itself, with another name than the one typed here.
  t.source.rows[1] = ['2', 'Bo', '', 'Reeds'];
  summary = await t.run(id);
  assert.deepEqual([summary.waiting, summary.review[0].candidates[0].userId], [1, before], 'another last name and nothing to confirm it');
  await t.settle([{ id: summary.review[0].id, action: 'MATCH', userId: before }]);
  assert.deepEqual([(await t.list()).get('Bo Reeds')?.userId, (await t.list()).has('Bo Reed')], [before, false]);
  // An entry that waits is taken off the page when the list no longer has it.
  t.source.rows.push(['4', 'Di', '', '']);
  assert.equal((await t.run(id)).waiting, 1);
  t.source.rows.pop();
  assert.deepEqual([(await t.run(id)).waiting, (await t.reviews()).length], [0, 0]);
  // Somebody whose entry is left out keeps their access, even when the list ends it for people it no longer names.
  t.source.rows[2] = ['3', 'Temp', '', ''];
  summary = await t.run(id);
  assert.deepEqual([summary.waiting, summary.leaving], [1, 0]);
  await t.settle([{ id: summary.review[0].id, action: 'IGNORE' }]);
  summary = await t.run(id);
  assert.deepEqual([summary.waiting, summary.leaving, (await t.list()).get('Temp Badge').lastDay], [0, 0, null]);
});

// ---- History and rollback ----

async function historyFixture() {
  const t = await importFixture();
  const runs = async (query = '', who = t.manager) => (await t.call(who, `/api/import-runs${query}`)).body;
  const run = async (id, query = '') => (await t.call(t.manager, `/api/import-runs/${id}${query}`)).body;
  const rollback = (id, dryRun = false, who = t.manager) => t.call(who, `/api/import-runs/${id}/rollback`, 'POST', { dryRun });
  // Everything about the people, lists and training here that a rollback has to restore. Not ids that are made anew, or times.
  const state = async () => {
    const all = async (sql) => (await t.env.DB.prepare(sql).all()).results;
    return JSON.stringify({
      people: await all(`SELECT p.user_id, u.name, p.first_name, p.middle_name, p.last_name, p.hr_employee_id, p.hr_id_confirmed_by, p.work_email, p.start_date, p.last_day, p.archived_at, p.identity_status, p.manager_user_id, d.name AS department, j.name AS job, p.primary_facility_id, m.status,
        (SELECT group_concat(e.name) FROM training_profile_equipment x JOIN training_equipment e ON e.id=x.equipment_id WHERE x.profile_id=p.id) AS equipment FROM employee_training_profiles p JOIN users u ON u.id=p.user_id LEFT JOIN memberships m ON m.user_id=p.user_id LEFT JOIN departments d ON d.id=p.department_id LEFT JOIN training_job_types j ON j.id=p.job_type_id ORDER BY p.user_id`),
      lists: [await all('SELECT name FROM departments ORDER BY name'), await all('SELECT name FROM training_job_types ORDER BY name'), await all('SELECT name FROM training_equipment ORDER BY name')],
      usedBy: await all('SELECT e.name, d.name AS department, j.name AS job FROM training_equipment_users x JOIN training_equipment e ON e.id=x.equipment_id LEFT JOIN departments d ON d.id=x.department_id LEFT JOIN training_job_types j ON j.id=x.job_type_id ORDER BY 1, 2, 3'),
      courses: await all('SELECT title, assign_mode, assign_everyone FROM training_courses ORDER BY title'), required: await all(`SELECT c.title, e.name FROM training_requirement_equipment x JOIN training_requirements r ON r.id=x.requirement_id AND r.active=1 JOIN training_courses c ON c.id=r.course_id JOIN training_equipment e ON e.id=x.equipment_id ORDER BY 1, 2`),
      training: await all(`SELECT c.title, ta.employee_user_id, ta.status FROM training_assignments ta JOIN training_courses c ON c.id=ta.course_id WHERE ta.withdrawn_at IS NULL ORDER BY 1, 2`),
      links: await all('SELECT external_id, matched_user_id, employee_id, display_name, active FROM external_directory_people ORDER BY external_id'), former: await all('SELECT user_id, first_name, last_name, email FROM employee_former_identities ORDER BY 1, 2, 3, 4'),
      review: await all('SELECT row_key, status, corrections_json, leave_out FROM employee_review_items ORDER BY row_key')
    });
  };
  return { ...t, runs, run, rollback, state };
}

test('every import is in the history with who did it and each value before and after, and can be taken back completely', async () => {
  const t = await historyFixture();
  const course = (await t.createCourse({ title: 'Press safety' }, null)).course;
  const press = await t.item('EQUIPMENT', 'Shear', { users: [{ jobTypeId: t.operator.id }], courseIds: [course.id] });
  const add = async (firstName, lastName, more = {}) => (await t.call(t.manager, '/api/training/people', 'POST', { firstName, lastName, ...more })).body.profile.userId;
  const kim = await add('Kim', 'Park', { hrEmployeeId: '2', jobTypeId: t.clerk.id, department: 'Office', email: 'kim@example.com' }), leo = await add('Leo', 'Diaz', { hrEmployeeId: '3', managerUserId: kim }), max = await add('Max', 'Orr', { hrEmployeeId: '4', jobTypeId: t.operator.id });
  const before = await t.state();
  const file = `Employee ID,First name,Last name,Work email,Job type,Department,Last day,Reports to\n1,Ana,Flores,ana@example.com,Press operator,Fabrication,,2\n2,Kim,Parker,kim@example.com,Press operator,Fabrication,,\n4,Max,Orr,,,,${daysFromNow(-1)},\n5,Bo,,,,,,\n`;
  const imported = (await t.send('employees', file, {}, { name: 'staff march.csv' })).body;
  assert.deepEqual([imported.summary.added, imported.summary.changed, imported.summary.leaving, imported.summary.waiting, imported.summary.assigned], [1, 1, 1, 1, 2]);
  let { runs } = await t.runs();
  assert.equal(runs.length, 1);
  assert.deepEqual((({ kind, startedBy, initiatedBy, source, fileName, status, counts }) => [kind, startedBy, initiatedBy, source, fileName, status, counts.added, counts.changed, counts.assigned])(runs[0]), ['EMPLOYEE', 'UPLOAD', 'Dana Trainer', 'Uploaded file', 'staff march.csv', 'DONE', 1, 1, 2]);
  const { run, changes, kinds } = await t.run(runs[0].id);
  assert.equal(run.id, imported.runId);
  assert.deepEqual(kinds, { ADDED: 2, CHANGED: 1, LEFT: 1, TO_REVIEW: 1 }, JSON.stringify(changes.map((c) => [c.entity, c.change, c.name])));
  const of = (name) => changes.find((c) => c.name === name);
  assert.deepEqual(of('Kim Parker').fields, [{ label: 'Last name', from: 'Park', to: 'Parker' }, { label: 'Job type', from: 'Clerk', to: 'Press operator' }, { label: 'Department', from: 'Office', to: 'Fabrication' }]);
  assert.deepEqual(of('Ana Flores').fields.map((f) => [f.label, f.to]), [['Employee ID', '1'], ['Work email', 'ana@example.com'], ['Job type', 'Press operator'], ['Department', 'Fabrication'], ['Reports to', 'Kim Parker']]);
  assert.ok(of('Max Orr').fields.some((f) => f.label === 'Last day' && f.to === daysFromNow(-1)));
  assert.deepEqual([of('Bo').change, of('Bo').fields[0].to, of('Fabrication').entity], ['TO_REVIEW', 'Row 5 has no last name.', 'DEPARTMENT']);
  // Looked at in bulk: searched, narrowed down, and taken along as a file.
  assert.deepEqual([(await t.run(run.id, '?q=parker')).changes.map((c) => c.name), (await t.run(run.id, '?change=LEFT')).changes.map((c) => c.name), (await t.run(run.id, '?q=100%25')).changes.length], [['Ana Flores', 'Kim Parker'], ['Max Orr'], 0]);
  const csv = await worker.fetch(jsonRequest(`/api/import-runs/${run.id}/changes.csv`, 'GET', null, t.manager.cookie, t.orgId), t.env), text = await csv.text();
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(text, /Kim Parker,EMPLOYEE,CHANGED,Last name,Park,Parker/);

  // What it would do, without doing it. Then for real: everything is as it was.
  const after = await t.state();
  let r = await t.rollback(run.id, true);
  assert.deepEqual([r.response.status, r.body.undone, r.body.kept, r.body.partly, r.body.removed, r.body.pauses], [200, 4, 0, 0, 1, false]);
  assert.equal(await t.state(), after, 'asking changes nothing');
  r = await t.rollback(run.id);
  assert.equal(r.response.status, 200, JSON.stringify(r.body));
  assert.deepEqual(JSON.parse(await t.state()), JSON.parse(before));
  assert.equal((await t.env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE name=?').bind('Ana Flores').first()).n, 0, 'somebody only this file knew is gone again');
  ({ runs } = await t.runs());
  assert.deepEqual([runs[0].status, runs[0].rolledBackBy, runs[0].rollback.undone, (await t.run(run.id)).changes.every((c) => c.outcome === 'UNDONE')], ['ROLLED_BACK', 'Dana Trainer', 4, true]);
  assert.equal((await t.rollback(run.id)).body.code, 'ALREADY_ROLLED_BACK');
  assert.ok((await t.call(t.manager, '/api/audit')).body.events.some((e) => e.action === 'people.import_rolled_back'));
  // The same file can be imported again, as if for the first time, and taken back again.
  const again = (await t.send('employees', file)).body;
  assert.deepEqual([again.summary.added, again.summary.changed, again.summary.leaving, again.summary.waiting], [1, 1, 1, 1]);
  await t.rollback(again.runId);
  assert.deepEqual(JSON.parse(await t.state()), JSON.parse(before));
  assert.ok(leo && max && press);
});

test('a rollback keeps what somebody changed since, and says so', async () => {
  const t = await historyFixture();
  const course = (await t.createCourse({ title: 'Press safety' }, null)).course;
  await t.item('EQUIPMENT', 'Shear', { users: [{ jobTypeId: t.operator.id }], courseIds: [course.id] });
  const kim = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Kim', lastName: 'Park', hrEmployeeId: '2', department: 'Office' })).body.profile.userId;
  const { runId } = (await t.send('employees', 'Employee ID,First name,Last name,Job type,Department\n1,Ana,Flores,Press operator,Fabrication\n2,Kim,Park,Welder,Fabrication\n3,Cy,Dee,Packer,Shipping\n4,Di,Ng,Press operator,\n')).body;
  const [ana, cy, di] = await Promise.all(['Ana Flores', 'Cy Dee', 'Di Ng'].map(t.person));
  // Since then: Kim's department was changed by hand, Ana did her training, Cy got an invitation, and somebody put a new hire in Shipping.
  const kims = (await t.call(t.manager, '/api/training')).body.profiles.find((p) => p.userId === kim);
  await t.call(t.manager, `/api/training/profiles/${kim}`, 'PATCH', { firstName: 'Kim', lastName: 'Park', hrEmployeeId: '2', jobTypeId: kims.jobTypeId, department: 'Quality' });
  await t.env.DB.prepare("UPDATE training_assignments SET status='VERIFIED', completed_at='2026-02-01T00:00:00.000Z' WHERE employee_user_id=?").bind(ana.userId).run();
  await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'New', lastName: 'Hire', department: 'Shipping' });
  await t.call(t.manager, '/api/invitations', 'POST', { firstName: 'Cy', lastName: 'Dee', email: 'cy@example.com', role: 'EMPLOYEE', facilityScope: 'ALL', personUserId: cy.userId });
  const r = await t.rollback(runId);
  assert.equal(r.response.status, 200, JSON.stringify(r.body));
  const notes = Object.fromEntries(r.body.notes.map((n) => [n.name, n.note]));
  assert.match(notes['Kim Park'], /Department was changed since/);
  assert.match(notes['Ana Flores'], /Has training on record now/);
  assert.match(notes['Cy Dee'], /Has a login or invitation now/);
  assert.match(notes.Shipping, /Is used now/);
  assert.match(notes.Fabrication, /Is used now/, 'Ana is still in it');
  const now = await t.person('Kim Park');
  assert.deepEqual([now.department, now.jobTypeName, (await t.person('Ana Flores')).userId, (await t.person('Cy Dee')).userId, (await t.person('Di Ng')) ?? null], ['Quality', null, ana.userId, cy.userId, null]);
  assert.equal((await t.env.DB.prepare('SELECT status FROM training_assignments WHERE employee_user_id=?').bind(ana.userId).first()).status, 'VERIFIED', 'training that was done is never touched');
  assert.ok(!(await t.listOf('JOB_TYPE')).some((x) => x.name === 'Welder') && (await t.listOf('DEPARTMENT')).some((x) => x.name === 'Shipping'));
  assert.ok(di);
  const detail = await t.run(runId);
  assert.deepEqual(detail.changes.filter((c) => ['Kim Park', 'Ana Flores', 'Di Ng'].includes(c.name)).map((c) => [c.name, c.outcome]).sort(), [['Ana Flores', 'KEPT'], ['Di Ng', 'UNDONE'], ['Kim Park', 'PARTLY']]);
});

test('employee IDs that were passed on go back to who had them, unless somebody else has them now', async () => {
  const t = await historyFixture();
  const add = async (firstName, lastName, hrEmployeeId) => (await t.call(t.manager, '/api/training/people', 'POST', { firstName, lastName, hrEmployeeId, email: `${firstName.toLowerCase()}@example.com` })).body.profile.userId;
  const [ana, bo] = [await add('Ana', 'Flores', '7'), await add('Bo', 'Reed', '8')];
  // A file that gives each the other's ID: the addresses say who is who, so it is done right away.
  const first = (await t.send('employees', 'Employee ID,First name,Last name,Work email\n8,Ana,Flores,ana@example.com\n7,Bo,Reed,bo@example.com\n')).body;
  assert.deepEqual([first.summary.changed, (await t.person('Ana Flores')).employeeId, (await t.person('Bo Reed')).employeeId], [2, '8', '7']);
  // An ID that somebody else has, and nothing else to go by: somebody decides.
  const asked = (await t.send('employees', 'Employee ID,First name,Last name\n8,Cleo,Marsh\n')).body;
  assert.equal(asked.summary.waiting, 1);
  const [waiting] = (await t.reviews()).items;
  assert.equal((await t.settle([{ id: waiting.id, action: 'NEW', moveEmployeeId: true }])).response.status, 200);
  assert.deepEqual([(await t.person('Ana Flores')).employeeId === '8', (await t.person('Cleo Marsh')).employeeId], [false, '8']);
  const { runs } = await t.runs();
  assert.deepEqual(runs.map((r) => [r.startedBy, r.initiatedBy]), [['REVIEW', 'Dana Trainer'], ['UPLOAD', 'Dana Trainer'], ['UPLOAD', 'Dana Trainer']], 'what was decided on the review page is in the history too');
  // Taking back the decision gives the ID back, and the entry waits again.
  assert.equal((await t.rollback(runs[0].id)).response.status, 200);
  assert.deepEqual([(await t.person('Ana Flores')).employeeId, Boolean(await t.person('Cleo Marsh')), (await t.reviews()).items.length], ['8', false, 1]);
  await t.rollback(asked.runId);
  assert.equal((await t.reviews()).items.length, 0);
  await t.rollback(first.runId);
  assert.deepEqual([(await t.person('Ana Flores')).employeeId, (await t.person('Bo Reed')).employeeId], ['7', '8']);
  const moved = (await t.send('employees', 'Employee ID,First name,Last name,Work email\n70,Ana,Flores,ana@example.com\n')).body;
  assert.equal((await t.person('Ana Flores')).employeeId, '70');
  await add('Cy', 'Dee', '7');
  const r = await t.rollback(moved.runId);
  assert.match(r.body.notes[0].note, /Employee ID 7 is on Cy Dee now/);
  assert.deepEqual([(await t.person('Ana Flores')).employeeId, (await t.person('Cy Dee')).employeeId], ['70', '7']);
});

test('list imports can be taken back: entries, who uses equipment, and its training', async () => {
  const t = await historyFixture();
  const course = (await t.createCourse({ title: 'Press safety' }, null)).course;
  await t.item('EQUIPMENT', 'Shear', { users: [{ jobTypeId: t.operator.id }] });
  const before = await t.state();
  const { runId, summary } = (await t.send('equipment', 'Equipment,Department,Job type,Training\nShear,Fabrication,Clerk,Press safety\nLathe,Tool room,Turner,Press safety\nHoist,,,\n', {}, { name: 'machines.csv' })).body;
  assert.deepEqual([summary.added, summary.changed, summary.assigned], [2, 1, 1]);
  const { run, changes } = await t.run(runId);
  assert.deepEqual([run.kind, run.fileName, changes.find((c) => c.name === 'Shear').fields], ['EQUIPMENT', 'machines.csv', [{ label: 'Used by', from: '', to: 'Fabrication, Clerk' }, { label: 'Training', from: '', to: 'Press safety' }]]);
  assert.deepEqual(changes.find((c) => c.entity === 'COURSE').fields, [{ label: 'Who must take it', from: 'Assigned by hand', to: 'Certain people' }]);
  assert.equal((await t.rollback(runId)).response.status, 200);
  assert.deepEqual(JSON.parse(await t.state()), JSON.parse(before));
  // Equipment somebody uses by now stays.
  const second = (await t.send('equipment', 'Equipment\nLathe\nHoist\n')).body;
  const lathe = (await t.listOf('EQUIPMENT')).find((x) => x.name === 'Lathe');
  await t.call(t.manager, `/api/training/lists/${lathe.id}`, 'PATCH', { employeeIds: [t.coworker.id] });
  const r = await t.rollback(second.runId);
  assert.deepEqual([r.body.undone, r.body.partly, r.body.notes[0].name, (await t.listOf('EQUIPMENT')).map((x) => x.name)], [1, 1, 'Lathe', ['Lathe', 'Press brake', 'Shear']]);
  const plain = (await t.send('departments', 'Department\nPaint\nShip\n')).body;
  await t.rollback(plain.runId);
  assert.equal((await t.listOf('DEPARTMENT')).some((x) => ['Paint', 'Ship'].includes(x.name)), false);
});

test('syncs are in the history: automatic or by whom, failed ones too, and a rollback pauses the source', async () => {
  const t = await syncFixture({ whenMissing: 'REMOVE' });
  const sam = (lastDay = '') => ['1', 'Sam', '', 'Operator', 'sam@example.com', '', '', '', '', '', lastDay];
  t.source.rows = [sam(), ['2', 'Bo', '', 'Reed'], ['3', 'Cy', '', 'Dee', '', '', '', '', '2']];
  const id = await t.connect();
  await t.run(id);
  const runs = async (query = '') => (await t.call(t.manager, `/api/import-runs${query}`)).body.runs;
  const due = () => t.env.DB.prepare("UPDATE integration_sync_cursors SET next_sync_at=datetime('now','-1 minute')").run();
  await due();
  await worker.scheduled({}, t.env, null);
  assert.equal((await runs()).length, 1, 'an automatic sync that changed nothing is not in the way');
  assert.deepEqual((await runs('?all=1')).map((x) => [x.startedBy, x.initiatedBy, x.changeCount > 0]), [['SCHEDULE', null, false], ['PERSON', 'Dana Trainer', true]]);
  // The list is wrong one night: Sam has left, and Bo is missing.
  await t.env.DB.prepare("INSERT INTO training_assignments (id, organization_id, course_id, employee_user_id, task_id, status, started_at) SELECT 'open-one', organization_id, id, ?, (SELECT id FROM tasks LIMIT 1), 'IN_PROGRESS', '2026-01-01T00:00:00.000Z' FROM training_courses WHERE 0").bind(t.employee.id).run();
  const { course } = await t.createCourse({ title: 'Given by hand' }, null), open = await t.assign(course.id);
  t.source.rows = [sam(daysFromNow(-1)), ['3', 'Cy', '', 'Dee']];
  await due();
  await worker.scheduled({}, t.env, null);
  const bad = (await runs())[0];
  assert.deepEqual([bad.startedBy, bad.counts.leaving, (await t.call(t.employee, '/api/training')).response.status, (await t.list()).has('Bo Reed')], ['SCHEDULE', 2, 403, false]);
  assert.equal((await t.env.DB.prepare('SELECT status FROM training_assignments WHERE id=?').bind(open.id).first()).status, 'WAIVED');
  const detail = (await t.call(t.manager, `/api/import-runs/${bad.id}`)).body;
  assert.ok(detail.changes.find((c) => c.name === 'Sam Operator').fields.some((f) => f.label === 'App access' && f.to === 'No'));
  assert.deepEqual(detail.changes.find((c) => c.name === 'Cy Dee').fields, [{ label: 'Reports to', from: 'Bo Reed', to: '' }], 'what followed from it is there as well');
  const r = await t.call(t.manager, `/api/import-runs/${bad.id}/rollback`, 'POST', {});
  assert.deepEqual([r.response.status, r.body.pauses], [200, true], JSON.stringify(r.body));
  assert.equal((await t.call(t.employee, '/api/training')).response.status, 200, 'Sam is back in');
  const list = await t.list();
  assert.deepEqual([list.get('Cy Dee').managerName, list.get('Sam Operator').lastDay, (await t.env.DB.prepare('SELECT status FROM training_assignments WHERE id=?').bind(open.id).first()).status], ['Bo Reed', null, 'ASSIGNED'], 'also training somebody gave by hand');
  const connection = (await t.call(t.manager, '/api/employee-sync')).body.connections[0];
  assert.equal(connection.paused, true);
  await due();
  await worker.scheduled({}, t.env, null);
  assert.ok((await t.list()).has('Bo Reed'), 'the next night does not do it again');
  // With the list corrected it goes on as if nothing had happened.
  t.source.rows = [sam(), ['2', 'Bo', '', 'Reed'], ['3', 'Cy', '', 'Dee', '', '', '', '', '2']];
  await t.call(t.manager, `/api/employee-sync/${id}`, 'PATCH', { paused: false });
  const next = await t.run(id);
  assert.deepEqual([next.added, next.changed, next.leaving, next.waiting, next.unchanged], [0, 0, 0, 0, 3]);
  // A sync that fails is there with its reason, and cannot be rolled back.
  t.source.status = 401;
  assert.equal((await t.call(t.manager, `/api/employee-sync/${id}/run`, 'POST', {})).response.status >= 400, true);
  const failed = (await runs())[0];
  assert.deepEqual([failed.status, /refused access/.test(failed.error)], ['FAILED', true]);
  assert.equal((await t.call(t.manager, `/api/import-runs/${failed.id}/rollback`, 'POST', {})).body.code, 'NOTHING_TO_ROLL_BACK');
  t.source.status = 200;
  assert.equal((await t.run(id)).unchanged, 3);
  // Its history outlives the source.
  await t.call(t.manager, `/api/employee-sync/${id}`, 'DELETE');
  assert.equal((await runs()).find((x) => x.id === bad.id).source, 'HR list');
});

test('the history is for whoever may import, and only of their own organization', async () => {
  const t = await historyFixture();
  const people = (await t.send('employees', 'First name,Last name,Employee ID\nAna,Flores,1\n')).body.runId, departments = (await t.send('departments', 'Department\nPaint\n')).body.runId;
  assert.equal((await t.call(t.employee, '/api/import-runs')).response.status, 403);
  assert.equal((await t.rollback(people, false, t.employee)).response.status, 403);
  // Somebody who keeps the lists but not the employees sees just the list imports.
  await t.env.DB.prepare("UPDATE memberships SET role='SAFETY_MANAGER' WHERE user_id=?").bind(t.coworker.id).run();
  assert.deepEqual((await t.runs('', t.coworker)).runs.map((x) => x.kind), ['DEPARTMENT']);
  assert.equal((await t.call(t.coworker, `/api/import-runs/${people}`)).response.status, 404);
  assert.equal((await t.rollback(departments, true, t.coworker)).response.status, 200);
  const reg = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', { name: 'Out Sider', organizationName: 'Other History Org', email: 'outsider8@example.com', password: 'SecurePassword123' }), t.env));
  const outside = (path, method = 'GET', body = null) => worker.fetch(jsonRequest(path, method, body, cookieFrom(reg.response), reg.body.organizationId), t.env).then(responseJson);
  assert.equal((await outside('/api/import-runs')).body.runs.length, 0);
  for (const [method, path] of [['GET', ''], ['GET', '/changes.csv'], ['POST', '/rollback']]) assert.equal((await worker.fetch(jsonRequest(`/api/import-runs/${people}${path}`, method, method === 'POST' ? {} : null, cookieFrom(reg.response), reg.body.organizationId), t.env)).status, 404, path);
  assert.ok(await t.person('Ana Flores'));
});

test('entries can be reviewed before the import, and whatever is left waits afterwards', async () => {
  const t = await historyFixture();
  const kim = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Kim', lastName: 'Park' })).body.profile.userId;
  const file = 'Employee ID,First name,Last name,Department\n1,Ana,Flores,Fab\n2,Kim,Park,Fab\n3,Bo,,Fab\n4,Temp,Badge,Fab\n5,Cy,,Fab\n';
  let r = await t.look('employees', file);
  assert.deepEqual([r.body.summary.waiting, r.body.review.map((x) => [x.key, x.candidates.length]), r.body.leftOut], [3, [['id:2|kim park', 1], ['id:3|bo', 0], ['id:5|cy', 0]], []]);
  assert.equal(r.body.changes.find((c) => c.name === 'Temp Badge').key, 'id:4|temp badge');
  const decisions = { 'id:2|kim park': { action: 'MATCH', userId: kim }, 'id:3|bo': { action: 'NEW', entry: { lastName: 'Reed' } }, 'id:4|temp badge': { action: 'IGNORE', leaveOut: 'ONCE' } };
  r = await t.look('employees', file, { decisions });
  assert.deepEqual([r.body.summary.added, r.body.summary.changed, r.body.summary.waiting, r.body.summary.ignored, r.body.review.map((x) => x.key), r.body.leftOut.map((x) => [x.key, x.leaveOut])], [2, 1, 1, 1, ['id:5|cy'], [['id:4|temp badge', 'ONCE']]]);
  assert.equal((await t.reviews()).items.length + (await t.reviews()).ignored.length, 0, 'still only looking');
  r = await t.send('employees', file, { decisions });
  assert.deepEqual([(await t.person('Kim Park')).userId, (await t.person('Kim Park')).employeeId, (await t.person('Bo Reed')).employeeId, (await t.person('Temp Badge')) ?? null], [kim, '2', '3', null]);
  assert.deepEqual([(await t.reviews()).items.map((x) => x.entry.firstName), (await t.reviews()).ignored.map((x) => [x.entry.firstName, x.leaveOut])], [['Cy'], [['Temp', 'ONCE']]]);
  // One person for two entries, or somebody who is not here: that entry still waits, and it says why.
  r = await t.look('employees', 'Employee ID,First name,Last name\n20,Max,Orr\n21,Mia,Orr\n', { decisions: { 'id:20|max orr': { action: 'MATCH', userId: kim }, 'id:21|mia orr': { action: 'MATCH', userId: kim } } });
  assert.match(r.body.problems.join(), /Mia Orr: Kim Park was chosen for another entry as well/);
  r = await t.look('employees', 'Employee ID,First name,Last name\n2,Kim,Park\n21,Mia,Orr\n', { decisions: { 'id:21|mia orr': { action: 'MATCH', userId: kim } } });
  assert.deepEqual(r.body.review.map((x) => x.key), ['id:2|kim park'], 'the entry that says it is Kim is looked at, not added a second time');
  // The whole import goes back, with what was decided beforehand.
  const before = await t.state(), third = (await t.send('employees', 'Employee ID,First name,Last name\n30,Zoe,\n', { decisions: { 'id:30|zoe': { action: 'NEW', entry: { lastName: 'Hart' } } } })).body;
  assert.ok(await t.person('Zoe Hart'));
  await t.rollback(third.runId);
  assert.deepEqual(JSON.parse(await t.state()), JSON.parse(before));
});

test('leaving an entry out lasts once, until a day, or for good, and can be changed', async () => {
  const t = await importFixture();
  const file = 'Employee ID,First name,Last name\n1,Temp,\n';
  const ignored = async () => (await t.reviews()).ignored, items = async () => (await t.reviews()).items;
  const waiting = async () => { const s = (await t.send('employees', file)).body.summary; return [s.waiting, s.ignored]; };
  assert.deepEqual(await waiting(), [1, 0]);
  // Only this time: the next file asks again.
  await t.settle([{ id: (await items())[0].id, action: 'IGNORE', leaveOut: 'ONCE' }]);
  assert.deepEqual([(await ignored())[0].leaveOut, (await items()).length], ['ONCE', 0]);
  assert.deepEqual(await waiting(), [1, 0]);
  // For good, then changed to a day, then to once.
  await t.settle([{ id: (await items())[0].id, action: 'IGNORE', leaveOut: 'ALWAYS' }]);
  assert.deepEqual([await waiting(), await waiting()], [[0, 1], [0, 1]]);
  const [entry] = await ignored();
  for (const until of ['', '2020-01-01', 'soon']) assert.equal((await t.settle([{ id: entry.id, action: 'IGNORE', leaveOut: 'UNTIL', until }])).response.status, 400, until);
  assert.equal((await t.settle([{ id: entry.id, action: 'IGNORE', leaveOut: 'UNTIL', until: daysFromNow(30) }])).response.status, 200);
  assert.deepEqual([await waiting(), (await ignored())[0].until], [[0, 1], daysFromNow(30)]);
  await t.env.DB.prepare('UPDATE employee_review_items SET leave_out_until=?').bind(daysFromNow(0)).run();
  assert.deepEqual(await waiting(), [1, 0], 'the day has come');
  // Or right in the import, where it can be taken back in as well.
  await t.send('employees', file, { decisions: { 'id:1|temp': { action: 'IGNORE', leaveOut: 'ALWAYS' } } });
  assert.deepEqual(await waiting(), [0, 1]);
  const r = await t.look('employees', file, { decisions: { 'id:1|temp': { action: 'INCLUDE' } } });
  assert.deepEqual([r.body.summary.waiting, r.body.summary.ignored, r.body.review[0].key], [1, 0, 'id:1|temp']);
  await t.send('employees', file, { decisions: { 'id:1|temp': { action: 'NEW', entry: { lastName: 'Badge' } } } });
  assert.ok(await t.person('Temp Badge'));
  assert.equal((await ignored()).length, 0);
});

test('equipment shows the employees who use it besides their job, and they can be set there', async () => {
  const t = await rosterFixture();
  const course = (await t.createCourse({ title: 'Band saw safety' }, null)).course;
  const saw = await t.item('EQUIPMENT', 'Band saw', { users: [{ jobTypeId: t.operator.id }], courseIds: [course.id] });
  assert.deepEqual(saw.employees, []);
  await t.call(t.manager, `/api/training/profiles/${t.coworker.id}`, 'PATCH', { equipmentIds: [saw.id] });
  const item = async () => (await t.call(t.manager, '/api/training/lists')).body.lists.find((x) => x.id === saw.id), edit = (body) => t.call(t.manager, `/api/training/lists/${saw.id}`, 'PATCH', body);
  assert.deepEqual((await item()).employees, [{ userId: t.coworker.id, name: 'Lee Coworker' }], 'added on the employee, shown on the equipment');
  const me = (await peopleList(t)).find((p) => p.role === 'OWNER').userId;
  let r = await edit({ employeeIds: [me] });
  assert.deepEqual([r.response.status, r.body.assigned, r.body.withdrawn, r.body.item.employees.map((x) => x.name)], [200, 1, 1, ['Dana Trainer']]);
  const profile = async (id) => (await t.call(t.manager, '/api/training')).body.profiles.find((p) => p.userId === id).equipmentIds;
  assert.deepEqual([await profile(me), await profile(t.coworker.id)], [[saw.id], []], 'and the other way around');
  assert.deepEqual((await edit({ name: 'Bandsaw' })).body.item.employees.length, 1, 'saving something else leaves them alone');
  assert.equal((await edit({ employeeIds: ['nobody'] })).body.code, 'INVALID_EMPLOYEE');
  assert.equal((await edit({ employeeIds: [] })).body.withdrawn, 1);
});

test('trying a quiz as somebody else grades it for real and records nothing', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse({}, { ...(await Promise.resolve({})), title: 'LOTO check', passingScore: 100, maxAttempts: 2, questions: [
    { type: 'MULTIPLE', prompt: 'Which need a lock?', options: ['Electrical', 'Hydraulic', 'Coffee'], correct: [0, 1], explanation: 'SECRET-WHY' }, { type: 'TRUE_FALSE', prompt: 'Lock first?', correct: [0] }] });
  const assignment = await t.assign(course.id);
  await t.review(t.employee, assignment.id, material);
  const as = async (method, path, body) => { const request = jsonRequest(path, method, body, t.manager.cookie, t.orgId); request.headers.set('x-view-as', t.employee.id); return responseJson(await worker.fetch(request, t.env)); };
  const url = `/api/training/assignments/${assignment.id}/quizzes/${quizId}/preview`;
  const dump = async () => JSON.stringify(await Promise.all(['training_assignments', 'training_quiz_attempts', 'training_assignment_events', 'employee_certifications', 'audit_events'].map((table) => t.env.DB.prepare(`SELECT * FROM ${table}`).all())));
  const before = await dump();
  assert.ok(!JSON.stringify((await as('GET', url)).body).includes('correct'));
  const tried = async (answers) => (await as('POST', url, { answers })).body.attempt;
  // The situation that went wrong: a wrong answer ticked as well, with 100% needed.
  let a = await tried([[0, 1, 2], [0]]);
  assert.deepEqual([a.score, a.passed, a.passingScore, a.questions], [50, false, 100, []]);
  assert.ok(!JSON.stringify(a).includes('SECRET-WHY'), 'and it does not give the answers away');
  for (const [answers, score] of [[[[0], [0]], 75], [[[2], [0]], 50], [[[0, 2], [0]], 50], [[[0, 1], [1]], 50]]) { a = await tried(answers); assert.deepEqual([a.score, a.passed], [score, false], JSON.stringify(answers)); }
  a = await tried([[0, 1], [0]]);
  assert.deepEqual([a.score, a.passed, a.questions[0].explanation], [100, true, 'SECRET-WHY']);
  assert.equal((await as('POST', url, { answers: [[0, 1]] })).body.code, 'QUIZ_UNANSWERED');
  assert.equal(await dump(), before, 'nothing was recorded');
  // The same answers from the employee are graded the same.
  const real = (await t.take(t.employee, assignment.id, quizId, [[0, 1, 2], [0]])).body.attempt;
  assert.deepEqual([real.score, real.passed], [50, false]);
  assert.equal((await t.call(t.employee, url, 'POST', { answers: [[0, 1], [0]] })).response.status, 403, 'an employee cannot try answers out');
  assert.equal((await as('POST', `/api/training/assignments/${assignment.id}/quizzes/${quizId}/attempts`, {})).body.code, 'VIEW_AS_READ_ONLY');
});

test('every attempt can be looked at again with its answers, score, passing score and revisions of that time', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse();
  const assignment = await t.assign(course.id);
  const publish = async (passingScore) => { await t.call(t.manager, `/api/training/quizzes/${quizId}`, 'PUT', { ...t.quizBody(), passingScore, maxAttempts: 9 }); await t.call(t.manager, `/api/training/quizzes/${quizId}/publish`, 'POST', {}); };
  const detail = async (who = t.employee) => (await t.call(who, `/api/training/assignments/${assignment.id}`)).body;
  await t.review(t.employee, assignment.id, material);
  await t.take(t.employee, assignment.id, quizId, [[0], [0], [1]]); // 83% of 60 needed.
  await publish(90);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = (await t.revise(course.id, material.id)).body.material;
  await t.review(t.employee, assignment.id, second);
  await t.take(t.employee, assignment.id, quizId, QUIZ_WRONG);
  assert.deepEqual((await detail()).quizAttempts, [], 'nothing to look at before it is passed');
  const attempts = (await detail(t.manager)).quizAttempts;
  assert.deepEqual(attempts.map((a) => [a.number, a.quizVersion, a.score, a.passingScoreThen, a.passedThen, a.passed, a.passingScore, a.materials]), [
    [2, 2, 0, 90, false, false, 90, [{ title: 'LOTO Procedure', revision: 2 }]], [1, 1, 83, 60, true, false, 90, [{ title: 'LOTO Procedure', revision: 1 }]]]);
  const look = (who, id = attempts[1].id) => t.call(who, `/api/training/quiz-attempts/${id}`);
  const { attempt } = (await look(t.manager)).body;
  assert.deepEqual([attempt.questions.map((q) => q.chosen), attempt.questions.map((q) => q.credit), attempt.passingScoreThen], [[[0], [0], [1]], [1, 0.5, 1], 60]);
  assert.equal((await look(t.employee)).body.code, 'QUIZ_NOT_PASSED_YET');
  // Passed: now everything can be looked at, the failed ones as well.
  await t.take(t.employee, assignment.id, quizId, QUIZ_RIGHT);
  assert.equal((await detail()).quizAttempts.length, 3);
  assert.deepEqual((await look(t.employee)).body.attempt.questions.map((q) => q.correct !== undefined), [true, true, true]);
  // They have to take it again: what they could look at is closed until they pass again, in the old record too.
  await t.call(t.employee, `/api/training/assignments/${assignment.id}`, 'PATCH', { status: 'COMPLETED', acknowledged: true });
  const again = await t.assign(course.id);
  assert.ok(again?.id);
  assert.deepEqual([(await look(t.employee)).body.code, (await detail()).quizAttempts.length], ['QUIZ_NOT_PASSED_YET', 0]);
  // A manager who takes the training is an employee like any other.
  const mine = await t.assign(course.id, { id: (await t.call(t.manager, '/api/auth/me')).body.user.id });
  await t.review(t.manager, mine.id, second);
  const failed = (await t.take(t.manager, mine.id, quizId, QUIZ_WRONG)).body.attempt;
  assert.deepEqual([failed.questions, (await look(t.manager, failed.id)).body.code, (await t.call(t.manager, `/api/training/assignments/${mine.id}`)).body.quizAttempts], [[], 'QUIZ_NOT_PASSED_YET', []]);
  assert.equal((await t.call(t.coworker, `/api/training/quiz-attempts/${attempts[1].id}`)).response.status, 404);
});

test('people who sign in with a code see only the attempts of that sign-in', async () => {
  const t = await trainingProgramFixture();
  const { course, quizId } = await t.createCourse({ deliveryType: 'TOOLBOX_TALK' });
  const token = (await t.call(t.manager, `/api/training/courses/${course.id}/link`, 'POST', {})).body.link.url.split('/').pop();
  const raw = async (path, { method = 'GET', body = null, session = '' } = {}) => { const request = jsonRequest(path, method, body); if (session) request.headers.set('x-training-session', session); return responseJson(await worker.fetch(request, t.env)); };
  await t.assign(course.id, { id: (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Nia', lastName: 'New' })).body.profile.userId });
  const signIn = async () => (await raw(`/api/public/training/${token}/start`, { method: 'POST', body: { firstName: 'Nia', lastName: 'New' } })).body.session;
  const session = await signIn(), item = (await raw('/api/public/training-session', { session })).body.path[0];
  for (const action of ['OPENED', 'REVIEWED']) await raw(`/api/public/training-session/materials/${item.id}`, { method: 'POST', session, body: { action, viewed: [[0, 1]], acknowledged: true, revisionId: item.revisionId } });
  const started = (await raw(`/api/public/training-session/quizzes/${quizId}/attempts`, { method: 'POST', session, body: {} })).body.attempt;
  await raw(`/api/public/training-session/quiz-attempts/${started.id}/submit`, { method: 'POST', session, body: { answers: QUIZ_WRONG } });
  assert.equal((await raw('/api/public/training-session', { session })).body.quizAttempts.length, 0, 'nothing before it is passed');
  assert.equal((await raw(`/api/public/training-session/quiz-attempts/${started.id}`, { session })).body.code, 'QUIZ_NOT_PASSED_YET');
  const passing = (await raw(`/api/public/training-session/quizzes/${quizId}/attempts`, { method: 'POST', session, body: {} })).body.attempt;
  await raw(`/api/public/training-session/quiz-attempts/${passing.id}/submit`, { method: 'POST', session, body: { answers: QUIZ_RIGHT } });
  assert.equal((await raw('/api/public/training-session', { session })).body.quizAttempts.length, 2);
  assert.equal((await raw(`/api/public/training-session/quiz-attempts/${started.id}`, { session })).body.attempt.score, 0);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const later = await signIn();
  assert.equal((await raw('/api/public/training-session', { session: later })).body.quizAttempts.length, 0, 'whoever types the name next does not');
  assert.equal((await raw(`/api/public/training-session/quiz-attempts/${started.id}`, { session: later })).response.status, 404);
});

// A made-up company over many syncs, with few names to go around, where it is known who everybody really is.
test('over many syncs with namesakes, new names, new emails, and reused IDs, nobody is ever matched to somebody else', async () => {
  let seed = 20261216;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = (list) => list[Math.floor(random() * list.length)], chance = (p) => random() < p;
  const t = await syncFixture();
  const id = (t.source.rows = [['0', 'First', '', 'Person', '', '', '', '', '', '']], await t.connect());
  const firsts = ['Maria', 'Bo', 'Ana', 'Sam'], lasts = ['Lopez', 'Reed', 'Chen'];
  let nextPerson = 1, nextId = 1000;
  const company = new Map(), gone = [], truth = new Map(), seen = { auto: 0, asked: 0 };
  const address = (p) => `${p.first}.${p.last}${p.no}@example.com`.toLowerCase();
  const hire = () => { const p = { no: nextPerson++, first: pick(firsts), last: pick(lasts), start: `20${10 + Math.floor(random() * 15)}-0${1 + Math.floor(random() * 9)}-1${Math.floor(random() * 9)}` }; p.id = String(nextId++); p.email = address(p);
    // An ID or an address of somebody who left is sometimes given out again, to somebody with another name.
    const old = gone.findIndex((x) => x.first !== p.first || x.last !== p.last);
    if (old >= 0 && chance(0.5)) { const [x] = gone.splice(old, 1); if (chance(0.5)) p.id = x.id; else p.email = x.email; }
    company.set(p.no, p); };
  for (let i = 0; i < 14; i += 1) hire();
  for (let round = 0; round < 30; round += 1) {
    for (const p of [...company.values()]) {
      if (chance(0.06)) { p.last = pick(lasts); p.email = address(p); } // Married: name and address together.
      if (chance(0.04)) p.email = `new${round}.${p.no}@example.com`;
      if (chance(0.02)) { p.first = pick(firsts); p.last = pick(lasts); p.email = address(p); }
      if (chance(0.04)) { company.delete(p.no); gone.push(p); }
    }
    while (company.size < 14 || chance(0.3)) hire();
    // Exports differ: some weeks without IDs, emails or start dates.
    // IDs or emails are always there: with neither, a namesake hired the week somebody left cannot be told apart by anyone.
    const show = { id: chance(0.85), start: chance(0.6) };
    show.email = !show.id || chance(0.8);
    const listed = [...company.values()].sort(() => random() - 0.5);
    t.source.rows = listed.map((p) => [show.id ? p.id : '', p.first, '', p.last, show.email ? p.email : '', '', '', '', '', show.start ? p.start : '']);
    const personOf = (entry) => { const same = listed.filter((p) => (entry.employeeId ? p.id === entry.employeeId : entry.email ? p.email === entry.email : `${p.first} ${p.last}` === entry.name)); assert.equal(same.length, 1); return same[0].no; };
    const check = async () => {
      const rows = (await t.env.DB.prepare(`SELECT employee_id, email, display_name, matched_user_id FROM external_directory_people WHERE last_sync_run_id=(SELECT id FROM directory_sync_runs ORDER BY created_at DESC, rowid DESC LIMIT 1)`).all()).results;
      for (const row of rows) {
        const no = personOf({ employeeId: row.employee_id, email: row.email, name: row.display_name });
        if (truth.has(row.matched_user_id)) assert.equal(truth.get(row.matched_user_id), no, `round ${round}: ${JSON.stringify(row)} is not the person it was matched to`);
        truth.set(row.matched_user_id, no);
      }
      assert.equal(new Set(rows.map((x) => x.matched_user_id)).size, rows.length, 'two entries never share one record');
      return rows.length;
    };
    let summary = await t.run(id);
    seen.auto += await check();
    seen.asked += summary.waiting;
    for (let i = 0; summary.waiting && i < 5; i += 1) {
      // The administrator knows who is who. Two entries for one record are only possible one at a time.
      const used = new Set();
      const decisions = summary.review.map((x) => { const no = personOf(x.entry), same = x.candidates.find((c) => truth.get(c.userId) === no && !used.has(c.userId)); if (same) used.add(same.userId); return { externalId: x.externalId, userId: same?.userId || null }; });
      summary = (await t.decide(id, decisions)).body.summary;
      await check();
    }
    assert.equal(summary.waiting, 0, `round ${round} settles`);
  }
  assert.ok(seen.auto > 300 && seen.asked < seen.auto, `most entries need no decision: ${JSON.stringify(seen)}`);
});

test('waivers: a manager’s holds, one the app made does not, and neither disappears from the record', async () => {
  const t = await rosterFixture();
  const { course } = await t.createCourse({}, null);
  await t.group(course.id, { jobTypeIds: [t.operator.id] });
  const all = async (userId) => (await t.env.DB.prepare('SELECT status, waiver_reason, withdrawn_at IS NOT NULL AS taken_back FROM training_assignments WHERE course_id=? AND employee_user_id=? ORDER BY created_at, rowid').bind(course.id, userId).all()).results.map((a) => [a.status, a.waiver_reason, a.taken_back]);
  const pat = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Pat', lastName: 'Doe', jobTypeId: t.operator.id })).body.profile;
  assert.deepEqual([await all(t.employee.id), await all(pat.userId)], [[['ASSIGNED', '', 0]], [['ASSIGNED', '', 0]]]);
  const sams = (await t.held(t.employee))[0];
  assert.equal((await t.call(t.manager, `/api/training/assignments/${sams.id}`, 'PATCH', { status: 'WAIVED' })).body.code, 'WAIVER_REASON_REQUIRED');
  await t.call(t.manager, `/api/training/assignments/${sams.id}`, 'PATCH', { status: 'WAIVED', waiverReason: 'Certified trainer.' });
  // Leaving closes open training. Coming back brings it up again; that used to be blocked by the closed one.
  await t.call(t.manager, `/api/people/${pat.userId}`, 'DELETE');
  assert.deepEqual(await all(pat.userId), [['WAIVED', 'No longer on the employee list.', 1]]);
  await t.call(t.manager, `/api/people/${pat.userId}/restore`, 'POST', {});
  await worker.scheduled({}, t.env, null);
  assert.deepEqual(await all(pat.userId), [['WAIVED', 'No longer on the employee list.', 1], ['ASSIGNED', '', 0]]);
  assert.deepEqual(await all(t.employee.id), [['WAIVED', 'Certified trainer.', 0]], 'the manager’s waiver is left alone');
  const seen = (await t.call(t.manager, '/api/training')).body;
  assert.deepEqual(seen.assignments.filter((a) => a.courseId === course.id).map((a) => [a.status, a.withdrawn]).sort(), [['ASSIGNED', false], ['WAIVED', false], ['WAIVED', true]], 'all of them are listed');
  assert.deepEqual((({ assigned, waived, withdrawn }) => [assigned, waived, withdrawn])(seen.courseProgress.find((c) => c.courseId === course.id)), [1, 1, 1]);
});

test('employee sync is for administrators, refuses private addresses, and drops credentials on a redirect elsewhere', async () => {
  const t = await syncFixture();
  for (const [method, path] of [['GET', ''], ['POST', ''], ['POST', '/preview'], ['PATCH', '/x'], ['DELETE', '/x'], ['POST', '/x/run']]) assert.equal((await t.call(t.employee, `/api/employee-sync${path}`, method, method === 'GET' ? null : {})).response.status, 403, `${method} ${path}`);
  const attempt = (config, source = 'REPORT') => t.call(t.manager, '/api/employee-sync/preview', 'POST', { source, config, secret: 's' });
  for (const url of ['http://hr.example.com/a.csv', 'https://localhost/a.csv', 'https://10.0.0.5/a.csv']) assert.equal((await attempt({ url, auth: 'NONE' })).response.status, 400, url);
  assert.equal((await attempt({ url: 'https://x.example.com' }, 'NOPE')).body.code, 'INVALID_SYNC_SOURCE');
  assert.equal((await t.call(t.manager, '/api/employee-sync/preview', 'POST', { source: 'BAMBOOHR', config: { company: 'acme' } })).body.code, 'SYNC_SECRET_REQUIRED');
  const seen = [];
  t.env.INTEGRATION_FETCH = async (url, init) => { seen.push([url, new Headers(init.headers).get('authorization')]); return url.includes('hr.example.com') ? new Response(null, { status: 302, headers: { location: 'https://files.example.net/a.csv' } }) : new Response(csvOf([['1', 'Ana', '', 'Flores']])); };
  assert.equal((await t.preview()).response.status, 200);
  assert.deepEqual(seen, [['https://hr.example.com/staff.csv', 'Bearer very-secret-token'], ['https://files.example.net/a.csv', null]]);
  t.env.INTEGRATION_FETCH = async () => new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/latest' } });
  assert.equal((await t.preview()).body.code, 'UNSAFE_INTEGRATION_URL');
  const id = await t.connect();
  const other = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', { name: 'Outsider', organizationName: 'Elsewhere', email: 'out@example.com', password: 'SecurePassword123' }), t.env));
  for (const [method, path] of [['PATCH', ''], ['DELETE', ''], ['POST', '/run']]) assert.equal((await worker.fetch(jsonRequest(`/api/employee-sync/${id}${path}`, method, {}, cookieFrom(other.response), other.body.organizationId), t.env)).status, 404);
});

test('a login can be made without an invitation, and the temporary password is replaced at the first sign-in', async () => {
  const t = await rosterFixture();
  const body = { firstName: 'Nora', lastName: 'Quinn', email: 'nora@example.com', role: 'EMPLOYEE', facilityScope: 'LIMITED', facilityIds: [t.north], primaryFacilityId: t.north, createLogin: true };
  let r = await t.call(t.manager, '/api/training/people', 'POST', body);
  assert.equal(r.response.status, 201, JSON.stringify(r.body));
  const { temporaryPassword } = r.body.login, userId = r.body.profile.userId;
  assert.match(temporaryPassword, /^[A-Z][a-z]\d[a-z](-[A-Z][a-z]\d[a-z]){2}$/);
  const listed = async () => (await peopleList(t)).find((p) => p.userId === userId);
  assert.deepEqual((({ status, facilityScope, facilityIds }) => [status, facilityScope, facilityIds])(await listed()), ['NEW_LOGIN', 'LIMITED', [t.north]]);
  const signIn = async (password) => { const x = await t.call({ cookie: '' }, '/api/auth/login', 'POST', { email: 'nora@example.com', password }); return { ...x, cookie: cookieFrom(x.response) }; };
  const nora = await signIn(temporaryPassword);
  assert.equal((await t.call(nora, '/api/auth/me')).body.mustChangePassword, true);
  assert.equal((await t.call(nora, '/api/training')).body.code, 'PASSWORD_CHANGE_REQUIRED', 'nothing opens until it is replaced');
  assert.equal((await t.call(nora, '/api/auth/change-password', 'POST', { newPassword: temporaryPassword })).body.code, 'PASSWORD_UNCHANGED');
  r = await t.call(nora, '/api/auth/change-password', 'POST', { newPassword: 'NorasOwnPassword1' });
  assert.equal(r.response.status, 200, JSON.stringify(r.body));
  assert.equal((await t.call({ cookie: cookieFrom(r.response) }, '/api/training')).response.status, 200);
  assert.equal((await listed()).status, 'ACTIVE');
  assert.equal((await t.call({ cookie: cookieFrom(r.response) }, '/api/auth/change-password', 'POST', { currentPassword: 'wrong', newPassword: 'AnotherPassword1' })).response.status, 401, 'later changes still need the current one');

  // Someone on the list gets one later; a forgotten password is replaced; emails in use elsewhere need consent.
  const ana = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Ana', lastName: 'Flores', email: 'ana@example.com' })).body.profile;
  const bo = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Bo', lastName: 'Reed' })).body.profile;
  await t.call({ cookie: '' }, '/api/auth/register', 'POST', { name: 'Cy Dee', organizationName: 'Elsewhere', email: 'cy@example.com', password: 'SecurePassword123' });
  const cy = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Cy', lastName: 'Dee', email: 'cy@example.com' })).body.profile;
  const ownerId = (await t.call(t.manager, '/api/auth/me')).body.user.id;
  r = await t.call(t.manager, '/api/people/logins', 'POST', { userIds: [ana.userId, bo.userId, cy.userId, userId, ownerId] });
  assert.deepEqual(r.body.logins.map((l) => [l.name, Boolean(l.temporaryPassword)]), [['Ana Flores', true], ['Bo Reed', false], ['Cy Dee', false], ['Nora Quinn', true], ['Dana Trainer', false]]);
  assert.match(r.body.logins[2].problem, /another organization/);
  assert.equal((await signIn('NorasOwnPassword1')).response.status, 401);
  assert.equal((await signIn(r.body.logins[3].temporaryPassword)).response.status, 200);
  assert.equal((await t.call(t.manager, '/api/training/people', 'POST', { ...body, firstName: 'Cyd', email: 'cy@example.com' })).body.code, 'ACCOUNT_EXISTS');
  assert.ok(!(await peopleList(t)).some((p) => p.name.startsWith('Cyd')), 'nothing is half saved');
  assert.equal((await t.call(t.employee, '/api/people/logins', 'POST', { userIds: [ana.userId] })).response.status, 403);
});

test('access ends on the last day in the company’s own time zone', async () => {
  const t = await trainingProgramFixture();
  const edit = (body) => t.call(t.manager, `/api/training/profiles/${t.employee.id}`, 'PATCH', { firstName: 'Sam', lastName: 'Operator', ...body });
  const ownerId = (await t.call(t.manager, '/api/auth/me')).body.user.id;
  assert.equal((await edit({ startDate: '2026-02-01', lastDay: '2026-01-01' })).body.code, 'INVALID_LAST_DAY');
  assert.equal((await t.call(t.manager, `/api/training/profiles/${ownerId}`, 'PATCH', { lastDay: '2020-01-01' })).body.code, 'OWNER_PROTECTED');
  // Wherever it is not yet that date, they still have access.
  const west = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Pago_Pago' }).format(new Date()), tomorrow = new Date(Date.parse(west) + 86400000).toISOString().slice(0, 10);
  assert.equal((await edit({ lastDay: tomorrow, timeZone: 'Pacific/Pago_Pago' })).body.profile.lastDay, tomorrow);
  assert.equal((await t.call(t.employee, '/api/training')).response.status, 200);
  const { course } = await t.createCourse({ deliveryType: 'TOOLBOX_TALK' }, null);
  const assignment = await t.assign(course.id);
  // The date arrives without the schedule having run: the next request is refused, and the list is brought up to date.
  await t.env.DB.prepare('UPDATE employee_training_profiles SET last_day=? WHERE user_id=?').bind(west, t.employee.id).run();
  assert.equal((await t.call(t.employee, '/api/training')).body.code, 'ACCESS_ENDED');
  assert.equal((await t.call({ cookie: '' }, '/api/auth/login', 'POST', { email: 'sam@example.com', password: 'EmployeePassword123' })).body.code, 'NO_ACTIVE_ORG');
  assert.equal((await t.env.DB.prepare('SELECT status FROM training_assignments WHERE id=?').bind(assignment.id).first()).status, 'WAIVED');
  assert.deepEqual((await removedList(t)).map((p) => [p.name, p.lastDay]), [['Sam Operator', west]]);
  const token = (await t.call(t.manager, `/api/training/courses/${course.id}/link`, 'POST', {})).body.link.url.split('/').pop();
  assert.ok((await t.call({ cookie: '' }, `/api/public/training/${token}/start`, 'POST', { firstName: 'Sam', lastName: 'Operator' })).body.code === 'NOT_ON_LIST', 'nor with the sign-in code');
  assert.equal((await t.call(t.manager, `/api/people/${t.employee.id}/restore`, 'POST', {})).response.status, 200);
  assert.equal((await t.call(t.employee, '/api/training')).response.status, 200);
});

test('job types, departments and equipment are lists that administrators keep', async () => {
  const t = await rosterFixture();
  const add = (type, name, who = t.manager) => t.call(who, '/api/training/lists', 'POST', { type, name });
  const paint = (await add('DEPARTMENT', 'Paint')).body.item;
  assert.equal((await add('DEPARTMENT', 'paint')).body.code, 'LIST_NAME_TAKEN');
  assert.equal((await add('DEPARTMENT', 'Nope', t.employee)).response.status, 403);
  const person = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Ana', lastName: 'Flores', departmentId: paint.id, jobTitle: 'Painter' })).body.profile;
  assert.deepEqual([person.department, person.jobTypeName], ['Paint', 'Painter'], 'a name that is new joins the list');
  assert.equal((await t.call(t.manager, `/api/training/lists/${paint.id}`, 'PATCH', { name: 'Paint shop' })).response.status, 200);
  assert.equal((await peopleList(t)).find((p) => p.userId === person.userId).department, 'Paint shop');
  assert.equal((await t.call(t.manager, `/api/training/lists/${paint.id}`, 'DELETE')).body.code, 'LIST_ITEM_IN_USE');
  // A supervisor may use the lists but not add to them.
  await t.env.DB.prepare("UPDATE memberships SET role='SUPERVISOR' WHERE user_id=?").bind(t.employee.id).run();
  assert.equal((await t.call(t.employee, '/api/training/people', 'POST', { firstName: 'Bo', lastName: 'Reed', department: 'paint SHOP' })).response.status, 201);
  assert.equal((await t.call(t.employee, '/api/training/people', 'POST', { firstName: 'Cy', lastName: 'Dee', department: 'Brand new' })).body.code, 'LIST_ENTRY_MISSING');
  // Nor may they lock out someone who has a login by giving them a last day.
  assert.equal((await t.call(t.employee, `/api/training/profiles/${t.coworker.id}`, 'PATCH', { lastDay: '2020-01-01' })).response.status, 403);
  assert.equal((await t.call(t.employee, `/api/training/profiles/${t.coworker.id}`, 'PATCH', { notes: 'ok' })).response.status, 200);
});

test('an administrator can look at the app as someone else without being able to change anything', async () => {
  const t = await trainingProgramFixture();
  const { course, material, quizId } = await t.createCourse();
  const assignment = await t.assign(course.id);
  const as = (who, targetId, path, method = 'GET', body = null) => {
    const request = jsonRequest(path, method, body, who.cookie, t.orgId);
    request.headers.set('x-view-as', targetId);
    return worker.fetch(request, t.env).then(responseJson);
  };
  const dump = async () => JSON.stringify(await Promise.all(['training_assignments', 'training_material_reviews', 'training_quiz_attempts', 'training_assignment_events', 'tasks', 'employee_certifications', 'audit_events', 'notification_outbox'].map((table) => t.env.DB.prepare(`SELECT * FROM ${table}`).all().results)));
  let r = await t.call(t.manager, `/api/view-as/${t.employee.id}`, 'POST', {});
  assert.deepEqual([r.body.user.name, r.body.membership.role], ['Sam Operator', 'EMPLOYEE']);
  assert.equal((await t.env.DB.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE action='membership.viewed_as'").first()).n, 1, 'looking is recorded');
  const before = await dump();
  r = await as(t.manager, t.employee.id, '/api/training');
  assert.deepEqual([r.body.assignments.map((a) => a.id), r.body.canManage ?? false], [[assignment.id], false]);
  r = await as(t.manager, t.employee.id, `/api/training/assignments/${assignment.id}`);
  assert.equal(r.response.status, 200);
  assert.equal((await as(t.manager, t.employee.id, '/api/members')).response.status, 403, 'only what their role allows');
  for (const path of ['/api/dashboard', '/api/tasks', '/api/reports', '/api/facilities', '/api/notifications', '/api/incidents', '/api/equipment', '/api/chemicals']) assert.ok((await as(t.manager, t.employee.id, path)).response.status < 500, path);
  r = await as(t.manager, t.employee.id, `/api/training/assignments/${assignment.id}/quizzes/${quizId}/preview`);
  assert.equal(r.body.attempt.questions.length, 3);
  assert.ok(!JSON.stringify(r.body).includes('SECRET-WHY') && !JSON.stringify(r.body).includes('"correct"'));
  for (const [method, path, body] of [['POST', `/api/training/assignments/${assignment.id}/materials/${material.id}`, { action: 'OPENED', revisionId: material.revisionId }], ['POST', `/api/training/assignments/${assignment.id}/quizzes/${quizId}/attempts`, {}], ['PATCH', `/api/training/assignments/${assignment.id}`, { status: 'COMPLETED', acknowledgmentText: 'x' }], ['POST', '/api/reports', {}]]) {
    assert.equal((await as(t.manager, t.employee.id, path, method, body)).body.code, 'VIEW_AS_READ_ONLY');
  }
  for (const path of ['/api/assistant/conversations', '/api/security/me', '/api/audit/export.csv']) assert.equal((await as(t.manager, t.employee.id, path)).response.status, 403, path);
  assert.equal(await dump(), before, 'nothing at all was written');

  // Only administrators, only down the ladder, only inside the organization.
  assert.equal((await as(t.employee, t.coworker.id, '/api/training')).response.status, 403);
  assert.equal((await t.call(t.employee, `/api/view-as/${t.coworker.id}`, 'POST', {})).response.status, 403);
  r = await t.call(t.manager, '/api/invitations', 'POST', { firstName: 'Ada', lastName: 'Min', email: 'ada@example.com', role: 'ADMIN' });
  const admin = { cookie: cookieFrom((await t.call({ cookie: '' }, '/api/invitations/accept', 'POST', { token: inviteToken(r), password: 'EmployeePassword123' })).response) };
  const ownerId = (await t.call(t.manager, '/api/auth/me')).body.user.id;
  assert.equal((await as(admin, ownerId, '/api/training')).body.code, 'VIEW_AS_HIGHER_ROLE');
  assert.equal((await as(admin, t.employee.id, '/api/training')).response.status, 200);
  const outside = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', { name: 'Outsider', organizationName: 'Other Org', email: 'outsider@example.com', password: 'SecurePassword123' }), t.env));
  const request = jsonRequest('/api/training', 'GET', null, cookieFrom(outside.response), outside.body.organizationId);
  request.headers.set('x-view-as', t.employee.id);
  assert.equal((await worker.fetch(request, t.env)).status, 404);

  // Someone without a login can be previewed too: it shows what they would see.
  const ana = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Ana', lastName: 'Flores' })).body.profile;
  assert.equal((await t.call(t.manager, `/api/view-as/${ana.userId}`, 'POST', {})).body.hasLogin, false);
  assert.equal((await as(t.manager, ana.userId, '/api/training')).response.status, 200);
});

test('a document counts only when all of it was shown, and a video only when it was watched', async () => {
  const t = await trainingProgramFixture();
  const { course, material } = await t.createCourse({}, null);
  const form = { title: 'Clip', required: 'true', durationSeconds: '60' };
  const uploadVideo = async () => {
    const data = new FormData();
    for (const [k, v] of Object.entries(form)) data.set(k, v);
    data.set('file', new Blob(['video'], { type: 'video/mp4' }), 'clip.mp4');
    return (await responseJson(await worker.fetch(formRequest(`/api/training/courses/${course.id}/materials`, data, t.manager.cookie, t.orgId), t.env))).body.material;
  };
  const video = await uploadVideo();
  const assignment = await t.assign(course.id);
  const send = (item, action, extra = {}) => t.call(t.employee, `/api/training/assignments/${assignment.id}/materials/${item.id}`, 'POST', { action, revisionId: item.revisionId, acknowledged: true, ...extra });
  await send(material, 'OPENED');
  assert.equal((await send(material, 'REVIEWED', { viewed: [[0, 0.01]], acknowledged: false })).body.code, 'ACKNOWLEDGMENT_REQUIRED');
  let r = await send(material, 'REVIEWED');
  assert.deepEqual([r.response.status, r.body.code], [409, 'MATERIAL_NOT_FINISHED'], 'opening it is not reading it');
  r = await send(material, 'REVIEWED', { viewed: [[0, 0.05], [0.95, 1]] });
  assert.match(r.body.error, /whole document.*10%/);
  r = await send(material, 'PROGRESS', { viewed: [[0, 0.6]] });
  assert.deepEqual([r.body.percent, r.body.complete], [65, false]);
  const path = (await t.call(t.employee, `/api/training/assignments/${assignment.id}`)).body.assignment?.path || (await t.call(t.employee, `/api/training/assignments/${assignment.id}`)).body.path;
  assert.equal(path[0].viewedPercent, 65, 'progress is kept for next time');
  assert.equal((await send(video, 'OPENED')).body.code, 'TRAINING_STEP_LOCKED');
  assert.equal((await send(material, 'REVIEWED', { viewed: [[0.5, 1]] })).response.status, 200);

  assert.equal((await send(video, 'OPENED')).body.total, 60);
  r = await send(video, 'PROGRESS', { viewed: [[0, 60]], duration: 1 });
  assert.equal(r.body.percent, 0, 'a minute cannot be watched in a moment');
  assert.equal((await send(video, 'REVIEWED', { viewed: [[58, 60]] })).body.code, 'MATERIAL_NOT_FINISHED');
  const later = (seconds) => t.env.DB.prepare('UPDATE training_material_reviews SET viewed_at=? WHERE material_id=?').bind(new Date(Date.now() - seconds * 1000).toISOString(), video.id).run();
  await later(30);
  assert.equal((await send(video, 'PROGRESS', { viewed: [[0, 30]] })).body.percent, 53);
  await later(30);
  assert.equal((await send(video, 'REVIEWED', { viewed: [[30, 59]] })).response.status, 200);
});

test('people, invitations and viewing as someone are isolated between organizations', async () => {
  const t = await trainingProgramFixture();
  const { course, quizId } = await t.createCourse();
  const assignment = await t.assign(course.id);
  const invitation = (await t.call(t.manager, '/api/invitations', 'POST', { firstName: 'Ina', lastName: 'Vite', email: 'ina@example.com', role: 'EMPLOYEE' })).body.invitation;
  const person = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Ana', lastName: 'Flores' })).body.profile;
  const memberId = (await peopleList(t)).find((p) => p.userId === t.employee.id).memberId;
  const reg = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', { name: 'Outsider', organizationName: 'Elsewhere', email: 'out@example.com', password: 'SecurePassword123' }), t.env));
  const cookie = cookieFrom(reg.response), orgId = reg.body.organizationId;
  const outside = (path, method = 'GET', body = null) => worker.fetch(jsonRequest(path, method, body, cookie, orgId), t.env).then(responseJson);
  assert.deepEqual((await outside('/api/people')).body.people.map((p) => p.name), ['Outsider']);
  for (const [method, path, body] of [
    ['PATCH', `/api/invitations/${invitation.id}`, { role: 'ADMIN' }], ['POST', `/api/invitations/${invitation.id}/link`, {}],
    ['PATCH', `/api/members/${memberId}`, { role: 'ADMIN' }], ['POST', `/api/people/${t.employee.id}/restore`, {}], ['DELETE', `/api/people/${person.userId}`, null], ['POST', '/api/people/logins', { userIds: [t.employee.id] }], ['POST', `/api/view-as/${t.employee.id}`, {}],
    ['POST', `/api/training/people/${person.userId}/merge`, { intoUserId: t.employee.id }], ['POST', `/api/training/people/${person.userId}/confirm`, {}], ['GET', `/api/training/assignments/${assignment.id}/quizzes/${quizId}/preview`, null]
  ]) assert.equal((await outside(path, method, body)).response.status, 404, `${method} ${path}`);
  const own = (await outside('/api/training/people', 'POST', { firstName: 'Own', lastName: 'Person' })).body.profile;
  assert.equal((await outside(`/api/training/people/${own.userId}/merge`, 'POST', { intoUserId: t.employee.id })).response.status, 404, 'nobody can be merged into another organization');
  assert.ok((await outside('/api/training/people', 'POST', { firstName: 'Second', lastName: 'Person', managerUserId: t.employee.id })).response.status >= 400, 'a manager has to be in the same organization');
  assert.equal((await outside('/api/invitations', 'POST', { personUserId: person.userId, email: 'x@example.com', role: 'EMPLOYEE' })).response.status, 404);
});

test('somebody is active from their start date until their last day, without any status', async () => {
  const t = await historyFixture();
  const course = (await t.createCourse({ title: 'For everybody', assignMode: 'EVERYONE' })).course;
  const file = (start) => `Employee ID,First name,Last name,Work email,Start date,Status\n1,Sam,Operator,sam@example.com,${start},Active\n2,New,Starter,,${daysFromNow(10)},Terminated\n`;
  const seen = await t.look('employees', file(daysFromNow(5)));
  assert.equal(seen.body.fields.some((f) => f.field === 'status'), false);
  assert.match(seen.body.problems.join(' '), /1 row says in “Status” that the person is not active, but has no last day/);
  await t.send('employees', file(daysFromNow(5)));
  // Not started: no way in, and everybody is told when. Their training is waiting for them.
  let r = await t.call(t.employee, '/api/training');
  assert.deepEqual([r.response.status, r.body.code], [403, 'NOT_STARTED']);
  assert.match(r.body.error, /^Your access starts on [A-Z][a-z]+ \d+, \d{4}\.$/);
  r = await t.call({ cookie: '' }, '/api/auth/login', 'POST', { email: 'sam@example.com', password: 'EmployeePassword123' });
  assert.deepEqual([r.response.status, r.body.code], [403, 'NOT_STARTED']);
  assert.match((await t.call(t.employee, '/api/auth/me')).body.noAccess, /Your access starts on/);
  const open = async (name) => (await t.env.DB.prepare("SELECT COUNT(*) AS n FROM training_assignments ta JOIN users u ON u.id=ta.employee_user_id WHERE u.name=? AND ta.course_id=? AND ta.withdrawn_at IS NULL").bind(name, course.id).first()).n;
  const starter = await t.person('New Starter');
  assert.deepEqual([starter.status, starter.startDate, await open('New Starter')], ['NO_LOGIN', daysFromNow(10), 1]);
  assert.ok((await t.env.DB.prepare('SELECT due_date FROM training_assignments WHERE employee_user_id=? AND course_id=?').bind(starter.userId, course.id).first()).due_date > daysFromNow(10), 'with the time for it counted from their first day');
  // The day comes.
  await t.send('employees', file(daysFromNow(0)));
  assert.equal((await t.call(t.employee, '/api/training')).response.status, 200);
});

test('another middle initial is another person, also with the same start date', async () => {
  const t = await historyFixture();
  const b = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Employee', middleName: 'b', lastName: 'Test', startDate: '2026-01-05' })).body.profile.userId;
  const file = 'Employee ID,First name,Middle name,Last name,Start date\n2345,Employee,b,Test,01/05/2026\n3456,Employee,c,Test,01/05/2026\n';
  const seen = (await t.look('employees', file)).body;
  assert.deepEqual([seen.review, seen.changes.map((c) => [c.name, c.change])], [[], [['Employee b Test', 'CHANGED'], ['Employee c Test', 'NEW']]]);
  const only = (await t.look('employees', 'First name,Middle name,Last name,Start date\nEmployee,c,Test,01/05/2026\n')).body;
  assert.deepEqual(only.changes.map((c) => [c.name, c.change]), [['Employee c Test', 'NEW']]);
  await t.send('employees', file);
  assert.deepEqual([(await t.person('Employee b Test')).userId, (await t.person('Employee b Test')).employeeId, (await t.person('Employee c Test')).employeeId], [b, '2345', '3456']);
});

test('an entry that was left out is matched by itself once it certainly is somebody who is here', async () => {
  const t = await historyFixture();
  const b = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Employee', middleName: 'b', lastName: 'Test', startDate: '2026-01-05' })).body.profile.userId;
  const file = (start = '', dept = 'Fab') => `Employee ID,First name,Middle name,Last name,Department,Start date\n2345,Employee,b,Test,${dept},${start}\n`;
  await t.send('employees', file());
  const [waiting] = (await t.reviews()).items;
  await t.settle([{ id: waiting.id, action: 'IGNORE', leaveOut: 'ALWAYS' }]);
  let r = (await t.look('employees', file())).body;
  assert.deepEqual([r.leftOut.length, r.changes.length], [1, 0], 'nothing new: it stays out');
  // The list now has a start date, and that settles it.
  r = (await t.look('employees', file('01/05/2026'))).body;
  assert.deepEqual([r.leftOut.length, r.review.length, r.changes.map((c) => [c.name, c.change])], [0, 0, [['Employee b Test', 'CHANGED']]]);
  assert.match(r.problems[0], /Employee b Test was left out before\. The list and Employee b Test’s record agree now/);
  const done = (await t.send('employees', file('01/05/2026'))).body;
  assert.deepEqual([(await t.person('Employee b Test')).userId, (await t.person('Employee b Test')).employeeId, (await t.reviews()).ignored.length], [b, '2345', 0]);
  // Taking that back leaves them out again, as before.
  await t.rollback(done.runId);
  assert.equal((await t.reviews()).ignored.length, 1);
  await t.send('employees', file('01/05/2026'));
  // Left out on purpose, although it is clear who it is: that holds, whatever else the list says.
  const [{ key }] = (await t.look('employees', file('01/05/2026', 'Paint'))).body.changes;
  await t.send('employees', file('01/05/2026', 'Paint'), { decisions: { [key]: { action: 'IGNORE', leaveOut: 'ALWAYS' } } });
  r = (await t.look('employees', file('01/05/2026', 'Assembly'))).body;
  assert.deepEqual([r.leftOut.length, r.changes.length, (await t.person('Employee b Test')).department], [1, 0, 'Fab']);
  // The record here can be what changed, too. A sync that runs by itself does the same.
  const kim = (await t.call(t.manager, '/api/training/people', 'POST', { firstName: 'Kim', lastName: 'Park' })).body.profile.userId;
  const list = 'Employee ID,First name,Last name,Work email,Department\n9,Kim,Park,kim@example.com,Paint\n';
  await t.send('employees', list);
  await t.settle([{ id: (await t.reviews()).items[0].id, action: 'IGNORE', leaveOut: 'ALWAYS' }]);
  await t.send('employees', list);
  assert.equal((await t.person('Kim Park')).department, '', 'a name alone still proves nothing');
  await t.call(t.manager, `/api/training/profiles/${kim}`, 'PATCH', { firstName: 'Kim', lastName: 'Park', email: 'kim@example.com' });
  await t.send('employees', list);
  assert.equal((await t.person('Kim Park')).department, 'Paint');
});

// ---- Role rules ----

test('imported employees get their role from the first rule that fits, and a role chosen by hand stays', async () => {
  const t = await historyFixture();
  const safety = await t.item('DEPARTMENT', 'Safety');
  const rules = (list, who = t.manager) => t.call(who, '/api/role-rules', 'PUT', { rules: list });
  const rule = (role, more) => ({ role, hasReports: false, jobTypeIds: [], departmentIds: [], facilityIds: [], ...more });
  for (const who of [t.employee, t.coworker]) assert.equal((await t.call(who, '/api/role-rules')).response.status, 403);
  assert.equal((await rules([rule('SUPERVISOR', {})])).body.code, 'INVALID_ROLE_RULES', 'a rule asks for something');
  assert.equal((await rules([rule('OWNER', { hasReports: true })])).body.code, 'INVALID_ROLE_RULES');
  assert.equal((await rules([rule('ADMIN', { jobTypeIds: ['elsewhere'] })])).body.code, 'INVALID_ROLE_RULES');
  let r = await rules([rule('SAFETY_MANAGER', { departmentIds: [safety.id] }), rule('SUPERVISOR', { hasReports: true }), rule('AUDITOR', { jobTypeIds: [t.clerk.id], facilityIds: [t.north] })]);
  assert.equal(r.response.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await t.call(t.manager, '/api/role-rules')).body.rules.map((x) => [x.role, x.hasReports, x.departmentIds.length, x.jobTypeIds.length, x.facilityIds.length]), [['SAFETY_MANAGER', false, 1, 0, 0], ['SUPERVISOR', true, 0, 0, 0], ['AUDITOR', false, 0, 1, 1]]);
  assert.match((await t.call(t.manager, `/api/training/lists/${safety.id}`, 'DELETE')).body.error, /1 role rule/);

  const before = await t.state();
  const file = 'Employee ID,First name,Last name,Work email,Job type,Department,Location,Reports to\n1,Ana,Flores,ana@example.com,Press operator,Safety,North,\n2,Bo,Reed,bo@example.com,Press operator,Press,North,\n3,Cy,Dee,cy@example.com,Clerk,Office,North,2\n4,Di,Ng,di@example.com,Clerk,Office,,2\n5,Sam,Operator,sam@example.com,Press operator,Press,,4\n';
  const seen = (await t.look('employees', file)).body;
  assert.deepEqual(seen.changes.map((c) => [c.name, /role ([A-Za-z /]+)$/.exec(c.details)?.[1] || '']), [['Ana Flores', 'Facility Safety Manager'], ['Bo Reed', 'Supervisor'], ['Cy Dee', 'Auditor / Consultant'], ['Di Ng', 'Supervisor'], ['Sam Operator', '']]);
  const done = (await t.send('employees', file)).body;
  const roles = async () => Object.fromEntries((await peopleList(t)).map((p) => [p.name, p.role || p.plannedRole]));
  const first = await roles();
  assert.deepEqual(['Ana Flores', 'Bo Reed', 'Cy Dee', 'Di Ng', 'Sam Operator'].map((name) => first[name]), ['SAFETY_MANAGER', 'SUPERVISOR', 'AUDITOR', 'SUPERVISOR', 'EMPLOYEE']);
  const { changes } = await t.run(done.runId);
  assert.deepEqual(changes.find((c) => c.name === 'Ana Flores').fields.at(-1), { label: 'Role', from: '', to: 'SAFETY_MANAGER' });
  assert.ok((await t.call(t.manager, '/api/audit')).body.events.some((e) => e.action === 'people.roles_by_rule'));

  // The login they get later has that role, and sees what such a role sees.
  const ids = Object.fromEntries((await peopleList(t)).map((p) => [p.name, p.userId]));
  await t.call(t.manager, '/api/people/logins', 'POST', { userIds: [ids['Ana Flores'], ids['Cy Dee'], ids['Bo Reed']] });
  let people = new Map((await peopleList(t)).map((p) => [p.name, p]));
  assert.deepEqual(['Ana Flores', 'Cy Dee', 'Bo Reed'].map((name) => [people.get(name).role, people.get(name).facilityScope, people.get(name).roleBy]), [['SAFETY_MANAGER', 'LIMITED', 'RULE'], ['AUDITOR', 'ALL', 'RULE'], ['SUPERVISOR', 'LIMITED', 'RULE']]);

  // One is changed by hand. Another has nobody reporting to them any more, and a third changes jobs.
  const ana = people.get('Ana Flores');
  assert.equal((await t.call(t.manager, `/api/members/${ana.memberId}`, 'PATCH', { role: 'EHS_ADMIN', facilityScope: 'ALL' })).response.status, 200);
  const next = (await t.send('employees', 'Employee ID,First name,Last name,Job type,Department,Location,Reports to\n1,Ana,Flores,Press operator,Safety,North,\n2,Bo,Reed,Press operator,Press,North,\n3,Cy,Dee,Press operator,Office,North,1\n4,Di,Ng,Clerk,Office,,1\n')).body;
  people = new Map((await peopleList(t)).map((p) => [p.name, p]));
  assert.deepEqual(['Ana Flores', 'Bo Reed', 'Cy Dee', 'Di Ng'].map((name) => people.get(name).role || people.get(name).plannedRole), ['EHS_ADMIN', 'EMPLOYEE', 'EMPLOYEE', 'SUPERVISOR']);
  assert.equal(people.get('Cy Dee').facilityScope, 'LIMITED', 'no longer an auditor, so back to their own location');
  // Back to automatic.
  assert.equal((await t.call(t.manager, `/api/members/${ana.memberId}`, 'PATCH', { role: 'AUTO', facilityScope: 'ALL' })).response.status, 200);
  assert.equal((await peopleList(t)).find((p) => p.name === 'Ana Flores').role, 'SAFETY_MANAGER');

  // A rollback brings the roles back too, and keeps one that was chosen since.
  await t.call(t.manager, `/api/members/${people.get('Bo Reed').memberId}`, 'PATCH', { role: 'EXECUTIVE', facilityScope: 'ALL' });
  r = await t.rollback(next.runId);
  assert.deepEqual(r.body.notes.map((n) => [n.name, n.note]), [['Bo Reed', 'The role was changed since.']]);
  people = new Map((await peopleList(t)).map((p) => [p.name, p]));
  assert.deepEqual(['Bo Reed', 'Cy Dee'].map((name) => [people.get(name).role, people.get(name).facilityScope]), [['EXECUTIVE', 'ALL'], ['AUDITOR', 'ALL']]);
  assert.ok(before);
});

test('the rules can be used for people who are here already, and a trainer cannot use them to make administrators', async () => {
  const t = await historyFixture();
  const add = async (firstName, lastName, more = {}, who = t.manager) => (await t.call(who, '/api/training/people', 'POST', { firstName, lastName, ...more })).body.profile.userId;
  const bo = await add('Bo', 'Reed', { jobTypeId: t.clerk.id }), cy = await add('Cy', 'Dee', { managerUserId: bo });
  await t.call(t.manager, '/api/invitations', 'POST', { firstName: 'Di', lastName: 'Ng', email: 'di@example.com', jobTypeId: t.clerk.id, role: 'AUTO' });
  await t.call(t.manager, '/api/invitations', 'POST', { firstName: 'Eli', lastName: 'Kay', email: 'eli@example.com', jobTypeId: t.clerk.id, role: 'EMPLOYEE' });
  await t.call(t.manager, '/api/role-rules', 'PUT', { rules: [{ role: 'ADMIN', jobTypeIds: [t.clerk.id] }, { role: 'SUPERVISOR', hasReports: true }] });
  const role = async (id) => { const p = (await peopleList(t)).find((x) => x.userId === id || x.name === id); return p.role || p.plannedRole; };
  assert.equal(await role(bo), 'EMPLOYEE', 'saving a rule changes nobody');
  let r = (await t.call(t.manager, '/api/role-rules/apply', 'POST', { dryRun: true })).body;
  assert.deepEqual([r.changes.map((c) => [c.name, c.from, c.to]), r.byHand.map((c) => c.name)], [[['Bo Reed', 'EMPLOYEE', 'ADMIN'], ['Di Ng', 'EMPLOYEE', 'ADMIN']], ['Eli Kay', 'Lee Coworker']]);
  assert.equal(await role(bo), 'EMPLOYEE');
  r = (await t.call(t.manager, '/api/role-rules/apply', 'POST', {})).body;
  assert.deepEqual([r.changes.length, await role(bo), await role('Di Ng'), await role('Eli Kay')], [2, 'ADMIN', 'ADMIN', 'EMPLOYEE']);
  assert.equal((await t.call(t.manager, '/api/role-rules/apply', 'POST', { byHand: true })).body.changes.length, 2);
  assert.equal(await role('Eli Kay'), 'ADMIN');
  assert.equal((await t.env.DB.prepare("SELECT role FROM memberships WHERE role='OWNER'").all()).results.length, 1);
  // Somebody who runs training can change a job type, but not who is an administrator.
  await t.env.DB.prepare("UPDATE memberships SET role='SAFETY_MANAGER' WHERE user_id=?").bind(t.coworker.id).run();
  const edit = (who, jobTypeId) => t.call(who, `/api/training/profiles/${cy}`, 'PATCH', { firstName: 'Cy', lastName: 'Dee', jobTypeId });
  assert.equal((await edit(t.coworker, t.clerk.id)).response.status, 200);
  assert.equal(await role(cy), 'EMPLOYEE');
  assert.equal((await edit(t.manager, t.clerk.id)).response.status, 200);
  assert.equal(await role(cy), 'ADMIN');
  // Another organization has nothing to do with any of it.
  const reg = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', { name: 'Out Sider', organizationName: 'Other Rules Org', email: 'outsider9@example.com', password: 'SecurePassword123' }), t.env));
  const outside = (path, method = 'GET', body = null) => worker.fetch(jsonRequest(path, method, body, cookieFrom(reg.response), reg.body.organizationId), t.env).then(responseJson);
  assert.deepEqual((await outside('/api/role-rules')).body.rules, []);
  assert.equal((await outside('/api/role-rules', 'PUT', { rules: [{ role: 'ADMIN', jobTypeIds: [t.clerk.id] }] })).body.code, 'INVALID_ROLE_RULES');
});

