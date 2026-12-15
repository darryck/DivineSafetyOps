import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const files = [
  'package.json',
  'src/worker.js',
  'public/index.html',
  'public/manifest.webmanifest',
  'public/app.js',
  'public/offline.js',
  'public/sw.js',
  'public/styles.css',
  'migrations/0027_final_acceptance.sql',
  'migrations/0028_pilot_deployment_pack.sql',
  'migrations/0029_customer_onboarding.sql',
  'migrations/0030_training_course_materials.sql',
  'README.md',
  'PHASE_STATUS.md',
  'ADMIN_GUIDE.md',
  'EMPLOYEE_GUIDE.md',
  'MANUFACTURER_ACCEPTANCE_RUNBOOK.md',
  'PILOT_DEPLOYMENT_RUNBOOK.md',
  'PILOT_EVIDENCE_PACK.md',
  'CUSTOMER_ONBOARDING_RUNBOOK.md',
  'DATA_IMPORT_VALIDATION.md',
  'GO_LIVE_HANDOFF.md',
  'RELEASE_1_0.md',
  'FULL_VERIFICATION_REPORT.md',
  'CUSTOMER_FACING_UX_AUDIT.md',
  'Deploy-Divine-SafetyOps-Demo.ps1',
  'scripts/customer-facing-check.mjs',
  'scripts/usability-check.mjs',
  'scripts/route-coverage-check.mjs',
  'scripts/http-smoke.mjs',
  'tests/core.test.js',
  'tests/integration.test.js',
  'tests/migrations.test.js',
  'tests/helpers/migrations.js'
];
const root = new URL('../', import.meta.url);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const entries = [];
for (const rel of files) {
  const bytes = await readFile(new URL(rel, root));
  entries.push({ path: rel, sha256: digest(bytes), bytes: bytes.length });
}
const payload = { product: 'Divine SafetyOps', version: '1.0.2', generatedOn: '2026-10-04', algorithm: 'sha256', entries };
const manifestUrl = new URL('../RELEASE_MANIFEST.json', import.meta.url);
if (process.argv.includes('--check')) {
  const existing = JSON.parse(await readFile(manifestUrl, 'utf8'));
  assert.equal(existing.product, payload.product);
  assert.equal(existing.version, payload.version);
  assert.equal(existing.algorithm, 'sha256');
  assert.deepEqual(existing.entries, entries);
  console.log(`Release manifest check passed (${entries.length} files).`);
} else {
  await writeFile(manifestUrl, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`Release manifest written (${entries.length} files).`);
}
