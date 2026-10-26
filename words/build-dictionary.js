'use strict';
// Builds words/uk-dictionary.txt, the dictionary the Letters game checks words against, from SCOWL (Spell Checker Oriented Word
// Lists, http://wordlist.aspell.net/, Kevin Atkinson). SCOWL's licence is permissive; its copyright notice is kept in
// words/SCOWL-COPYRIGHT.txt and the choices made here are described in words/README.md.
//
//   curl -L -o scowl.tgz "https://downloads.sourceforge.net/project/wordlist/SCOWL/2020.12.07/scowl-2020.12.07.tar.gz"
//   tar xzf scowl.tgz
//   node words/build-dictionary.js scowl-2020.12.07/final
//
// What goes in:
//   - the plain words of British English: the words every English spelling shares (english-words), the British spellings
//     (british-words) and the "-ize" spellings the Oxford dictionary also uses (british_z-words). American-only spellings
//     (color, center) are not included. SCOWL sizes up to 70, i.e. the common and the fairly common words and not the
//     rare ones, which keeps out most of the oddities of the larger sizes.
//   - abbreviations, proper names, capitalised words and contractions are separate SCOWL files and are never read.
//   - only words of 3 to 17 letters (Letters uses 9 letters, and the longest word a Boggle grid of 16 tiles can spell, with a Qu tile, is 17), plain a-z.
//   - letter-and-abbreviation leftovers: a word with no vowel (a, e, i, o, u or y) is dropped unless it is on a short list of
//     real ones (brr, hmm, nth, psst...).
//   - strong profanity and slurs are left out, so they are not accepted as answers (same choice as the Talk board's word list).
const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
if (!dir) { console.error('usage: node words/build-dictionary.js <scowl final/ directory>'); process.exit(1); }

const SPELLINGS = ['english', 'british', 'british_z'];
const SIZES = [10, 20, 35, 40, 50, 55, 60, 70];
const MIN = 3, MAX = 17;
const NO_VOWEL_OK = new Set(['brr', 'crwth', 'cwm', 'cwms', 'hmm', 'nth', 'psst', 'shh', 'ssh', 'pfft', 'tsk', 'tsks', 'zzz']);
const RUDE = /fuck|shit|cunt|nigg|bitch|whore|slut|wank|twat|bastard|asshole|motherf|goddam|^dick|^cock(s|er|sucker)?$|^pussy|^fag|^piss|^spic|^kike|^chink|^wop|^coon|^paki|^retard/;

const words = new Set();
for (const spelling of SPELLINGS) for (const size of SIZES) {
  const file = path.join(dir, `${spelling}-words.${size}`);
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, 'latin1').split('\n')) {
    const w = line.trim();
    if (!/^[a-z]+$/.test(w) || w.length < MIN || w.length > MAX) continue;
    if (!/[aeiouy]/.test(w) && !NO_VOWEL_OK.has(w)) continue;
    if (RUDE.test(w)) continue;
    words.add(w);
  }
}
const out = [...words].sort();
fs.writeFileSync(path.join(__dirname, 'uk-dictionary.txt'), out.join('\n') + '\n');
console.log(`${out.length} words written to words/uk-dictionary.txt`);
