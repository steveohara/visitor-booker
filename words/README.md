# Word lists

## `5letter.txt` and `5letter-guesses.txt`
The word game uses two lists. `5letter.txt` is the **secret words**: 2,315 everyday words, one per line, from which each round's word is
drawn. `5letter-guesses.txt` is **every word a player may guess** (about 5,000): all the secret words, plus the ordinary 5-letter words of
British English.

**Source of the guess list:** [SCOWL](http://wordlist.aspell.net/) (Spell Checker Oriented Word Lists) by Kevin Atkinson, release
2020.12.07, the same source and licence as `uk-dictionary.txt` (the copyright notice is in `SCOWL-COPYRIGHT.txt`).

**What was kept and left out** (all done by `build-guesses.js`, so it can be reviewed and repeated):

- the plain words every English spelling shares, the British spellings and the "-ize" spellings, in SCOWL sizes up to 60: the common and
  fairly common words. The rare words of sizes 70 and over are not used; that tier holds most of the oddities and the lowercase versions
  of people's names
- no abbreviations, proper names or capitalised words (separate SCOWL files that are never read)
- strong profanity and slurs are left out
- everything in `not-guesses.txt` is left out: people's names that are also in the dictionary (*jenny*, *garth*, *logan*, *nancy*...), a few
  brand names, slurs and vulgar words, and spoken fragments (*gonna*, *innit*). It is a plain list, one word per line, so it is easy to
  read and to add to. A secret word is always accepted as a guess, whatever `not-guesses.txt` says

To rebuild it:

```sh
curl -L -o scowl.tgz "https://downloads.sourceforge.net/project/wordlist/SCOWL/2020.12.07/scowl-2020.12.07.tar.gz"
tar xzf scowl.tgz
node words/build-guesses.js scowl-2020.12.07/final
```

To stop a word being accepted, add it to `not-guesses.txt` and rebuild. To check the lists, run `npm test -- word-list`.

## `annagram-words.json`
The words and hints for the Annagram game: six themes (`geography`, `history`, `sport`, `science`, `literature`, `music`), each a list of
`[word, hint]` pairs. About 240 words in all, each 8 or more letters (a to z only), with a short hint that does not contain the word.

**Source:** written for this app, so there is no outside licence. To add words, add `["theword", "A short hint"]` to a theme and run
`npm test -- annagram-words`, which checks the length, the characters, that the hint does not give the word away, and that no word
appears twice.

## `uk-dictionary.txt`
British English words of 3 to 17 letters, one per line (about 113,000), which the Letters and Boggle games check players' words against.

**Source:** [SCOWL](http://wordlist.aspell.net/) (Spell Checker Oriented Word Lists) by Kevin Atkinson, release 2020.12.07.
SCOWL's licence allows copying, modifying and distributing the lists for any purpose provided its copyright notice is kept, and
that notice is in `SCOWL-COPYRIGHT.txt` next to this file.

**What was kept and left out** (all done by `build-dictionary.js`, so it can be reviewed and repeated):

- the words every English spelling shares, the British spellings (*colour*, *centre*, *realise*) and the "-ize" spellings the
  Oxford dictionary also uses; American-only spellings are not included
- SCOWL sizes up to 70, which are the common and the fairly common words. The larger sizes add many rare words and some
  oddities, so they were left out
- no abbreviations, proper names, capitalised words or contractions (they are separate SCOWL files that are never read)
- plain a-z words of 3 to 17 letters; a word with no vowel (a, e, i, o, u or y) is dropped unless it is a real one such as *hmm*, *nth* or *psst*
- strong profanity and slurs are left out, so they are not accepted as answers

To rebuild it:

```sh
curl -L -o scowl.tgz "https://downloads.sourceforge.net/project/wordlist/SCOWL/2020.12.07/scowl-2020.12.07.tar.gz"
tar xzf scowl.tgz
node words/build-dictionary.js scowl-2020.12.07/final
```

## `common-words.txt`
The most frequent 20,000 English words, one per line, most frequent first. The Talk board uses it to suggest
words while someone spells.

**Source:** [FrequencyWords](https://github.com/hermitdave/FrequencyWords) by Hermit Dave, English 2018 list,
derived from the OpenSubtitles corpus. Licensed
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). This file is an adapted version and is
shared under the same licence.

**Changes made** (all done by `build-common.js`, so they can be reviewed and repeated):

- kept only plain words, dropping OCR junk and stray fragments
- repaired contractions the original tokeniser split in two (`don` + `'t` became `don't`) and added common ones it lost
- removed strong profanity and slurs, so they are never offered as suggestions
- lifted everyday care and comfort words (pain, nurse, thirsty, blanket and similar) so they appear early
- kept the top 20,000 words

To rebuild it:

```sh
curl -O https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt
node words/build-common.js en_50k.txt
```

The words someone actually uses are learned per board as they talk and are offered ahead of this list.
