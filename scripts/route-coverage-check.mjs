import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const workerSource = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
const appSource = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');

const run = spawnSync(process.execPath, ['--test'], {
  cwd: new URL('..', import.meta.url),
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024
});
if (run.status !== 0) {
  process.stdout.write(run.stdout || '');
  process.stderr.write(run.stderr || '');
  throw new Error(`Route coverage test execution failed with exit code ${run.status}.`);
}
const requests = [];
for (const line of String(run.stdout || '').split(/\r?\n/)) {
  const raw = line.startsWith('# {') ? line.slice(2) : line.startsWith('{') ? line : null;
  if (!raw) continue;
  try {
    const event = JSON.parse(raw);
    if (String(event.event || '').startsWith('request.') && event.method && event.path) requests.push([event.method, event.path]);
  } catch {}
}

const exact = [];
for (const match of workerSource.matchAll(/path\s*===\s*['"]([^'"]+)['"]\s*&&\s*request\.method\s*===\s*['"]([A-Z]+)['"]/g)) exact.push([match[2], match[1]]);
const exactUnique = [...new Map(exact.map((r) => [`${r[0]} ${r[1]}`, r])).values()];
const exactMissing = exactUnique.filter(([method, path]) => !requests.some(([m, p]) => m === method && p === path));

const dynamic = [];
const declaration = /const\s+(\w+Match)\s*=\s*path\.match\((\/\^.*?\$\/[gimsuy]*)\);/g;
let found;
while ((found = declaration.exec(workerSource))) {
  const name = found[1], literal = found[2], slash = literal.lastIndexOf('/');
  let regex;
  try { regex = new RegExp(literal.slice(1, slash), literal.slice(slash + 1)); } catch { continue; }
  const tail = workerSource.slice(declaration.lastIndex, declaration.lastIndex + 1400);
  const methodPattern = new RegExp(`if \\(${name} && request\\.method === ['"]([A-Z]+)['"]\\)`, 'g');
  let method;
  while ((method = methodPattern.exec(tail))) dynamic.push({ method: method[1], regex });
}
const dynamicUnique = [...new Map(dynamic.map((r) => [`${r.method} ${r.regex}`, r])).values()];
const dynamicMissing = dynamicUnique.filter((route) => !requests.some(([method, path]) => method === route.method && route.regex.test(path)));

const frontendPaths = [...new Set([...appSource.matchAll(/api\(['"](\/api\/[^'"]+)/g)].map((m) => m[1]))];
const frontendMissing = frontendPaths.filter((path) => !workerSource.includes(path));

if (exactMissing.length || dynamicMissing.length || frontendMissing.length) {
  if (exactMissing.length) console.error('Unreached exact routes:', exactMissing.map((x) => x.join(' ')));
  if (dynamicMissing.length) console.error('Unreached dynamic routes:', dynamicMissing.map((x) => `${x.method} ${x.regex}`));
  if (frontendMissing.length) console.error('Frontend API literals without backend reference:', frontendMissing);
  process.exit(1);
}
console.log(`Route coverage passed: ${exactUnique.length}/${exactUnique.length} exact routes and ${dynamicUnique.length}/${dynamicUnique.length} dynamic routes reached.`);
console.log(`Frontend/backend contract passed: ${frontendPaths.length}/${frontendPaths.length} frontend API literals have backend route references.`);
console.log(`Observed ${requests.length} authenticated/public request executions during route coverage run.`);
