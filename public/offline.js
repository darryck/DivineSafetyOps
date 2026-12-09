const DB_NAME = 'safety-platform-offline-v23';
const DB_VERSION = 1;
const CACHE_STORE = 'apiCache';
const QUEUE_STORE = 'mutationQueue';
const META_STORE = 'meta';
const SYNC_TAG = 'safety-platform-sync';
const CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export const OFFLINE_VERSION = '1.0.2';

const mutationRules = [
  ['PATCH', /^\/api\/corrective-actions\/[^/]+$/],
  ['POST', /^\/api\/corrective-actions\/[^/]+\/attachments$/],
  ['PATCH', /^\/api\/inspections\/runs\/[^/]+$/],
  ['POST', /^\/api\/inspection-responses\/[^/]+\/attachments$/],
  ['PATCH', /^\/api\/jsas\/runs\/[^/]+$/],
  ['PUT', /^\/api\/jsas\/runs\/[^/]+\/workers$/],
  ['POST', /^\/api\/jsas\/runs\/[^/]+\/acknowledge$/],
  ['PATCH', /^\/api\/permits\/[^/]+$/],
  ['PUT', /^\/api\/permits\/[^/]+\/workers$/],
  ['POST', /^\/api\/permits\/[^/]+\/acknowledge$/],
  ['PUT', /^\/api\/permits\/[^/]+\/checklist$/],
  ['POST', /^\/api\/permits\/[^/]+\/measurements$/],
  ['POST', /^\/api\/permits\/[^/]+\/attachments$/]
];

const cacheRules = [
  /^\/api\/auth\/me$/,
  /^\/api\/dashboard(?:\?|$)/,
  /^\/api\/facilities(?:\?|$)/,
  /^\/api\/task-assignees(?:\?|$)/,
  /^\/api\/tasks(?:\/[^/?]+)?(?:\?|$)/,
  /^\/api\/corrective-actions(?:\/[^/?]+)?(?:\?|$)/,
  /^\/api\/inspections(?:\/runs\/[^/?]+)?(?:\?|$)/,
  /^\/api\/jsas(?:\/runs\/[^/?]+)?(?:\?|$)/,
  /^\/api\/permits(?:\/[^/?]+)?(?:\?|$)/
];

export function offlineMutationAllowed(method, path) {
  const verb = String(method || 'GET').toUpperCase();
  const pathname = String(path || '').split('#')[0].split('?')[0];
  return mutationRules.some(([ruleVerb, pattern]) => verb === ruleVerb && pattern.test(pathname));
}

export function offlineCacheAllowed(path) {
  const normalized = String(path || '').split('#')[0];
  return cacheRules.some((pattern) => pattern.test(normalized));
}

export function offlineConflictTarget(path) {
  const pathname = String(path || '').split('?')[0];
  const options = [
    [/^\/api\/corrective-actions\/([^/]+)$/, 'correctiveAction'],
    [/^\/api\/inspections\/runs\/([^/]+)$/, 'run'],
    [/^\/api\/jsas\/runs\/([^/]+)$/, 'run'],
    [/^\/api\/permits\/([^/]+)$/, 'permit']
  ];
  for (const [pattern, entityKey] of options) {
    const match = pathname.match(pattern);
    if (match) return { entityKey, id: decodeURIComponent(match[1]) };
  }
  return null;
}

function hasBrowserStorage() {
  return typeof indexedDB !== 'undefined';
}

function openDb() {
  if (!hasBrowserStorage()) return Promise.reject(new Error('IndexedDB is unavailable.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        const store = db.createObjectStore(CACHE_STORE, { keyPath: 'key' });
        store.createIndex('orgId', 'orgId', { unique: false });
        store.createIndex('savedAt', 'savedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        const store = db.createObjectStore(QUEUE_STORE, { keyPath: 'id' });
        store.createIndex('orgId', 'orgId', { unique: false });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Unable to open offline storage.'));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Offline storage request failed.'));
  });
}

