'use strict';
// Builds words/5letter-guesses.txt: every 5-letter word the word game accepts as a GUESS. (The secret words are a smaller, hand-picked list of
// everyday words, words/5letter.txt, and are always accepted as guesses too.)
//
// It uses SCOWL (Spell Checker Oriented Word Lists, http://wordlist.aspell.net/, Kevin Atkinson), the same source as words/uk-dictionary.txt,
// whose licence is permissive and whose copyright notice is kept in words/SCOWL-COPYRIGHT.txt:
//
//   curl -L -o scowl.tgz "https://downloads.sourceforge.net/project/wordlist/SCOWL/2020.12.07/scowl-2020.12.07.tar.gz"
//   tar xzf scowl.tgz
//   node words/build-guesses.js scowl-2020.12.07/final
//
// What goes in:
//   - the plain words of British English (the words every English spelling shares, the British spellings and the "-ize" spellings) in SCOWL
//     sizes up to 60, which are the common and the fairly common words. The rare words of sizes 70 and over are left out: that tier is where
//     most of the oddities and the lowercase versions of people's names are.
//   - abbreviations, proper names and capitalised words are separate SCOWL files and are never read.
//   - strong profanity and slurs are left out (the same pattern as build-dictionary.js).
//   - the secret words (words/5letter.txt) are always included.
//   - words/not-guesses.txt is taken out: people's names that SCOWL also lists as ordinary words (jenny, garth, logan...), a few brand names,
//     slurs and vulgar words, and spoken fragments (gonna, innit). It is a plain list so it can be read and changed.
const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
if (!dir) { console.error('usage: node words/build-guesses.js <scowl final/ directory>'); process.exit(1); }
const SPELLINGS = ['english', 'british', 'british_z'];
const SIZES = [10, 20, 35, 40, 50, 55, 60];
const RUDE = /fuck|shit|cunt|nigg|bitch|whore|slut|wank|twat|bastard|asshole|motherf|goddam|^dick|^cock(s|er|sucker)?$|^pussy|^fag|^piss|^spic|^kike|^chink|^wop|^coon|^paki/;
const lines = f => fs.readFileSync(f, 'utf8').split('\n').map(w => w.trim());
const answers = new Set(lines(path.join(__dirname, '5letter.txt')).filter(w => /^[a-z]{5}$/.test(w)));
const banned = new Set(lines(path.join(__dirname, 'not-guesses.txt')).filter(w => /^[a-z]{5}$/.test(w)));

const out = new Set(answers);
for (const spelling of SPELLINGS) for (const size of SIZES) {
  const file = path.join(dir, `${spelling}-words.${size}`);
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, 'latin1').split('\n')) {
    const w = line.trim();
    if (!/^[a-z]{5}$/.test(w) || banned.has(w) || RUDE.test(w) || !/[aeiouy]/.test(w)) continue;
    out.add(w);
  }
}
const list = [...out].sort();
fs.writeFileSync(path.join(__dirname, '5letter-guesses.txt'), list.join('\n') + '\n');
console.log(`${list.length} words written to words/5letter-guesses.txt (${answers.size} secret words, ${list.length - answers.size} more)`);
