import { access, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
assert.equal(pkg.version, '1.0.2');

for (const rel of [
  'migrations/0029_customer_onboarding.sql',
  'CUSTOMER_ONBOARDING_RUNBOOK.md',
  'DATA_IMPORT_VALIDATION.md',
  'GO_LIVE_HANDOFF.md'
]) await access(new URL(rel, root));

const migration = await readFile(new URL('migrations/0029_customer_onboarding.sql', root), 'utf8');
for (const table of [
  'customer_onboarding_runs',
  'customer_onboarding_checklist_items',
  'customer_data_import_validations',
  'customer_training_handoffs',
  'customer_go_live_approvals'
]) assert.ok(migration.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `Missing onboarding table ${table}`);

const worker = await readFile(new URL('src/worker.js', root), 'utf8');
for (const token of [
  "const ONBOARDING_PACKAGE_VERSION = '1.0.2'",
  '/api/pilot/onboarding',
  '/api/pilot/onboarding/initialize',
  '/api/pilot/onboarding/imports/validate',
  '/api/pilot/onboarding/training',
  '/api/pilot/onboarding/approvals',
  '/api/pilot/onboarding/go-live',
  '/api/pilot/onboarding/handoff-pack.json',
  'AUTO_ONBOARDING_GATE',
  'ONBOARDING_REQUIRED_ITEM',
  'GO_LIVE_BLOCKED',
  'validateOnboardingCsv',
  "confirmation||'').trim()!=='GO LIVE'"
]) assert.ok(worker.includes(token), `Missing v29 worker token ${token}`);

const importStart = worker.indexOf('async function handleCustomerImportValidate');
const importEnd = worker.indexOf('async function handleCustomerTrainingCreate');
assert.ok(importStart >= 0 && importEnd > importStart);
const importHandler = worker.slice(importStart, importEnd);
for (const forbidden of ['INSERT INTO facilities','INSERT INTO users','INSERT INTO safety_assets','INSERT INTO chemicals','INSERT INTO training_courses']) {
  assert.ok(!importHandler.includes(forbidden), `Dry-run import handler must not write production dataset records: ${forbidden}`);
}

const goLiveStart = worker.indexOf('async function handleCustomerGoLive(request,env)');
const goLiveEnd = worker.indexOf('async function handleCustomerHandoffPackJson');
const goLiveHandler = worker.slice(goLiveStart, goLiveEnd);
assert.ok(goLiveHandler.includes('summary.blockers.length'));
assert.ok(goLiveHandler.includes('summary.blockedImports'));
assert.ok(goLiveHandler.includes('ONBOARDING_REQUIRED_APPROVALS'));

const app = await readFile(new URL('public/app.js', root), 'utf8');
assert.ok(!app.includes("items.push({ id: 'customer-onboarding'"), 'Customer implementation onboarding must not appear in customer navigation.');
for (const token of ['renderCustomerOnboarding', 'Validate import only', 'Run final gate and go live']) {
  assert.ok(app.includes(token), `Missing internal onboarding capability ${token}`);
}
assert.ok(app.includes("if (implementationPages.has(page)) page = 'dashboard';"), 'Implementation routes must redirect to Home.');


console.log('Customer onboarding check passed: gated launch, dry-run imports, handoff evidence, approvals, and tenant-safe production workflow are present.');
