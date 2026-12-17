import { access, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const requiredFiles = [
  'index.html',
  'app.js',
  'offline.js',
  'sw.js',
  'manifest.webmanifest',
  'styles.css',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

for (const relative of requiredFiles) {
  const full = path.join(publicDir, relative);
  await access(full);
  const info = await stat(full);
  if (!info.isFile() || info.size === 0) throw new Error(`PWA asset missing or empty: ${relative}`);
}

const manifest = JSON.parse(await readFile(path.join(publicDir, 'manifest.webmanifest'), 'utf8'));
if (manifest.start_url !== '/') throw new Error('Manifest start_url must be /.');
if (manifest.scope !== '/') throw new Error('Manifest scope must be /.');
if (manifest.display !== 'standalone') throw new Error('Manifest display must be standalone.');
if (!Array.isArray(manifest.icons) || manifest.icons.length < 2) throw new Error('Manifest must provide install icons.');

const index = await readFile(path.join(publicDir, 'index.html'), 'utf8');
if (!index.includes('rel="manifest"') || !index.includes('/manifest.webmanifest')) {
  throw new Error('index.html does not link the web app manifest.');
}

const app = await readFile(path.join(publicDir, 'app.js'), 'utf8');
const shellVersion = /\/app\.js\?v=([\w-]+)/.exec(await readFile(path.join(publicDir, 'index.html'), 'utf8'))?.[1];
if (!shellVersion || !app.includes(`from './training-player.js?v=${shellVersion}'`)) throw new Error('app.js must load the training player with the version used in index.html, or an update can mix old and new files.');
if (!app.includes("from './offline.js'")) throw new Error('app.js does not load the offline client.');

const offline = await readFile(path.join(publicDir, 'offline.js'), 'utf8');
if (!offline.includes("navigator.serviceWorker.register('/sw.js'")) {
  throw new Error('offline.js does not register the service worker.');
}
if (!offline.includes('indexedDB')) throw new Error('offline.js does not use IndexedDB for durable field data.');

const worker = await readFile(path.join(publicDir, 'sw.js'), 'utf8');
for (const asset of ['/', '/index.html', '/styles.css', '/app.js', '/offline.js', '/manifest.webmanifest']) {
  if (!worker.includes(`'${asset}'`)) throw new Error(`Service worker shell is missing ${asset}.`);
}

console.log('PWA check passed: manifest, install assets, service worker, IndexedDB offline client, and app-shell wiring verified.');
