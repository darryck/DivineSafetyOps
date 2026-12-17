import test from 'node:test';
import assert from 'node:assert/strict';
import {
  can,
  normalizeEmail,
  slugify,
  hashPassword,
  verifyPassword,
  parseCookieHeader,
  offlineMutationAllowed
} from '../src/worker.js';
import { offlineMutationAllowed as clientOfflineMutationAllowed, offlineCacheAllowed, offlineConflictTarget } from '../public/offline.js';

test('normalizes email', () => {
  assert.equal(normalizeEmail('  Person@Example.COM '), 'person@example.com');
});

test('slugifies organization names', () => {
  assert.equal(slugify('  Acme Safety & Manufacturing  '), 'acme-safety-manufacturing');
});

test('role permissions are enforced', () => {
  assert.equal(can('OWNER', 'members.manage'), true);
  assert.equal(can('ADMIN', 'facilities.manage'), true);
  assert.equal(can('EXECUTIVE', 'facilities.manage'), false);
  assert.equal(can('EMPLOYEE', 'audit.view'), false);
  assert.equal(can('AUDITOR', 'audit.view'), true);
  assert.equal(can('EMPLOYEE', 'reports.create'), true);
  assert.equal(can('EMPLOYEE', 'reports.manage'), false);
  assert.equal(can('SAFETY_MANAGER', 'reports.manage'), true);
  assert.equal(can('SAFETY_MANAGER', 'corrective.verify'), true);
  assert.equal(can('SUPERVISOR', 'corrective.verify'), false);
  assert.equal(can('EMPLOYEE', 'corrective.work'), true);
  assert.equal(can('EMPLOYEE', 'inspections.perform'), true);
  assert.equal(can('EMPLOYEE', 'inspections.verify'), false);
  assert.equal(can('SAFETY_MANAGER', 'inspections.verify'), true);
  assert.equal(can('EMPLOYEE', 'jsa.acknowledge'), true);
  assert.equal(can('EMPLOYEE', 'jsa.manage'), false);
  assert.equal(can('SUPERVISOR', 'permits.request'), true);
  assert.equal(can('SUPERVISOR', 'permits.approve'), false);
  assert.equal(can('SAFETY_MANAGER', 'permits.approve'), true);
  assert.equal(can('SUPERVISOR', 'analytics.view'), true);
  assert.equal(can('SUPERVISOR', 'analytics.export'), false);
  assert.equal(can('EXECUTIVE', 'analytics.view'), true);
  assert.equal(can('EXECUTIVE', 'analytics.export'), true);
  assert.equal(can('EMPLOYEE', 'analytics.view'), false);
  assert.equal(can('ADMIN', 'security.manage'), true);
  assert.equal(can('EHS_ADMIN', 'security.review'), true);
  assert.equal(can('EMPLOYEE', 'security.view'), false);
  assert.equal(can('ADMIN', 'pilot.ops.manage'), true);
  assert.equal(can('SAFETY_MANAGER', 'pilot.feedback.manage'), true);
  assert.equal(can('EXECUTIVE', 'pilot.ops.view'), true);
  assert.equal(can('SUPERVISOR', 'pilot.ops.view'), false);
  assert.equal(can('ADMIN', 'notifications.manage'), true);
  assert.equal(can('EXECUTIVE', 'notifications.view'), true);
  assert.equal(can('EMPLOYEE', 'notifications.view'), false);
});

test('password hashing and verification work', async () => {
  const pepper = 'test-password-pepper-with-at-least-32-characters';
  const { hash, salt } = await hashPassword('ValidPassword!123', null, pepper);
  assert.match(salt, /^p2\$100000\$/);
  assert.equal(await verifyPassword('ValidPassword!123', hash, salt, pepper), true);
  assert.equal(await verifyPassword('wrong', hash, salt, pepper), false);
  await assert.rejects(() => verifyPassword('ValidPassword!123', hash, salt, 'short'), /PASSWORD_PEPPER/);
});

test('legacy 210k password hashes remain verifiable in runtimes that support the legacy iteration count', async () => {
  const legacySalt = 'AAECAwQFBgcICQoLDA0ODw';
  const legacy = await hashPassword('LegacyPassword!123', legacySalt);
  assert.equal(legacy.salt, legacySalt);
  assert.equal(await verifyPassword('LegacyPassword!123', legacy.hash, legacy.salt), true);
  assert.equal(await verifyPassword('wrong', legacy.hash, legacy.salt), false);
});

test('cookie parser reads individual cookie values', () => {
  const parsed = parseCookieHeader('a=1; sp_session=abc123; theme=dark');
  assert.equal(parsed.sp_session, 'abc123');
  assert.equal(parsed.theme, 'dark');
});


test('phase 23 offline allowlists are constrained to field-safe workflows', () => {
  assert.equal(offlineMutationAllowed('PATCH', '/api/corrective-actions/ca-1'), true);
  assert.equal(offlineMutationAllowed('POST', '/api/corrective-actions/ca-1/attachments'), true);
  assert.equal(offlineMutationAllowed('PATCH', '/api/inspections/runs/run-1'), true);
  assert.equal(offlineMutationAllowed('POST', '/api/jsas/templates/t-1/runs'), false);
  assert.equal(offlineMutationAllowed('POST', '/api/permits'), false);
  assert.equal(offlineMutationAllowed('PATCH', '/api/security/policy'), false);

  assert.equal(clientOfflineMutationAllowed('PUT', '/api/permits/p-1/checklist'), true);
  assert.equal(clientOfflineMutationAllowed('POST', '/api/permits/p-1/attachments'), true);
  assert.equal(clientOfflineMutationAllowed('POST', '/api/notifications/run'), false);
  assert.equal(offlineCacheAllowed('/api/inspections/runs/run-1'), true);
  assert.equal(offlineCacheAllowed('/api/security'), false);
  assert.deepEqual(offlineConflictTarget('/api/permits/p-1'), { entityKey: 'permit', id: 'p-1' });
});
