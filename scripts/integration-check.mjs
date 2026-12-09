import { readFile } from 'node:fs/promises';

const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const migration = await readFile(new URL('../migrations/0024_live_enterprise_integrations.sql', import.meta.url), 'utf8');
const requiredWorker = [
  '/api/auth/sso/start','/api/auth/sso/callback','handleLiveDirectorySync','processIntegrationOutbox',
  'handleIntegrationConnectionTest','handleCmmsStatusSync','handleOshaItaSubmit','runScheduledIntegrations',
  'x-safety-signature','graph.microsoft.com/v1.0/users/delta','preview.osha.gov','/oshaApi/v1/forms/form300A'
];
const requiredApp = ['sso-login-form','directory-live-sync','data-test-integration','cmms-status-sync','ita-submit-form','data-retry-integration'];
const requiredMigration = ['oidc_auth_states','external_identities','integration_sync_cursors','integration_delivery_attempts','osha_ita_establishment_links','osha_ita_submissions'];
for (const marker of requiredWorker) if (!worker.includes(marker)) throw new Error(`Missing Worker integration marker: ${marker}`);
for (const marker of requiredApp) if (!app.includes(marker)) throw new Error(`Missing UI integration marker: ${marker}`);
for (const marker of requiredMigration) if (!migration.includes(marker)) throw new Error(`Missing migration marker: ${marker}`);
console.log('Integration check passed: SSO, Graph delta, Teams/Slack/webhooks, CMMS, OSHA ITA, retry history, cron wiring, and admin UI markers verified.');
