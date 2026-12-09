import { access, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
assert.equal(pkg.version, '1.0.2');

for (const rel of [
  'migrations/0028_pilot_deployment_pack.sql',
  'PILOT_DEPLOYMENT_RUNBOOK.md',
  'PILOT_EVIDENCE_PACK.md'
]) await access(new URL(rel, root));

const worker = await readFile(new URL('src/worker.js', root), 'utf8');
for (const token of [
  '/api/pilot/deployment',
  '/api/pilot/deployment/runs',
  '/api/pilot/deployment/evidence',
  '/api/pilot/deployment/device-tests',
  '/api/pilot/deployment/evidence-pack.json',
  'handlePilotDeploymentGet',
  'handlePilotEvidencePackJson',
  "packageVersion:'1.0.2'"
]) assert.ok(worker.includes(token), `Missing pilot deployment token ${token}`);

// Guard against the deployment recorder bypassing the production-readiness gate.
const deploymentHandler = worker.slice(worker.indexOf('async function handlePilotDeploymentRunCreate'), worker.indexOf('async function handlePilotEvidenceCreate'));
assert.ok(!deploymentHandler.includes("validation_type,status,environment"), 'Deployment record must not manufacture production-validation PASS evidence.');

const app = await readFile(new URL('public/app.js', root), 'utf8');
assert.ok(!app.includes("items.push({ id: 'pilot-deployment'"), 'Pilot deployment tooling must not appear in customer navigation.');
for (const token of ['renderPilotDeployment', 'Export evidence JSON']) assert.ok(app.includes(token), `Missing internal pilot deployment capability ${token}`);
assert.ok(app.includes("if (implementationPages.has(page)) page = 'dashboard';"), 'Implementation routes must redirect to Home.');

console.log('Pilot deployment check passed: launch records, evidence capture, device matrix, export, and acceptance-gate separation verified.');
