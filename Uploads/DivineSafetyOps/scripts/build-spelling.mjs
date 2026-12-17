// Prepares the spell checker for the browser: the engine and dictionaries of CSpell, the spell checker many code editors use.
// They are npm packages, kept up to date with `npm update` like any other. Nothing of them is stored in this project: the
// result goes to public/vendor/spelling, which is not part of the source. Wrangler runs this before `dev` and `deploy`.
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url)), out = join(root, 'public/vendor/spelling'), require = createRequire(import.meta.url);
const PACKAGES = ['cspell-trie-lib', '@cspell/dict-en_us', '@cspell/dict-people-names'];

const folderOf = (name) => join(root, 'node_modules', name);
let versions;
try { versions = (await Promise.all(PACKAGES.map(async (name) => `${name} ${JSON.parse(await readFile(join(folderOf(name), 'package.json'), 'utf8')).version}`))).join('\n'); }
catch { console.error('The spell checker is not installed. Run `npm install` first.'); process.exit(1); }

versions += `\n${createHash('sha256').update(await readFile(new URL('spelling-engine.js', import.meta.url))).digest('hex').slice(0, 12)}`;
const files = ['engine.js', 'english.bin', 'names.bin'], stamp = join(out, 'VERSIONS');
const done = (await readFile(stamp, 'utf8').catch(() => '')) === versions && (await Promise.all(files.map((f) => access(join(out, f)).then(() => true, () => false)))).every(Boolean);
if (!done) {
  const { build } = require('esbuild'), { decodeTrie, encodeTrieDataToBTrie, parseDictionary } = await import('cspell-trie-lib');
  await mkdir(out, { recursive: true });
  await build({ entryPoints: [join(dirname(fileURLToPath(import.meta.url)), 'spelling-engine.js')], outfile: join(out, 'engine.js'), bundle: true, minify: true, format: 'esm', platform: 'browser', legalComments: 'eof', logLevel: 'error' });
  await writeFile(join(out, 'english.bin'), encodeTrieDataToBTrie(decodeTrie(gunzipSync(await readFile(join(folderOf('@cspell/dict-en_us'), 'en_US.trie.gz')))).data));
  await writeFile(join(out, 'names.bin'), encodeTrieDataToBTrie(parseDictionary(await readFile(join(folderOf('@cspell/dict-people-names'), 'dict/people-names.txt'), 'utf8')).data));
  await writeFile(stamp, versions);
  console.log(`Spell checker prepared (${versions.split('\n').slice(0, -1).join(', ')}).`);
}
