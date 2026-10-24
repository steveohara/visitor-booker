'use strict';
// Builds words/common-words.txt, the word-prediction list for the Talk board, from the FrequencyWords English list
// (OpenSubtitles 2018, https://github.com/hermitdave/FrequencyWords, content licensed CC BY-SA 4.0; see words/README.md).
//
//   curl -O https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt
//   node words/build-common.js en_50k.txt
//
// Changes made to the source list (CC BY-SA asks for these to be stated):
//   - kept only plain a-z words, dropped OCR junk (no vowel, 3+ repeated letters, very long) and a few stray fragments
//   - repaired contractions the tokenizer split in two ("don" + "'t" -> "don't") and added the common ones it lost
//   - removed strong profanity and slurs, so they are never offered as suggestions (they can still be typed letter by letter)
//   - lifted everyday care and comfort words (pain, nurse, thirsty, blanket...) so they surface early
//   - truncated to the most frequent LIMIT words; output is one word per line, most frequent first
const fs = require('fs');

const LIMIT = 20000;
const input = process.argv[2];
if (!input) { console.error('usage: node words/build-common.js en_50k.txt'); process.exit(1); }

const counts = new Map();
for (const line of fs.readFileSync(input, 'utf8').split('\n')) {
  const [w, c] = line.trim().split(/\s+/);
  if (w && /^\d+$/.test(c)) counts.set(w, Number(c));
}

// Tokenizer fragments -> the real contraction (count carried over), plus common contractions with no usable count.
const REPAIR = { don: "don't", didn: "didn't", doesn: "doesn't", isn: "isn't", wasn: "wasn't", couldn: "couldn't", wouldn: "wouldn't",
  shouldn: "shouldn't", aren: "aren't", weren: "weren't", haven: "haven't", hasn: "hasn't", hadn: "hadn't", ain: "ain't" };
const ADD = { "i'm": 4300000, "it's": 3500000, "that's": 2600000, "you're": 2400000, "can't": 1900000, "i'll": 1800000, "i've": 1500000,
  "what's": 1300000, "let's": 1000000, "there's": 900000, "he's": 900000, "we're": 900000, "she's": 500000, "they're": 700000,
  "won't": 700000, "you'll": 700000, "you've": 700000, "i'd": 700000, "we'll": 500000, "here's": 400000, "who's": 400000 };
const TWO_LETTER = new Set('am an as at be by do go he hi if in is it me my no of oh ok on or so to up us we'.split(' '));
const DROP = new Set(['ll', 've', 're', 'em', 'ya', 'uh', 'um', 'hmm', 'huh', 'ah', 'ha', 'ho', 'oo', 'mm', 'mr', 'mrs', 'dr', 'ms', 'st']);
const RUDE = /fuck|shit|cunt|nigg|bitch|whore|slut|wank|twat|bastard|asshole|motherf|goddam|^dick|^cock(s|er|sucker)?$|^pussy|^fag|^piss/;

// Words a person in a hospital bed needs quickly. Each is lifted to at least the frequency of the CARE_RANK-th word.
const CARE = `pain nurse nurses doctor water drink thirsty hungry toilet bathroom blanket pillow cold hot warm tired sleep comfortable
medicine tablets hurts itchy sore nausea sick dizzy breathe breathing cough bed sit lie turn adjust lift position glasses phone tablet
television window curtains light music radio family wife husband daughter son grandchildren grandson granddaughter brother sister
friend home hospital ward visit visitor visitors thank thanks please sorry love miss worried scared happy sad angry better worse help
wait stop ready again later tomorrow today tonight morning afternoon evening breakfast lunch dinner tea coffee juice food eat mouth
lips dry teeth hair face eyes arm arms leg legs feet foot hand hands back neck head chest stomach shoulder hip knee`.split(/\s+/);
const CARE_RANK = 1500;

const merged = new Map();
for (const [w, c] of counts) {
  const word = REPAIR[w] || w;
  if (!/^[a-z']+$/.test(word) && !/^[a-z]+$/.test(w)) continue;
  if (REPAIR[w]) { merged.set(word, c); continue; }
  if (!/^[a-z]+$/.test(w) || DROP.has(w)) continue;
  if (w.length === 1 && w !== 'a' && w !== 'i') continue;
  if (w.length === 2 && !TWO_LETTER.has(w)) continue;
  if (w.length > 20 || !/[aeiouy]/.test(w) || /(.)\1\1/.test(w) || RUDE.test(w)) continue;
  merged.set(w, c);
}
for (const [w, c] of Object.entries(ADD)) merged.set(w, Math.max(merged.get(w) || 0, c));
const sorted = [...merged].sort((a, b) => b[1] - a[1]);
const floor = (sorted[CARE_RANK] || sorted[sorted.length - 1])[1];
for (const w of CARE) if (!RUDE.test(w)) merged.set(w, Math.max(merged.get(w) || 0, floor));

const out = [...merged].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, LIMIT).map(e => e[0]);
fs.writeFileSync(__dirname + '/common-words.txt', out.join('\n') + '\n');
console.log(`wrote ${out.length} words; first: ${out.slice(0, 12).join(' ')}`);
