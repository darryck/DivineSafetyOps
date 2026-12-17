import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { discoverMigrations, applyMigrations } from '../tests/helpers/migrations.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const publicDir = join(root, 'public');

class D1StatementMock {
  constructor(db, sql, params = []) { this.db = db; this.sql = sql; this.params = params; }
  bind(...params) { return new D1StatementMock(this.db, this.sql, params); }
  async first() { return this.db.prepare(this.sql).get(...this.params) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.params) }; }
  async run() { const r = this.db.prepare(this.sql).run(...this.params); return { success: true, meta: { changes: r.changes } }; }
}
class D1Mock {
  constructor(db) { this.db = db; }
  prepare(sql) { return new D1StatementMock(this.db, sql); }
  async batch(statements) { return Promise.all(statements.map((x) => x.run())); }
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
    const x = this.objects.get(key);
    return x ? { body: x.bytes, httpMetadata: x.options?.httpMetadata || {} } : null;
  }
}

// Same discovery/validation/apply logic as the test suites: any invalid, duplicate or failing
// migration throws here and the smoke test never runs against a partially initialised database.
const migrations = await discoverMigrations(new URL('../migrations/', import.meta.url));
const db = applyMigrations(new DatabaseSync(':memory:'), migrations);
const fkViolations = db.prepare('PRAGMA foreign_key_check').all();
if (fkViolations.length) {
  db.close();
  throw new Error(`Foreign key validation failed: ${JSON.stringify(fkViolations)}`);
}

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png'
};
const ASSETS = {
  fetch: async (request) => {
    const url = new URL(request.url);
    let path = decodeURIComponent(url.pathname);
    if (path === '/') path = '/index.html';
    const full = normalize(join(publicDir, path));
    if (!full.startsWith(publicDir)) return new Response('Not found', { status: 404 });
    try { return new Response(await readFile(full), { headers: { 'content-type': mime[extname(full)] || 'application/octet-stream' } }); }
    catch { return new Response('Not found', { status: 404 }); }
  }
};
const env = {
  DB: new D1Mock(db), EVIDENCE: new R2Mock(), ASSETS,
  SESSION_DAYS: '7', SESSION_IDLE_MINUTES: '720', APP_ENV: 'test',
  MFA_ENCRYPTION_KEY: 'test-only-mfa-encryption-key-32-chars',
  OIDC_STATE_KEY: 'test-only-oidc-state-encryption-key-32-plus',
  PASSWORD_PEPPER: 'test-only-password-pepper-secret-32-plus-chars',
  TEST_INTEGRATION_SECRET: 'super-secret-test-value',
  NOTIFICATION_EMAIL_PROVIDER: 'TEST', NOTIFICATION_FROM_EMAIL: 'safety@test.invalid', NOTIFICATION_FROM_NAME: 'Divine SafetyOps'
};

const server = http.createServer(async (req, res) => {
  try {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) for (const item of value) headers.append(key, item);
      else if (value != null) headers.set(key, value);
    }
    const init = { method: req.method, headers };
    if (!['GET', 'HEAD'].includes(req.method) && body.length) init.body = body;
    const request = new Request(`http://127.0.0.1:${server.address().port}${req.url}`, init);
    const response = await worker.fetch(request, env, { waitUntil(promise) { promise.catch(() => {}); } });
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    res.statusCode = 500;
    res.end(String(error?.stack || error));
  }
});

await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const base = `http://127.0.0.1:${server.address().port}`;
env.PUBLIC_APP_URL = base;
try {
  const assets = ['/', '/app.js', '/offline.js', '/styles.css', '/manifest.webmanifest', '/sw.js', '/icons/icon-192.png', '/icons/icon-512.png'];
  for (const path of assets) {
    const response = await fetch(`${base}${path}`);
    if (response.status !== 200) throw new Error(`Asset ${path} returned ${response.status}`);
  }

  const register = await fetch(`${base}/api/auth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'HTTP Smoke Owner', organizationName: 'HTTP Smoke Manufacturing', email: 'http-smoke@example.com', password: 'SecurePassword123' })
  });
  if (register.status !== 201) throw new Error(`Registration returned ${register.status}: ${await register.text()}`);
  const registerBody = await register.json();
  const cookie = String(register.headers.get('set-cookie') || '').split(';')[0];
  if (!cookie || !registerBody.organizationId) throw new Error('Registration did not provide a session cookie and organization id.');

  const pageApis = [
    '/api/auth/me','/api/dashboard','/api/reports','/api/facilities','/api/organization','/api/task-assignees',
    '/api/corrective-actions','/api/compliance','/api/training','/api/documents','/api/inspections','/api/incidents',
    '/api/assets','/api/chemicals','/api/jsas','/api/permits','/api/emergency','/api/contractors','/api/environmental',
    '/api/assistant/conversations','/api/analytics?days=365','/api/integrations','/api/security','/api/security/operations',
    '/api/notifications','/api/pilot','/api/pilot/operations','/api/pilot/acceptance','/api/pilot/deployment','/api/pilot/onboarding',
    '/api/security/me','/api/tasks','/api/members','/api/people','/api/employee-sync','/api/audit','/api/offline/status'
  ];
  for (const path of pageApis) {
    const response = await fetch(`${base}${path}`, { headers: { cookie, 'x-organization-id': registerBody.organizationId } });
    if (response.status !== 200) throw new Error(`Page API ${path} returned ${response.status}: ${await response.text()}`);
  }

  const tableCount = Number(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n || 0);
  console.log(`HTTP smoke passed: ${assets.length}/${assets.length} browser assets and ${pageApis.length}/${pageApis.length} authenticated page APIs returned 200.`);
  console.log(`Fresh database passed: ${migrations.length} migrations applied, ${tableCount} application tables, 0 foreign-key violations.`);
} finally {
  await new Promise((resolve) => server.close(resolve));
  db.close();
}
