'use strict';
// The Connections puzzle list (words/connections-puzzles.json): every puzzle has 4 groups of 4 words, every word is unique within
// the puzzle, and every group has a sensible label. A bad entry would make a round unwinnable or let two groups overlap.
// Also checks the category bank it is built from (words/connections-categories.json), since that is the file people actually
// edit by hand; words/build-connections.js turns it into the puzzle list.
const fs = require('fs');
const path = require('path');
const { suite, ROOT } = require('./helpers');

const t = suite('Connections words');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'words', 'connections-puzzles.json'), 'utf8'));

t.ok(Array.isArray(data) && data.length >= 100, `plenty of puzzles to draw from (${Array.isArray(data) ? data.length : 0})`);

const bad = [];
for (const [i, puzzle] of data.entries()) {
  const groups = puzzle && puzzle.groups;
  if (!Array.isArray(groups) || groups.length !== 4) { bad.push(`puzzle ${i}: needs exactly 4 groups`); continue; }
  const seen = new Set();
  for (const g of groups) {
    if (typeof g.label !== 'string' || g.label.trim().length < 3 || g.label.length > 40) bad.push(`puzzle ${i}: a group label is missing or the wrong length`);
    if (/\u2014| -- /.test(g.label || '')) bad.push(`puzzle ${i}: dash in a group label`);
    if (!Array.isArray(g.words) || g.words.length !== 4) { bad.push(`puzzle ${i}: "${g.label}" needs exactly 4 words`); continue; }
    for (const w of g.words) {
      if (!/^[a-z]{3,20}$/.test(w || '')) bad.push(`puzzle ${i}: "${w}" is not 3 to 20 letters a to z`);
      if (seen.has(w)) bad.push(`puzzle ${i}: "${w}" appears more than once in the same puzzle`);
      seen.add(w);
    }
  }
  t.ok(seen.size === 16, `puzzle ${i}: 16 different words across the 4 groups`);
}
t.ok(!bad.length, 'every puzzle has 4 groups of 4 words with sensible labels' + (bad.length ? ': ' + bad.join('; ') : ''));

// ---- the category bank itself: the file a contributor actually edits
const categories = JSON.parse(fs.readFileSync(path.join(ROOT, 'words', 'connections-categories.json'), 'utf8'));
const catKeys = Object.keys(categories);
t.ok(catKeys.length >= 50, `plenty of categories to draw puzzles from (${catKeys.length})`);
const catBad = [];
for (const k of catKeys) {
  const c = categories[k];
  if (typeof c.label !== 'string' || c.label.trim().length < 3 || c.label.length > 40) catBad.push(`${k}: label is missing or the wrong length`);
  if (/\u2014| -- /.test(c.label || '')) catBad.push(`${k}: dash in the label`);
  if (!Array.isArray(c.words) || c.words.length < 4) catBad.push(`${k}: needs at least 4 words (has ${(c.words || []).length})`);
  else {
    const dupe = c.words.filter((w, i) => c.words.indexOf(w) !== i);
    if (dupe.length) catBad.push(`${k}: a word is repeated in its own pool: ${dupe.join(', ')}`);
    for (const w of c.words) if (!/^[a-z]{3,20}$/.test(w)) catBad.push(`${k}: "${w}" is not 3 to 20 letters a to z`);
  }
}
t.ok(!catBad.length, 'every category has a sensible label and a usable word pool' + (catBad.length ? ': ' + catBad.join('; ') : ''));
process.exit(t.done() ? 1 : 0);
