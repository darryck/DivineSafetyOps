import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');

for (const [id,label] of [['dashboard','Home'],['safety-work','Safety Work'],['people-training','People & Training'],['programs','Programs']]) {
  assert.ok(app.includes(`id: '${id}', label: '${label}', tier: 'core'`), `Core workflow navigation missing: ${label}`);
}
assert.ok(app.includes("id: 'settings', label: 'Settings', tier: 'footer'"), 'Compact Settings entry is missing.');
assert.ok(!app.includes("tier: 'more'"), 'Old More navigation still exists.');
assert.ok(!app.includes("tier: 'admin'"), 'Old Admin navigation still exists.');
assert.ok(!app.includes('<summary>More <span'), 'Old More accordion still exists.');
assert.ok(!app.includes('<summary>Admin & setup'), 'Old Admin/setup accordion still exists.');

for (const [id,parent] of [
  ['tasks','safety-work'],['reports','safety-work'],['corrective','programs'],['incidents','programs'],
  ['inspections','programs'],['work-planning','programs'],['emergency','programs'],['compliance','programs'],['documents','programs'],['assets','programs'],['chemicals','programs'],['contractors','programs'],['environmental','programs'],['analytics','programs'],
  ['training','people-training'],['people','people-training'],['facilities','settings'],['account','settings']
]) {
  assert.ok(app.includes(`id: '${id}'`) && app.includes(`parent: '${parent}'`), `Workflow child page is not grouped under ${parent}: ${id}`);
}

for (const id of ['pilot','pilot-operations','acceptance','pilot-deployment','customer-onboarding']) {
  assert.ok(!app.includes(`items.push({ id: '${id}'`), `Implementation page is still customer navigable: ${id}`);
}
assert.ok(app.includes("const implementationPages = new Set(['pilot','pilot-operations','acceptance','pilot-deployment','customer-onboarding']);"), 'Implementation-page redirect guard is missing.');
assert.ok(app.includes("const internalAdminPages = new Set(['organization','notifications','integrations','security','audit']);"), 'Technical/admin surfaces are not removed from normal customer routing.');
assert.ok(app.includes("if (internalAdminPages.has(page)) page = 'settings';"), 'Technical/admin surfaces do not redirect into safe customer settings.');

assert.ok(app.includes('function renderSafetyWork()'), 'Unified Safety Work hub is missing.');
assert.ok(app.includes('Review → Act → Verify → Close'), 'Safety Work does not explain the single workflow.');
assert.ok(app.includes('One queue for concerns, inspections, incidents, corrective actions, compliance work, permits, JSA/JHA, drills, and other follow-up.'), 'Safety Work does not describe the unified queue.');
assert.ok(app.includes("kind:'Compliance'"), 'Compliance work is not included in Safety Work.');
assert.ok(app.includes("tasks.filter((t)=>!t.sourceType"), 'Safety Work still duplicates source-linked tasks.');
assert.ok(!app.includes("actions.push(['task'"), 'Generic task creation leaked into the global New menu.');
assert.ok(!app.includes("actions.push(['report'"), 'Report concern is duplicated inside the global New menu even though it has its own persistent primary action.');
assert.ok(app.includes('<h2>Other follow-up</h2>'), 'Generic Tasks surface was not demoted to Other follow-up.');

for (const phrase of ['Needs attention','Your next work','What deserves attention','Programs','Daily work happens in Safety Work']) {
  assert.ok(app.includes(phrase), `Simplified workflow language missing: ${phrase}`);
}
assert.ok(!app.includes('Do something now'), 'Old duplicate action launcher remains on Home.');
assert.ok(!app.includes('Start here'), 'Old module chooser remains on Home.');

assert.ok(app.includes('function assistantWidgetMarkup()'), 'Floating Safety Assistant widget is missing.');
assert.ok(app.includes('class="assistant-fab'), 'Safety Assistant floating button is missing.');
assert.ok(app.includes('class="assistant-widget"'), 'Safety Assistant floating panel is missing.');
assert.ok(!app.includes("items.push({ id: 'assistant'"), 'Safety Assistant is still in navigation.');