async function withStore(name, mode, fn) {
  const db = await openDb();
  try {
    const tx = db.transaction(name, mode);
    const store = tx.objectStore(name);
    const result = await fn(store);
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error('Offline storage transaction aborted.'));
      tx.onerror = () => reject(tx.error || new Error('Offline storage transaction failed.'));
    });
    return result;
  } finally {
    db.close();
  }
}

function cacheKey(orgId, path) {
  return `${orgId || 'GLOBAL'}::${path}`;
}

async function cacheGet(orgId, path) {
  if (!hasBrowserStorage()) return null;
  const key = cacheKey(orgId, path);
  const row = await withStore(CACHE_STORE, 'readonly', (store) => requestResult(store.get(key))).catch(() => null);
  if (!row) return null;
  if (Date.now() - Number(row.savedAt || 0) > CACHE_TTL_MS) return null;
  return row;
}

async function cachePut(orgId, path, payload) {
  if (!hasBrowserStorage()) return;
  const row = { key: cacheKey(orgId, path), orgId: orgId || 'GLOBAL', path, payload, savedAt: Date.now() };
  await withStore(CACHE_STORE, 'readwrite', (store) => requestResult(store.put(row))).catch(() => {});
}

async function cacheDeleteOrg(orgId) {
  if (!hasBrowserStorage()) return;
  const db = await openDb();
  try {
    const tx = db.transaction(CACHE_STORE, 'readwrite');
    const index = tx.objectStore(CACHE_STORE).index('orgId');
    const request = index.openCursor(IDBKeyRange.only(orgId || 'GLOBAL'));
    await new Promise((resolve, reject) => {
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return resolve();
        cursor.delete();
        cursor.continue();
      };
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

async function getAllQueue() {
  if (!hasBrowserStorage()) return [];
  const rows = await withStore(QUEUE_STORE, 'readonly', (store) => requestResult(store.getAll())).catch(() => []);
  return (rows || []).sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
}

async function queuePut(item) {
  await withStore(QUEUE_STORE, 'readwrite', (store) => requestResult(store.put(item)));
}

async function queueDelete(id) {
  await withStore(QUEUE_STORE, 'readwrite', (store) => requestResult(store.delete(id)));
}

async function metaPut(key, value) {
  if (!hasBrowserStorage()) return;
  await withStore(META_STORE, 'readwrite', (store) => requestResult(store.put({ key, value }))).catch(() => {});
}

async function metaGet(key) {
  if (!hasBrowserStorage()) return null;
  const row = await withStore(META_STORE, 'readonly', (store) => requestResult(store.get(key))).catch(() => null);
  return row?.value ?? null;
}

async function clearDatabase() {
  if (!hasBrowserStorage()) return;
  const db = await openDb();
  try {
    const tx = db.transaction([CACHE_STORE, QUEUE_STORE, META_STORE], 'readwrite');
    tx.objectStore(CACHE_STORE).clear();
    tx.objectStore(QUEUE_STORE).clear();
    tx.objectStore(META_STORE).clear();
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

function syntheticJson(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders }
  });
}

async function serializeBody(body) {
  if (body == null) return { type: 'none', value: null };
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const entries = [];
    for (const [key, value] of body.entries()) {
      if (typeof Blob !== 'undefined' && value instanceof Blob) {
        entries.push({ key, kind: 'blob', value, fileName: typeof value.name === 'string' ? value.name : 'upload', contentType: value.type || 'application/octet-stream' });
      } else entries.push({ key, kind: 'text', value: String(value) });
    }
    return { type: 'formData', entries };
  }
  if (typeof body === 'string') return { type: 'text', value: body };
  return { type: 'text', value: String(body) };
}

function deserializeBody(serialized) {
  if (!serialized || serialized.type === 'none') return undefined;
  if (serialized.type === 'formData') {
    const form = new FormData();
    for (const entry of serialized.entries || []) {
      if (entry.kind === 'blob') form.append(entry.key, entry.value, entry.fileName || 'upload');
      else form.append(entry.key, entry.value ?? '');
    }
    return form;
  }
  return serialized.value;
}

function parseJsonBody(serialized) {
  if (!serialized || serialized.type !== 'text' || !serialized.value) return null;
  try { return JSON.parse(serialized.value); } catch { return null; }
}

function topLevelCacheForPath(path) {
  const pathname = String(path || '').split('?')[0];
  if (/^\/api\/corrective-actions\/[^/]+$/.test(pathname)) return { path: '/api/corrective-actions', field: 'correctiveActions' };
  if (/^\/api\/inspections\/runs\/[^/]+$/.test(pathname)) return { path: '/api/inspections', field: 'runs' };
  if (/^\/api\/jsas\/runs\/[^/]+$/.test(pathname)) return { path: '/api/jsas', field: 'runs' };
  if (/^\/api\/permits\/[^/]+$/.test(pathname)) return { path: '/api/permits', field: 'permits' };
  return null;
}

async function baseRevisionFor(orgId, path) {
  const target = offlineConflictTarget(path);
  if (!target) return null;
  const detail = await cacheGet(orgId, path);
  const entity = detail?.payload?.[target.entityKey];
  if (Number.isInteger(Number(entity?.syncRevision))) return Number(entity.syncRevision);
  const top = topLevelCacheForPath(path);
  if (top) {
    const cached = await cacheGet(orgId, top.path);
    const row = cached?.payload?.[top.field]?.find?.((item) => item.id === target.id);
    if (Number.isInteger(Number(row?.syncRevision))) return Number(row.syncRevision);
  }
  return null;
}

function safePatchEntity(entity, body) {
  if (!entity || !body || typeof body !== 'object') return entity;
  const ignored = new Set(['responses']);
  for (const [key, value] of Object.entries(body)) {
    if (!ignored.has(key) && Object.prototype.hasOwnProperty.call(entity, key)) entity[key] = value;
  }
  return entity;
}

async function optimisticPatch(orgId, item) {
  if (item.method !== 'PATCH') return;
  const target = offlineConflictTarget(item.path);
  const body = parseJsonBody(item.body);
  if (!target || !body) return;

  const detailRow = await cacheGet(orgId, item.path);
  if (detailRow?.payload?.[target.entityKey]) {
    safePatchEntity(detailRow.payload[target.entityKey], body);
    if (target.entityKey === 'run' && Array.isArray(body.responses) && Array.isArray(detailRow.payload.responses)) {
      const byId = new Map(body.responses.map((r) => [r.itemId, r]));
      for (const response of detailRow.payload.responses) {
        const patch = byId.get(response.itemId);
        if (patch) {
          response.result = patch.result ?? response.result;
          response.notes = patch.notes ?? response.notes;
          response.priority = patch.priority ?? response.priority;
        }
      }
    }
    detailRow.payload[target.entityKey]._offlinePending = true;
    await cachePut(orgId, item.path, detailRow.payload);
  }

  const top = topLevelCacheForPath(item.path);
  if (top) {
    const topRow = await cacheGet(orgId, top.path);
    const entity = topRow?.payload?.[top.field]?.find?.((candidate) => candidate.id === target.id);
    if (entity) {
      safePatchEntity(entity, body);
      entity._offlinePending = true;
      await cachePut(orgId, top.path, topRow.payload);
    }
  }
}

function isNetworkError(err) {
  return err instanceof TypeError || /network|fetch|offline|failed/i.test(String(err?.message || ''));
}

function humanOperation(item) {
  const path = item.path.split('?')[0];
  if (path.includes('/corrective-actions/')) return path.endsWith('/attachments') ? 'Corrective-action evidence' : 'Corrective-action update';
  if (path.includes('/inspections/runs/')) return 'Inspection update';
  if (path.includes('/inspection-responses/')) return 'Inspection evidence';
  if (path.includes('/jsas/runs/')) return path.endsWith('/acknowledge') ? 'JSA acknowledgment' : path.endsWith('/workers') ? 'JSA worker assignment' : 'JSA work update';
  if (path.includes('/permits/')) {
    if (path.endsWith('/attachments')) return 'Permit evidence';
    if (path.endsWith('/measurements')) return 'Permit measurement';
    if (path.endsWith('/checklist')) return 'Permit checklist';
    if (path.endsWith('/acknowledge')) return 'Permit acknowledgment';
    if (path.endsWith('/workers')) return 'Permit worker assignment';
    return 'Work-permit update';
  }
  return 'Offline field change';
}

class OfflineClient {
  constructor() {
    this.orgId = null;
    this.installPrompt = null;
    this.lastQueuedAt = 0;
    this.syncing = false;
    this.initialized = false;
  }

  setOrganization(orgId) {
    this.orgId = orgId || null;
    this.renderWidget();
  }

  wasJustQueued(windowMs = 2500) {
    return Date.now() - this.lastQueuedAt <= windowMs;
  }

  async fetch(path, options = {}, orgId = this.orgId) {
    const method = String(options.method || 'GET').toUpperCase();
    const headers = new Headers(options.headers || {});
    const effectiveOrg = orgId || headers.get('x-organization-id') || null;
    const fetchOptions = { ...options, headers, credentials: options.credentials || 'same-origin' };

    if (method === 'GET' && offlineCacheAllowed(path)) {
      try {
        const response = await fetch(path, fetchOptions);
        if (response.ok && (response.headers.get('content-type') || '').includes('application/json')) {
          try { await cachePut(effectiveOrg, path, await response.clone().json()); } catch {}
        }
        return response;
      } catch (err) {
        const cached = await cacheGet(effectiveOrg, path);
        if (cached) return syntheticJson(cached.payload, 200, { 'x-offline-cache': '1', 'x-offline-cached-at': String(cached.savedAt) });
        throw err;
      }
    }

    if (!offlineMutationAllowed(method, path)) return fetch(path, fetchOptions);

    const mutationId = crypto.randomUUID();
    const baseRevision = await baseRevisionFor(effectiveOrg, path);
    headers.set('x-offline-mutation-id', mutationId);
    if (baseRevision) headers.set('x-offline-base-revision', String(baseRevision));
    const preparedOptions = { ...fetchOptions, headers };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return this.queueMutation({ id: mutationId, orgId: effectiveOrg, path, method, options: preparedOptions, baseRevision });
    }

    try {
      return await fetch(path, preparedOptions);
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      return this.queueMutation({ id: mutationId, orgId: effectiveOrg, path, method, options: preparedOptions, baseRevision });
    }
  }

  async queueMutation({ id, orgId, path, method, options, baseRevision }) {
    const serialized = await serializeBody(options.body);
    const rows = await getAllQueue();
    let item;
    if (method === 'PATCH') {
      const existing = rows.find((row) => row.orgId === (orgId || 'GLOBAL') && row.path === path && row.method === method && row.status === 'PENDING');
      if (existing) {
        item = { ...existing, body: serialized, updatedAt: Date.now(), attempts: 0, error: null, conflict: null };
      }
    }
    if (!item) {
      item = {
        id,
        orgId: orgId || 'GLOBAL',
        path,
        method,
        body: serialized,
        contentType: options.headers.get('content-type') || '',
        baseRevision: baseRevision || null,
        status: 'PENDING',
        attempts: 0,
        error: null,
        conflict: null,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
    }
    await queuePut(item);
    await optimisticPatch(orgId, item);
    this.lastQueuedAt = Date.now();
    await this.requestBackgroundSync();
    this.renderWidget();
    return syntheticJson({ offlineQueued: true, mutationId: item.id, queuedAt: new Date(item.createdAt).toISOString() }, 202, { 'x-offline-queued': '1' });
  }

  async requestBackgroundSync() {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker?.ready) return;
    try {
      const registration = await navigator.serviceWorker.ready;
      if (registration.sync?.register) await registration.sync.register(SYNC_TAG);
    } catch {}
  }

  async syncNow() {
    if (this.syncing || typeof navigator === 'undefined' || navigator.onLine === false) return { synced: 0 };
    this.syncing = true;
    this.renderWidget();
    let synced = 0;
    try {
      const rows = await getAllQueue();
      for (const item of rows) {
        if (item.status !== 'PENDING') continue;
        const headers = new Headers();
        headers.set('x-offline-mutation-id', item.id);
        if (item.orgId && item.orgId !== 'GLOBAL') headers.set('x-organization-id', item.orgId);
        if (item.baseRevision) headers.set('x-offline-base-revision', String(item.baseRevision));
        if (item.contentType && item.body?.type !== 'formData') headers.set('content-type', item.contentType);
        let response;
        try {
          response = await fetch(item.path, { method: item.method, headers, body: deserializeBody(item.body), credentials: 'same-origin' });
        } catch (err) {
          item.attempts = Number(item.attempts || 0) + 1;
          item.error = String(err?.message || 'Network unavailable');
          item.updatedAt = Date.now();
          await queuePut(item);
          break;
        }
        let payload = {};
        try { payload = await response.clone().json(); } catch {}
        if (response.ok) {
          await queueDelete(item.id);
          synced += 1;
          continue;
        }
        item.attempts = Number(item.attempts || 0) + 1;
        item.updatedAt = Date.now();
        item.error = payload.error || `Sync failed (${response.status})`;
        if (response.status === 409) {
          item.status = 'CONFLICT';
          item.conflict = { code: payload.code || 'CONFLICT', ...payload };
          await queuePut(item);
          continue;
        }
        if (response.status === 401) {
          item.error = 'Sign in again before this change can synchronize.';
          await queuePut(item);
          break;
        }
        if (response.status >= 400 && response.status < 500) {
          item.status = 'FAILED';
          await queuePut(item);
          continue;
        }
        await queuePut(item);
        break;
      }
      if (synced) {
        await this.warmWorkspace(this.orgId, { detailLimit: 80 });
        window.dispatchEvent(new CustomEvent('safety-offline-synced', { detail: { synced } }));
      }
      return { synced };
    } finally {
      this.syncing = false;
      this.renderWidget();
    }
  }

  async resolveConflict(id, resolution) {
    const rows = await getAllQueue();
    const item = rows.find((row) => row.id === id);
    if (!item) return;
    if (resolution === 'SERVER') {
      await queueDelete(id);
      await this.warmWorkspace(item.orgId === 'GLOBAL' ? this.orgId : item.orgId, { detailLimit: 80 });
    } else if (resolution === 'LOCAL') {
      const serverRevision = Number(item.conflict?.serverRevision || 0);
      if (!serverRevision) return;
      item.baseRevision = serverRevision;
      item.status = 'PENDING';
      item.error = null;
      item.conflict = null;
      item.updatedAt = Date.now();
      await queuePut(item);
      await this.syncNow();
    } else if (resolution === 'RETRY') {
      item.status = 'PENDING';
      item.error = null;
      item.conflict = null;
      item.updatedAt = Date.now();
      await queuePut(item);
      await this.syncNow();
    }
    this.renderWidget();
  }

  async discard(id) {
    await queueDelete(id);
    this.renderWidget();
  }

  async warmWorkspace(orgId = this.orgId, { detailLimit = 120 } = {}) {
    if (!orgId || typeof navigator === 'undefined' || navigator.onLine === false) return { refreshed: 0 };
    const headers = new Headers({ 'x-organization-id': orgId });
    const topPaths = ['/api/dashboard','/api/facilities','/api/task-assignees','/api/corrective-actions','/api/inspections','/api/jsas','/api/permits'];
    const payloads = new Map();
    let refreshed = 0;
    for (const path of topPaths) {
      try {
        const response = await fetch(path, { headers, credentials: 'same-origin' });
        if (!response.ok) continue;
        const payload = await response.json();
        payloads.set(path, payload);
        await cachePut(orgId, path, payload);
        refreshed += 1;
      } catch {}
    }
    const detailPaths = [];
    for (const item of payloads.get('/api/corrective-actions')?.correctiveActions || []) {
      if (!['CLOSED','CANCELLED'].includes(item.status)) detailPaths.push(`/api/corrective-actions/${encodeURIComponent(item.id)}`);
    }
    for (const item of payloads.get('/api/inspections')?.runs || []) {
      if (!['VERIFIED','CANCELLED'].includes(item.status)) detailPaths.push(`/api/inspections/runs/${encodeURIComponent(item.id)}`);
    }
    for (const item of payloads.get('/api/jsas')?.runs || []) {
      if (!['COMPLETED','CANCELLED'].includes(item.status)) detailPaths.push(`/api/jsas/runs/${encodeURIComponent(item.id)}`);
    }
    for (const item of payloads.get('/api/permits')?.permits || []) {
      if (!['CLOSED','CANCELLED'].includes(item.status)) detailPaths.push(`/api/permits/${encodeURIComponent(item.id)}`);
    }
    for (const path of detailPaths.slice(0, detailLimit)) {
      try {
        const response = await fetch(path, { headers, credentials: 'same-origin' });
        if (!response.ok) continue;
        await cachePut(orgId, path, await response.json());
        refreshed += 1;
      } catch {}
    }
    await metaPut(`lastWarm:${orgId}`, Date.now());
    this.renderWidget();
    return { refreshed };
  }

  async clearAll() {
    await clearDatabase().catch(() => {});
    this.orgId = null;
    this.renderWidget();
  }

  async init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        navigator.serviceWorker.addEventListener('message', (event) => {
          if (event.data?.type === 'SAFETY_SYNC_NOW') this.syncNow();
        });
      } catch (err) { console.warn('Service worker registration failed', err); }
    }
    window.addEventListener('online', () => { this.renderWidget(); this.syncNow(); });
    window.addEventListener('offline', () => this.renderWidget());
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.installPrompt = event;
      this.renderWidget();
    });
    window.addEventListener('appinstalled', () => { this.installPrompt = null; this.renderWidget(); });
    await this.syncNow();
    this.renderWidget();
  }

  async install() {
    if (!this.installPrompt) return;
    const prompt = this.installPrompt;
    this.installPrompt = null;
    await prompt.prompt();
    try { await prompt.userChoice; } catch {}
    this.renderWidget();
  }

  async renderWidget() {
    if (typeof document === 'undefined') return;
    const rows = await getAllQueue().catch(() => []);
    const pending = rows.filter((row) => row.status === 'PENDING').length;
    const attention = rows.filter((row) => ['CONFLICT','FAILED'].includes(row.status)).length;
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    let button = document.querySelector('#sp-offline-chip');

    // Stay out of the way during normal connected use. Surface this control only
    // when the user is offline or has queued/failed synchronization work.
    if (online && !pending && !attention) {
      button?.remove();
      return;
    }

    if (!button) {
      button = document.createElement('button');
      button.id = 'sp-offline-chip';
      button.type = 'button';
      button.addEventListener('click', () => this.openPanel());
      document.body.appendChild(button);
    }
    button.className = `${online ? 'online' : 'offline'}${attention ? ' attention' : ''}`;
    button.textContent = `${online ? 'Sync' : 'Offline'}${pending ? ` · ${pending} queued` : ''}${attention ? ` · ${attention} review` : ''}`;
    button.setAttribute('aria-label', 'Offline data and synchronization status');
  }

  async openPanel() {
    const old = document.querySelector('#sp-offline-panel');
    if (old) old.remove();
    const rows = await getAllQueue().catch(() => []);
    const lastWarm = this.orgId ? await metaGet(`lastWarm:${this.orgId}`) : null;
    const panel = document.createElement('div');
    panel.id = 'sp-offline-panel';
    panel.innerHTML = `
      <div class="sp-offline-backdrop" data-offline-close></div>
      <section class="sp-offline-drawer" role="dialog" aria-modal="true" aria-labelledby="offline-title">
        <div class="sp-offline-head"><div><h2 id="offline-title">Offline & mobile</h2><p>${navigator.onLine === false ? 'Working offline. Field changes stay on this device until connectivity returns.' : 'Online. Cached field records and queued changes are managed here.'}</p></div><button type="button" class="sp-offline-close" data-offline-close aria-label="Close">×</button></div>
        <div class="sp-offline-actions">
          <button type="button" class="primary" data-offline-sync ${navigator.onLine === false || this.syncing ? 'disabled' : ''}>${this.syncing ? 'Syncing…' : 'Sync now'}</button>
          <button type="button" class="secondary" data-offline-refresh ${navigator.onLine === false || !this.orgId ? 'disabled' : ''}>Refresh offline data</button>
          ${this.installPrompt ? '<button type="button" class="secondary" data-offline-install>Install app</button>' : ''}
        </div>
        <div class="sp-offline-note"><strong>Offline-ready field work:</strong> inspections, existing JSA/JHA work records, existing work permits, corrective-action work, and their photo/evidence uploads. New permits/JSA work records still require a connection so the server can allocate authoritative IDs.</div>
        <p class="sp-offline-meta">Last offline refresh: ${lastWarm ? new Date(lastWarm).toLocaleString() : 'Not refreshed on this device yet'}</p>
        <div class="sp-offline-list">
          ${rows.length ? rows.map((item) => this.queueItemHtml(item)).join('') : '<div class="sp-offline-empty">No queued or conflicted field changes.</div>'}
        </div>
      </section>`;
    document.body.appendChild(panel);
    panel.querySelectorAll('[data-offline-close]').forEach((el) => el.addEventListener('click', () => panel.remove()));
    panel.querySelector('[data-offline-sync]')?.addEventListener('click', async () => { await this.syncNow(); await this.openPanel(); });
    panel.querySelector('[data-offline-refresh]')?.addEventListener('click', async (event) => {
      const button = event.currentTarget; button.disabled = true; button.textContent = 'Refreshing…';
      await this.warmWorkspace(this.orgId); await this.openPanel();
    });
    panel.querySelector('[data-offline-install]')?.addEventListener('click', () => this.install());
    panel.querySelectorAll('[data-offline-discard]').forEach((el) => el.addEventListener('click', async () => { await this.discard(el.dataset.offlineDiscard); await this.openPanel(); }));
    panel.querySelectorAll('[data-offline-server]').forEach((el) => el.addEventListener('click', async () => { await this.resolveConflict(el.dataset.offlineServer, 'SERVER'); await this.openPanel(); }));
    panel.querySelectorAll('[data-offline-local]').forEach((el) => el.addEventListener('click', async () => { await this.resolveConflict(el.dataset.offlineLocal, 'LOCAL'); await this.openPanel(); }));
    panel.querySelectorAll('[data-offline-retry]').forEach((el) => el.addEventListener('click', async () => { await this.resolveConflict(el.dataset.offlineRetry, 'RETRY'); await this.openPanel(); }));
  }

  queueItemHtml(item) {
    const when = new Date(item.createdAt).toLocaleString();
    const label = humanOperation(item);
    if (item.status === 'CONFLICT') {
      const revisionConflict = item.conflict?.code === 'OFFLINE_CONFLICT' && item.conflict?.serverRevision;
      return `<article class="sp-offline-item conflict"><div><strong>${label}</strong><span>${when}</span><p>${escapeOffline(item.error || 'This change conflicts with newer server data.')}</p>${revisionConflict ? `<small>Offline base revision ${Number(item.conflict.baseRevision || item.baseRevision)} · server revision ${Number(item.conflict.serverRevision)}</small>` : ''}</div><div class="sp-offline-row"><button class="secondary" data-offline-server="${escapeOffline(item.id)}">Keep server</button>${revisionConflict ? `<button class="primary" data-offline-local="${escapeOffline(item.id)}">Apply my change</button>` : `<button class="primary" data-offline-retry="${escapeOffline(item.id)}">Retry</button>`}</div></article>`;
    }
    if (item.status === 'FAILED') {
      return `<article class="sp-offline-item failed"><div><strong>${label}</strong><span>${when}</span><p>${escapeOffline(item.error || 'This change needs review before it can sync.')}</p></div><div class="sp-offline-row"><button class="secondary" data-offline-discard="${escapeOffline(item.id)}">Discard</button><button class="primary" data-offline-retry="${escapeOffline(item.id)}">Retry</button></div></article>`;
    }
    return `<article class="sp-offline-item"><div><strong>${label}</strong><span>${when}</span>${item.error ? `<p>${escapeOffline(item.error)}</p>` : ''}</div><button class="secondary" data-offline-discard="${escapeOffline(item.id)}">Discard</button></article>`;
  }
}

function escapeOffline(value) {
  return String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
}

export const offlineClient = new OfflineClient();
