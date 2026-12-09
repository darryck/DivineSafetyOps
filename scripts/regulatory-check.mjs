import { readFile } from 'node:fs/promises';
import { REGULATORY_LIBRARY_RELEASE, regulatoryLibraryEntries, STATE_PLAN_PRIVATE_PUBLIC, STATE_PLAN_PUBLIC_ONLY } from '../src/regulatory-library.js';

const entries = regulatoryLibraryEntries();
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };
const keys = new Set();
for (const item of entries) {
  assert(item.canonicalKey && !keys.has(item.canonicalKey), `duplicate/missing canonical key: ${item.canonicalKey}`);
  keys.add(item.canonicalKey);
  assert(/^https:\/\//.test(item.sourceUrl || ''), `${item.canonicalKey}: source must be HTTPS`);
  assert(/(^|\.)osha\.gov$|(^|\.)epa\.gov$|(^|\.)phmsa\.dot\.gov$/.test(new URL(item.sourceUrl).hostname), `${item.canonicalKey}: source must be OSHA/EPA/PHMSA official domain`);
  assert(item.sourceCheckedAt === REGULATORY_LIBRARY_RELEASE.verifiedOn, `${item.canonicalKey}: source-check date mismatch`);
  assert(item.libraryRelease === REGULATORY_LIBRARY_RELEASE.label, `${item.canonicalKey}: release mismatch`);
  assert(item.applicabilityQuestion?.length > 10, `${item.canonicalKey}: applicability question missing`);
}
assert(entries.length === 18, `expected 18 managed entries, got ${entries.length}`);
assert(entries.some((x)=>x.agency==='OSHA'), 'OSHA entries missing');
assert(entries.some((x)=>x.agency==='EPA'), 'EPA entries missing');
assert(entries.some((x)=>x.agency==='DOT/PHMSA'), 'DOT/PHMSA entries missing');
assert(entries.some((x)=>x.topic==='CONSTRUCTION'), 'construction reference missing');
assert(STATE_PLAN_PRIVATE_PUBLIC.size === 22, `expected 22 private/public State Plans, got ${STATE_PLAN_PRIVATE_PUBLIC.size}`);
assert(STATE_PLAN_PUBLIC_ONLY.size === 7, `expected 7 public-only State Plans, got ${STATE_PLAN_PUBLIC_ONLY.size}`);

const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
const ui = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const migration = await readFile(new URL('../migrations/0025_regulatory_library.sql', import.meta.url), 'utf8');
for (const required of ['regulatory_change_alerts','regulatory_requirement_versions','regulatory_jurisdiction_overlays','regulatory_review_events']) assert(migration.includes(required), `migration missing ${required}`);
for (const required of ['/api/compliance/library/sync','handleRegulatoryRequirementReview','handleRegulatoryChangeAlertReview']) assert(worker.includes(required), `worker missing ${required}`);
for (const required of ['Managed regulatory library','regulatory-library-sync','State overlay review']) assert(ui.includes(required), `UI missing ${required}`);

if (failures.length) {
  console.error('Regulatory library check failed:\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log(`Regulatory library check passed: ${entries.length} managed references, release ${REGULATORY_LIBRARY_RELEASE.label}, ${STATE_PLAN_PRIVATE_PUBLIC.size}+${STATE_PLAN_PUBLIC_ONLY.size} State Plan jurisdiction classifications.`);
