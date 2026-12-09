import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';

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
  async batch(statements) { return statements.map((statement) => statement.run()); }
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

function cookieFrom(response) {
  const setCookie = response.headers.get('set-cookie');
  return setCookie ? setCookie.split(';')[0] : '';
}

async function responseJson(response) {
  const body = await response.json();
  return { response, body };
}

async function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const file of ['0001_initial.sql', '0002_workflow_engine.sql', '0003_safety_reporting.sql', '0004_corrective_actions.sql', '0005_compliance_engine.sql', '0006_training_qualifications.sql', '0007_controlled_documents.sql', '0008_inspections_audits.sql', '0009_incidents_recordkeeping.sql', '0010_safety_assets.sql', '0011_chemicals_sds.sql', '0012_jsa_permits.sql', '0013_emergency_preparedness.sql', '0014_contractors_visitors.sql', '0015_environmental_dot.sql', '0016_analytics_intelligence.sql', '0017_safety_assistant.sql', '0018_enterprise_integrations.sql', '0019_security_hardening.sql', '0020_pilot_readiness.sql', '0021_pilot_operations.sql', '0022_notifications_automation.sql', '0023_offline_mobile.sql', '0024_live_enterprise_integrations.sql', '0025_regulatory_library.sql', '0026_production_operations.sql', '0027_final_acceptance.sql', '0028_pilot_deployment_pack.sql', '0029_customer_onboarding.sql', '0030_training_course_materials.sql']) {
    const migration = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
    db.exec(migration);
  }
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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
  assert.deepEqual(result.body.profile.equipmentTags, ['forklift', 'pallet jack']);

  result = await responseJson(await worker.fetch(jsonRequest('/api/training/courses', 'POST', {
    title: 'Site Forklift Refresher',
    description: 'Site-specific refresher and practical evaluation.',
    category: 'PIT',
    deliveryType: 'ON_THE_JOB',
    durationMinutes: 45,
    passingScore: 80,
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
    facilityId,
    name: 'Forklift operators - annual site refresher',
    trainingType: 'AUTHORIZED',
    requiredRoles: ['EMPLOYEE'],
    equipmentTags: ['forklift'],
    hazardTags: ['mobile equipment'],
    dueWithinDays: 14,
    recurrenceMonths: 12,
    evidenceRequired: true,
    verificationRequired: true
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const requirementId = result.body.requirement.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/training/generate', 'POST', {}, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.created, 1);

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
    status: 'COMPLETED', score: 90, acknowledgmentText: 'I acknowledge that I completed this training and practical evaluation.'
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
    status: 'COMPLETED', score: 70, acknowledgmentText: 'I acknowledge this completion attempt.'
  }, employeeCookie, orgId), env));
  assert.equal(result.response.status, 409);
  assert.equal(result.body.code, 'PASSING_SCORE_REQUIRED');

  result = await responseJson(await worker.fetch(jsonRequest(`/api/training/assignments/${assignmentId}`, 'PATCH', {
    status: 'COMPLETED', score: 95,
    acknowledgmentText: 'I acknowledge that I completed this training and practical evaluation.',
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/training/generate', 'POST', {}, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.created, 0);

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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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
    category: 'LOTO', deliveryType: 'DOCUMENT_REVIEW', acknowledgmentRequired: true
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
    email: 'supervisor10@example.com', role: 'SUPERVISOR', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  let token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Asset Supervisor', password: 'SupervisorPassword123'
  }), env));
  const supervisorCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
    email: 'supervisor12@example.com', role: 'SUPERVISOR', facilityScope: 'LIMITED', facilityIds: [facilityId]
  }, ownerCookie, orgId), env));
  let token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Permit Supervisor', password: 'SupervisorPassword123'
  }), env));
  const supervisorCookie = cookieFrom(result.response);

  // Employee
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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
    let r = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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
    let r = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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


