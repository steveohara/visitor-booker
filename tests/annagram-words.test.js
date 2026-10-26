'use strict';
// The Annagram word list (words/annagram-words.json): every theme has plenty of words, and every entry is usable. A bad entry would make a
// game unwinnable or give the answer away, so this is checked on its own.
const fs = require('fs');
const path = require('path');
const { suite, ROOT } = require('./helpers');

const t = suite('Annagram words');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'words', 'annagram-words.json'), 'utf8'));
const THEMES = ['geography', 'history', 'sport', 'science', 'literature', 'music'];
t.ok(Object.keys(data).sort().join() === [...THEMES].sort().join(), 'the six themes are there: ' + Object.keys(data).join(', '));
const all = [];
for (const theme of THEMES) {
  const list = data[theme] || [];
  t.ok(list.length >= 30, `${theme}: plenty of words to draw from (${list.length})`);
  const bad = [];
  for (const e of list) {
    const [word, hint] = Array.isArray(e) ? e : [];
    all.push(word);
    if (!/^[a-z]{8,}$/.test(word || '')) bad.push(`${word}: not 8 or more letters a to z`);
    else if (typeof hint !== 'string' || hint.trim().length < 8 || hint.length > 100) bad.push(`${word}: hint is missing or the wrong length`);
    else if (hint.toLowerCase().includes(word)) bad.push(`${word}: the hint gives the word away`);
    else if (/\u2014| -- /.test(hint)) bad.push(`${word}: dash in the hint`);
  }
  t.ok(!bad.length, `${theme}: every word is 8 or more letters with a sensible hint that does not give it away` + (bad.length ? ': ' + bad.join('; ') : ''));
}
t.ok(new Set(all).size === all.length, 'no word appears twice (in any theme)');
process.exit(t.done() ? 1 : 0);
