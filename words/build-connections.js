'use strict';
// Builds words/connections-puzzles.json from words/connections-categories.json.
//
//   node words/build-connections.js [count]
//
// The category file holds about a hundred themes, each with a pool of 6 to 8 words (so the same theme can supply a
// different four words each time it is used). This script draws `count` puzzles (default 250, giving at least 1,000
// groups), each one four categories picked at random with no shared word between them, and four words taken from each
// category's pool. No two puzzles use the same four categories, so a long-running site does not start repeating itself
// too soon. A fixed seed (SEED below) makes the output reproducible: running this twice without changing the category
// file writes the same puzzles.json.
const fs = require('fs');
const path = require('path');

const CATEGORY_FILE = path.join(__dirname, 'connections-categories.json');
const OUT_FILE = path.join(__dirname, 'connections-puzzles.json');
const GROUP_SIZE = 4;
const SEED = 20241030;

const count = parseInt(process.argv[2]) || 250;

// A small, seeded random generator so the output is reproducible (not Math.random, which would differ every run).
function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const randInt = n => Math.floor(rand() * n);
function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const categories = JSON.parse(fs.readFileSync(CATEGORY_FILE, 'utf8'));
const keys = Object.keys(categories);
if (keys.length < GROUP_SIZE) { console.error('Need at least 4 categories in ' + CATEGORY_FILE); process.exit(1); }
for (const k of keys) {
  if (!Array.isArray(categories[k].words) || categories[k].words.length < GROUP_SIZE) {
    console.error(`Category "${k}" needs at least ${GROUP_SIZE} words`); process.exit(1);
  }
}

// Every combination of 4 categories used so far, so a puzzle's exact set of themes is never repeated.
const usedCombos = new Set();
const puzzles = [];
let attempts = 0;
const MAX_ATTEMPTS = count * 200;

while (puzzles.length < count && attempts < MAX_ATTEMPTS) {
  attempts++;
  const picked = shuffle(keys).slice(0, GROUP_SIZE);
  const combo = picked.slice().sort().join(',');
  if (usedCombos.has(combo)) continue;

  // Four categories with no word shared between any two of them (two categories about related things, such as
  // "Big cats" and "American football teams", can both legitimately list "panther" -- when that happens this
  // combination is skipped and another is tried, rather than letting the same word appear in two groups).
  const chosen = picked.map(k => shuffle(categories[k].words).slice(0, GROUP_SIZE));
  const allWords = chosen.flat();
  if (new Set(allWords).size !== allWords.length) continue;

  usedCombos.add(combo);
  puzzles.push({ groups: picked.map((k, i) => ({ label: categories[k].label, words: chosen[i] })) });
}

if (puzzles.length < count) {
  console.warn(`Only managed ${puzzles.length} of ${count} requested puzzles before running out of fresh category combinations or attempts.`);
}

fs.writeFileSync(OUT_FILE, JSON.stringify(puzzles, null, 1) + '\n');
console.log(`${puzzles.length} puzzles (${puzzles.length * GROUP_SIZE} groups) written to words/connections-puzzles.json, from ${keys.length} categories.`);
