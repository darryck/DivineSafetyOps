import { readFile, access } from 'node:fs/promises';
import assert from 'node:assert/strict';

const root = new URL('..', import.meta.url);
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
assert.equal(pkg.version, '1.0.2');
const wrangler = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
assert.equal(wrangler.observability?.enabled, true);
assert.equal(wrangler.observability?.logs?.enabled, true);
assert.equal(wrangler.observability?.traces?.enabled, true);
assert.ok(Array.isArray(wrangler.triggers?.crons) && wrangler.triggers.crons.length > 0);
const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
for (const token of ['/api/ready','handleOperationsValidate','productionReadiness','emitOperationalAlert','request.complete','x-request-id']) assert.ok(worker.includes(token), `Missing ${token}`);
for (const rel of ['../migrations/0026_production_operations.sql','../wrangler.production.example.jsonc','../PRODUCTION_RUNBOOK.md','../INCIDENT_RESPONSE.md','../RECOVERY_RUNBOOK.md','../SECURITY_VALIDATION.md']) await access(new URL(rel, import.meta.url));
console.log('Phase 26 operations check passed.');
