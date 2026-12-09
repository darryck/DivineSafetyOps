import { readFile, access } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
assert.equal(pkg.name, 'safety-platform');
assert.equal(pkg.version, '1.0.2');

const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
for (const token of [
  "const RELEASE_VERSION = '1.0.0'",
  "version: '1.0.2'",
  '/api/pilot/acceptance',
  'handleAcceptanceInitialize',
  'handleAcceptanceScenarioPatch',
  'handleAcceptanceSignoffCreate',
  'handleReleaseFreezeCreate',
  'ACCEPTANCE_EVIDENCE_REQUIRED',
  'ACCEPTANCE_REQUIRED',
  '/api/pilot/onboarding',
  'GO_LIVE_BLOCKED'
]) assert.ok(worker.includes(token), `Missing release token ${token}`);

const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
assert.ok(!app.includes("items.push({ id: 'acceptance'"), 'Acceptance tooling must not appear in customer navigation.');
assert.ok(app.includes("if (implementationPages.has(page)) page = 'dashboard';"), 'Implementation routes must redirect to Home.');
assert.ok(app.includes('renderManufacturerAcceptance'), 'Internal acceptance capability was removed instead of hidden.');
const offline = await readFile(new URL('../public/offline.js', import.meta.url), 'utf8');
assert.ok(offline.includes("OFFLINE_VERSION = '1.0.2'"));
const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
assert.ok(sw.includes("divine-safetyops-shell-public-demo-v1"));

for (const rel of [
  '../migrations/0027_final_acceptance.sql',
  '../ADMIN_GUIDE.md',
  '../EMPLOYEE_GUIDE.md',
  '../MANUFACTURER_ACCEPTANCE_RUNBOOK.md',
  '../RELEASE_1_0.md',
  '../PHASE_STATUS.md',
  '../migrations/0029_customer_onboarding.sql',
  '../migrations/0030_training_course_materials.sql',
  '../CUSTOMER_ONBOARDING_RUNBOOK.md',
  '../DATA_IMPORT_VALIDATION.md',
  '../GO_LIVE_HANDOFF.md',
  '../RELEASE_MANIFEST.json'
]) await access(new URL(rel, import.meta.url));

const check = spawnSync(process.execPath, [fileURLToPath(new URL('./release-manifest.mjs', import.meta.url)), '--check'], { encoding: 'utf8' });
assert.equal(check.status, 0, check.stderr || check.stdout);
console.log(check.stdout.trim());
console.log('Divine SafetyOps package release-integrity check passed.');
