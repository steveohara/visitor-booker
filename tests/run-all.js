'use strict';
// Runs every tests/*.test.js and prints a summary. Each file starts its own throwaway app (own port, own temp data
// dir -- see helpers.js), so files never touch each other and can run at the same time.
//
// Usage: npm test                 (everything, in parallel)
//        npm test -- boggle       (only the tests whose file name contains "boggle")
//        npm test -- --serial     (one at a time, e.g. if the machine is under other load)
//        VB_TEST_WORKERS=8 npm test   (use a specific number of workers instead of the default of 4)
//
// Each file's own ok/FAIL lines are buffered and printed as one block as soon as that file finishes, so two files
// running at once never interleave their output. The order blocks appear in is whichever file finishes first, not
// alphabetical; the final Summary is alphabetical.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const serial = args.includes('--serial');
const only = args.find(a => !a.startsWith('--'));
const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js') && (!only || f.includes(only))).sort();
if (!files.length) { console.error('No tests found.'); process.exit(1); }

// One worker per CPU core would be fastest in principle, but each worker is a server plus, for UI tests, one or two
// real browsers (sometimes several contexts at once), so on this machine running all of them at once overloads it
// and causes real tests to fail from resource starvation, not a bug (confirmed: 12 workers made 5 otherwise-passing
// files fail; 4 was clean on repeated runs). Default to 4, override with VB_TEST_WORKERS if your machine can safely
// take more (or needs fewer).
const workers = serial ? 1 : Math.max(1, Math.min(files.length, Number(process.env.VB_TEST_WORKERS) || 4));
console.log(`Running ${files.length} test file(s) with ${workers} worker(s)${serial ? ' (--serial)' : ''}.\n`);

function runFile(f) {
  return new Promise(resolve => {
    const t = Date.now();
    let out = '';
    const child = spawn('node', [path.join(__dirname, f)], { timeout: 10 * 60_000 });
    child.stdout.on('data', d => out += d);
    child.stderr.on('data', d => out += d);
    child.on('close', code => {
      console.log(`=== ${f}\n${out.trim()}\n`);
      resolve({ f, ok: code === 0, secs: Math.round((Date.now() - t) / 1000) });
    });
  });
}

(async () => {
  const queue = [...files];
  const results = [];
  async function worker() {
    for (let f = queue.shift(); f; f = queue.shift()) results.push(await runFile(f));
  }
  await Promise.all(Array.from({ length: workers }, worker));

  console.log('=== Summary');
  for (const r of results.sort((a, b) => a.f.localeCompare(b.f))) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.f}  (${r.secs}s)`);
  const bad = results.filter(r => !r.ok);
  console.log(bad.length ? `\n${bad.length} of ${results.length} failed` : `\nAll ${results.length} passed`);
  process.exit(bad.length ? 1 : 0);
})();
