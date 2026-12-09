import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const offline = await readFile(new URL('../public/offline.js', import.meta.url), 'utf8');
const index = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const manifest = await readFile(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8');
const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');

for (const token of [
  'Safety Platform 1.0', 'Safety Platform 1.0.2', 'Manufacturer pilot & production readiness',
  'v0.1', 'v0.19', 'Cloudflare Cron', '● Online', 'Production acceptance gates',
  'Delivery channels are added in a later phase.', 'named Worker binding'
]) assert.ok(!app.includes(token), `Customer-facing app still contains internal/legacy copy: ${token}`);

for (const token of [
  'Bind R2 for production or EVIDENCE_KV for zero-billing testing.',
  'Delivery channels are added in a later phase.'
]) assert.ok(!worker.includes(token), `Customer-visible API error still contains internal implementation copy: ${token}`);

assert.ok(index.includes('<title>Divine SafetyOps</title>'), 'Branded browser title missing.');
assert.ok(manifest.includes('"name": "Divine SafetyOps"'), 'PWA product name missing.');
assert.ok(manifest.includes('"short_name": "SafetyOps"'), 'PWA short name missing.');
assert.ok(app.includes("const PRODUCT_NAME = 'Divine SafetyOps'"), 'Frontend product constant missing.');
assert.ok(app.includes("const PRODUCT_LOGO_SRC = '/icons/divine-safetyops-brand-v2.png'"), 'Current Divine SafetyOps logo asset is not wired into the UI.');
assert.ok(!app.includes("const PRODUCT_MARK = 'DS'"), 'Legacy DS product mark remains in the frontend.');
assert.ok(index.includes('/icons/divine-safetyops-favicon-v2.png?v=20261005'), 'Versioned Divine SafetyOps favicon missing.');
assert.ok(index.includes('/app.js?v=20261005-public-demo-v1'), 'Versioned app shell asset missing.');

assert.ok(app.includes("const PRODUCT_COMPANY = 'Divine Automation'"), 'Company attribution missing.');
assert.ok(app.includes("const PRODUCT_TAGLINE = 'Keep safety work visible, assigned, and closed.'"), 'Product tagline missing.');

for (const purpose of [
  'One queue for safety work from first report through verified closure.',
  'Use manual follow-up only when the work does not belong to a report, inspection, incident, permit, drill, training item, or compliance requirement.',
  'Capture a hazard, near miss, injury, or concern.',
  'A corrective action is the permanent fix for a known issue.',
  'Complete due inspections first.',
  'Record the event, investigate what happened',
  'Prepare higher-risk work before it starts.',
  'Maintain emergency plans and drill setup here; scheduled drills and findings appear in Safety Work.',
  'Facilities define where safety work happens.',
  'Invite people, give them the minimum role they need'
]) assert.ok(app.includes(purpose), `Customer workflow-purpose copy missing: ${purpose}`);

for (const publicPurpose of ['Create your workspace','Accept invitation','Track an anonymous report','Chemical information unavailable','Asset unavailable']) {
  assert.ok(app.includes(publicPurpose), `Public/auth surface missing: ${publicPurpose}`);
}

assert.ok(app.includes("const implementationPages = new Set(['pilot','pilot-operations','acceptance','pilot-deployment','customer-onboarding']);"), 'Implementation routes are not isolated from customer navigation.');
assert.ok(!app.includes("items.push({ id: 'pilot'"), 'Implementation readiness appears in customer navigation.');
assert.ok(!app.includes("items.push({ id: 'pilot-operations'"), 'Implementation operations appears in customer navigation.');
assert.ok(!app.includes("items.push({ id: 'acceptance'"), 'Acceptance tooling appears in customer navigation.');
assert.ok(!app.includes("items.push({ id: 'pilot-deployment'"), 'Deployment tooling appears in customer navigation.');
assert.ok(!app.includes("items.push({ id: 'customer-onboarding'"), 'Implementation onboarding tooling appears in customer navigation.');
assert.ok(!app.includes("items.push({ id: 'assistant'"), 'Safety Assistant appears as a full navigation page.');

assert.ok(!app.includes('<label>Organization identifier'), 'Internal organization identifier is exposed to customers.');
assert.ok(app.includes('assistant-bot-icon') && app.includes('safety-hardhat'), 'Floating Safety Assistant is not presented as the safety robot icon.');
assert.ok(app.includes('Training documentation required'), 'Verified-training workflow does not require source documentation.');
assert.ok(app.includes('Explore the public demo'), 'No-account public demo entry is missing from sign-in.');
assert.ok(app.includes("state.demoMode = true"), 'Public demo route does not enter demo mode.');
assert.ok(worker.includes("'/api/demo/start'"), 'Public demo session endpoint is missing.');
assert.ok(worker.includes("'DEMO_READ_ONLY'"), 'Public demo is not protected against writes.');


assert.ok(offline.includes('if (online && !pending && !attention)'), 'Normal online-state status chip is not suppressed.');
const dummyPatterns = [/lorem ipsum/i, /coming soon/i, /\bTBD\b/i, /dummy text/i, /placeholder content/i];
for (const pattern of dummyPatterns) assert.ok(!pattern.test(app), `Dummy/placeholder copy found: ${pattern}`);

console.log('Customer-facing check passed: branding, simplified workflow copy, floating-assistant presentation, hidden implementation navigation, public/auth surfaces, and suppressed normal-online status verified.');
