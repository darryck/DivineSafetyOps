import worker from '../src/worker.js';
import assert from 'node:assert/strict';
const runs = Number(process.env.LOAD_REQUESTS || 500);
const concurrency = Math.max(1, Math.min(100, Number(process.env.LOAD_CONCURRENCY || 25)));
const target = process.env.TARGET_URL;
const timings = [];
let failed = 0;
const originalLog = console.log;
if (!target) console.log = () => {};
async function hit() {
  const start = performance.now();
  let response;
  if (target) response = await fetch(new URL('/api/health', target));
  else response = await worker.fetch(new Request('https://local.test/api/health'), { APP_ENV:'test' });
  timings.push(performance.now() - start);
  if (!response.ok) failed++;
}
for (let i=0;i<runs;i+=concurrency) await Promise.all(Array.from({length:Math.min(concurrency,runs-i)},hit));
timings.sort((a,b)=>a-b);
const p95 = timings[Math.min(timings.length-1, Math.floor(timings.length*0.95))] || 0;
assert.equal(failed,0);
console.log = originalLog;
console.log(JSON.stringify({requests:runs,concurrency,target:target||'in-process /api/health',failed,p95Ms:Number(p95.toFixed(2))}));
