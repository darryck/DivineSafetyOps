// Lists every file of the release with its checksum. The list comes from the folder itself, so a new file can never be
// forgotten: --check fails when a file was added, changed or removed since the manifest was written.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const MANIFEST = 'RELEASE_MANIFEST.json';
// Installed, generated or private on each computer, and so not part of a release.
const LEFT_OUT = [/^\.git$/, /^node_modules$/, /^\.wrangler$/, /^\.dev\.vars$/, /^\.env/, /^\.DS_Store$/, /\.log$/];

async function listFiles(folder = '') {
  const found = [];
  for (const entry of await readdir(new URL(folder, root), { withFileTypes: true })) {
    if (`${folder}${entry.name}` === 'public/vendor/spelling') continue; // Made by scripts/build-spelling.mjs.
    if (LEFT_OUT.some((pattern) => pattern.test(entry.name)) || `${folder}${entry.name}` === MANIFEST) continue;
    if (entry.isDirectory()) found.push(...(await listFiles(`${folder}${entry.name}/`)));
    else if (entry.isFile()) found.push(`${folder}${entry.name}`);
  }
  return found;
}

const entries = [];
for (const path of (await listFiles()).sort()) {
  const bytes = await readFile(new URL(path.split('/').map(encodeURIComponent).join('/'), root));
  entries.push({ path, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length });
}
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const manifest = { product: 'Divine SafetyOps', version, generatedOn: new Date().toISOString().slice(0, 10), algorithm: 'sha256', entries };

if (process.argv.includes('--check')) {
  const saved = JSON.parse(await readFile(new URL(MANIFEST, root), 'utf8'));
  const was = new Map(saved.entries.map((e) => [e.path, e.sha256])), is = new Map(entries.map((e) => [e.path, e.sha256]));
  const problems = [
    ...(saved.version === version ? [] : [`the manifest is for version ${saved.version}, not ${version}`]),
    ...[...is].filter(([path]) => !was.has(path)).map(([path]) => `not in the manifest: ${path}`),
    ...[...was].filter(([path]) => !is.has(path)).map(([path]) => `in the manifest but missing: ${path}`),
    ...[...is].filter(([path, hash]) => was.has(path) && was.get(path) !== hash).map(([path]) => `changed: ${path}`)
  ];
  if (problems.length) {
    console.error(`Release manifest check failed. Run npm run manifest:release after the last change.\n${problems.map((p) => `  ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`Release manifest check passed (${entries.length} files).`);
} else {
  await writeFile(new URL(MANIFEST, root), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Release manifest written (${entries.length} files).`);
}