assert.ok(!app.includes('<label>Organization identifier'), 'Backend-owned organization identifier is still exposed in the customer UI.');
assert.ok(app.includes('Internal identifiers and routing keys are managed automatically by Divine SafetyOps.'), 'Organization settings does not explain that internal identifiers are backend-managed.');
assert.ok(app.includes('assistant-bot-icon'), 'Safety Assistant does not use the robot icon.');
assert.ok(app.includes('safety-hardhat'), 'Safety Assistant robot is missing its safety hard hat.');
assert.ok(app.includes('Training documentation required'), 'Training workflow does not surface missing source documentation.');
assert.ok(app.includes('training-verification-path'), 'Training assignment does not present the completion/verification workflow.');
assert.ok(app.includes('/api/training/courses/${encodeURIComponent(course.id)}/materials'), 'Training program UI cannot upload actual course documentation.');
assert.ok(app.includes('enhanceProgramConfigurationForms()'), 'Program setup forms are not being demoted behind workflow configuration controls.');
assert.ok(app.includes('enhanceRecordActionForms()'), 'Form-heavy equipment/chemical record actions are not collapsed into purposeful workflow actions.');
assert.ok(app.includes('record-next-action'), 'Equipment/chemical record details do not surface a clear next action.');

assert.ok(app.includes('function requestedPageFromUrl()'), 'URL-backed page state is missing.');
assert.ok(app.includes('history.pushState({ page }'), 'Forward navigation does not write browser history.');
assert.ok(app.includes("window.addEventListener('popstate'"), 'Browser back/forward handler is missing.');
assert.ok(app.includes("loadPage(requestedPageFromUrl(), { historyMode: 'none' })"), 'Back/forward does not restore the requested page.');

// Execute the exact URL/history helper functions from app.js against a small browser-history mock.
// This verifies behavior, not only the presence of pushState/popstate strings.
{
  const start = app.indexOf('function requestedPageFromUrl()');
  const end = app.indexOf('function renderAuth(', start);
  assert.ok(start >= 0 && end > start, 'Could not isolate browser-history helpers from app.js.');
  const historySource = app.slice(start, end);
  const stack = ['http://safety.local/'];
  let pointer = 0;
  const location = { href: stack[0], pathname: '/', search: '' };
  const applyUrl = (url) => {
    const resolved = new URL(url, location.href);
    location.href = resolved.href;
    location.pathname = resolved.pathname;
    location.search = resolved.search;
  };
  const history = {
    state: null,
    replaceState(state, _title, url) {
      this.state = state;
      stack[pointer] = new URL(url, location.href).href;
      applyUrl(stack[pointer]);
    },
    pushState(state, _title, url) {
      stack.splice(pointer + 1);
      stack.push(new URL(url, location.href).href);
      pointer = stack.length - 1;
      this.state = state;
      applyUrl(stack[pointer]);
    }
  };
  const context = vm.createContext({ URL, location, history });
  vm.runInContext(historySource, context);
  context.syncPageHistory('dashboard', 'replace');
  context.syncPageHistory('safety-work');
  context.syncPageHistory('programs');
  assert.deepEqual(stack.map((url) => new URL(url).search), ['', '?view=safety-work', '?view=programs'], 'Navigation did not create the expected browser history stack.');
  pointer -= 1; applyUrl(stack[pointer]); history.state = { page:'safety-work' };
  assert.equal(context.requestedPageFromUrl(), 'safety-work', 'Back navigation does not resolve Safety Work from the URL.');
  pointer -= 1; applyUrl(stack[pointer]); history.state = { page:'dashboard' };
  assert.equal(context.requestedPageFromUrl(), 'dashboard', 'Second Back navigation does not resolve Home from the URL.');
  pointer += 1; applyUrl(stack[pointer]); history.state = { page:'safety-work' };
  assert.equal(context.requestedPageFromUrl(), 'safety-work', 'Forward navigation does not resolve Safety Work from the URL.');
}


assert.ok(!app.includes('${workflowGuideMarkup()}${content}'), 'Global duplicate workflow banner is still injected into every page.');
assert.ok(app.includes('<h1 class="sr-only">${escapeHtml(pageTitle())}</h1>'), 'The top bar still visually duplicates every page title.');
assert.ok(app.includes('function parentPageMarkup()'), 'Secondary pages do not provide an obvious return to their workflow hub.');
assert.ok(app.includes('data-parent-page'), 'Secondary-page workflow return control is missing.');
assert.ok(!app.includes('id="document-empty-create"'), 'Documents empty state still duplicates the page-level Create document CTA.');
for (const token of ['nav-simple-footer','simple-page-head','focus-list','program-index','program-groups','work-queue-item','assistant-fab','assistant-widget','decision-panel','context-back','sr-only','assistant-bot-icon','safety-hardhat','training-workflow-strip','training-verification-path','workflow-config-drawer','record-action-drawer','record-next-action']) {
  assert.ok(css.includes(`.${token}`), `Workflow-first styling missing: ${token}`);
}

console.log('Usability check passed: four normal destinations, unified operational queue, compact Programs/Settings, floating assistant, and working browser history contract verified.');
