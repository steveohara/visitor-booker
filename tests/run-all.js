'use strict';
// Runs every tests/*.test.js, one after another (each starts its own throwaway app), and prints a summary.
// Usage: npm test            (everything)
//        npm test -- boggle  (only the tests whose file name contains "boggle")
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const only = process.argv[2];
const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js') && (!only || f.includes(only))).sort();
if (!files.length) { console.error('No tests found.'); process.exit(1); }
const results = [];
for (const f of files) {
  console.log(`\n=== ${f}`);
  const t = Date.now();
  const r = spawnSync('node', [path.join(__dirname, f)], { stdio: 'inherit', timeout: 10 * 60_000 });
  results.push({ f, ok: r.status === 0, secs: Math.round((Date.now() - t) / 1000) });
}
console.log('\n=== Summary');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.f}  (${r.secs}s)`);
const bad = results.filter(r => !r.ok);
console.log(bad.length ? `\n${bad.length} of ${results.length} failed` : `\nAll ${results.length} passed`);
process.exit(bad.length ? 1 : 0);