test('phase 18 enterprise integrations configure SSO, stage directory sync, queue CMMS work, export OSHA ITA preparation data, and enforce permissions', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Integration Owner', organizationName: 'Integration Manufacturing', email: 'owner18@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response); const orgId = result.body.organizationId;

  result = await responseJson(await worker.fetch(jsonRequest('/api/facilities', 'POST', { name: 'Integration Plant', code: 'INT' }, ownerCookie, orgId), env));
  const facilityId = result.body.facility.id;

  // Admin can manage integrations while a safety manager receives read-only visibility.
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
    email: 'admin18@example.com', role: 'ADMIN', facilityScope: 'ALL'
  }, ownerCookie, orgId), env));
  let token = new URL(result.body.inviteUrl).searchParams.get('invite');
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations/accept', 'POST', {
    token, name: 'Integration Admin', password: 'AdminPassword123'
  }), env));
  const adminCookie = cookieFrom(result.response);

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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
  const directoryConnectionId = result.body.connection.id;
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

  const people = [
    { externalId: 'ext-admin', email: 'admin18@example.com', displayName: 'Integration Admin', jobTitle: 'IT Admin', department: 'IT', active: true },
    { externalId: 'ext-worker', email: 'external.worker@example.com', displayName: 'External Worker', jobTitle: 'Operator', department: 'Production', active: true },
    { externalId: '', email: 'bad', displayName: '' }
  ];
  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/directory/preview', 'POST', { connectionId: directoryConnectionId, people }, adminCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.run.totalRecords, 3);
  assert.equal(result.body.run.matchedMembers, 1);
  assert.equal(result.body.run.unmatchedPeople, 1);
  assert.equal(result.body.run.invalidRecords, 1);

  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/directory/apply', 'POST', { connectionId: directoryConnectionId, people }, adminCookie, orgId), env));
  assert.equal(result.response.status, 200);
  const externalRows = await env.DB.prepare('SELECT COUNT(*) count FROM external_directory_people WHERE organization_id=?').bind(orgId).first();
  assert.equal(Number(externalRows.count), 2);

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
  assert.equal(result.body.directoryPeople.length, 0);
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
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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
  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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

  result = await responseJson(await worker.fetch(jsonRequest('/api/invitations', 'POST', {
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


test('phase 24 Microsoft Entra live directory sync uses Graph delta cursor and matches existing members', async () => {
  const env = await makeEnv();
  let result = await responseJson(await worker.fetch(jsonRequest('/api/auth/register', 'POST', {
    name: 'Directory Owner', organizationName: 'Phase Twenty Four Directory', email: 'owner24b@example.com', password: 'SecurePassword123'
  }), env));
  assert.equal(result.response.status, 201);
  const ownerCookie = cookieFrom(result.response), orgId = result.body.organizationId;
  env.ENTRA_CLIENT_SECRET = 'entra-client-secret-for-test';
  const calls = [];
  env.INTEGRATION_FETCH = async (input, init = {}) => {
    const url = String(input); calls.push({ url, method: init.method || 'GET', authorization: new Headers(init.headers || {}).get('authorization') });
    if (url.includes('login.microsoftonline.com')) return new Response(JSON.stringify({ access_token: 'graph-token-24', token_type: 'Bearer', expires_in: 3600 }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.startsWith('https://graph.microsoft.com/v1.0/users/delta')) return new Response(JSON.stringify({
      value: [{ id: 'entra-owner-1', displayName: 'Directory Owner', mail: 'owner24b@example.com', userPrincipalName: 'owner24b@example.com', jobTitle: 'Safety Director', department: 'EHS', accountEnabled: true }],
      '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/users/delta?$deltatoken=phase24-token'
    }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ error: 'unexpected test URL' }), { status: 500, headers: { 'content-type': 'application/json' } });
  };

  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/connections', 'POST', {
    type: 'MICROSOFT_ENTRA', name: 'Microsoft Entra production directory', status: 'ACTIVE', secretBindingName: 'ENTRA_CLIENT_SECRET',
    config: { tenantId: 'tenant-phase24', clientId: 'client-phase24', autoSyncHours: 24 }
  }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 201);
  const connectionId = result.body.connection.id;

  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations/directory/live-sync', 'POST', { connectionId }, ownerCookie, orgId), env));
  assert.equal(result.response.status, 200);
  assert.equal(result.body.sync.totalRecords, 1);
  assert.equal(result.body.sync.matchedMembers, 1);
  assert.equal(result.body.sync.invalidRecords, 0);
  assert.ok(calls.some((call) => call.url.includes('login.microsoftonline.com/tenant-phase24/oauth2/v2.0/token')));
  assert.ok(calls.some((call) => call.url.startsWith('https://graph.microsoft.com/v1.0/users/delta') && call.authorization === 'Bearer graph-token-24'));

  result = await responseJson(await worker.fetch(jsonRequest('/api/integrations', 'GET', null, ownerCookie, orgId), env));
  const person = result.body.directoryPeople.find((p) => p.externalId === 'entra-owner-1');
  assert.equal(person.email, 'owner24b@example.com');
  assert.ok(person.matchedUserId);
  const cursor = result.body.directoryCursors.find((c) => c.connectionId === connectionId);
  assert.equal(cursor.hasDeltaCursor, true);
  assert.ok(cursor.lastSyncedAt);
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
  for (const path of ['/api/incidents','/api/invitations','/api/jsas','/api/members','/api/permits','/api/assistant/conversations']) {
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
