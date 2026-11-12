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

## `wordcross-extra.txt`
Two-letter words accepted by the Wordcross game, in addition to `uk-dictionary.txt` (which only keeps words of three
letters or more, for Letters and Boggle). One word per line, lower case; lines starting with `#` are ignored. A
reasonably complete set of the two-letter words accepted by standard tile-game word lists, written for this app
rather than copied from any one source. To add a word, add the line and restart the server; there is no build step.

## `annagram-words.json`
The words and hints for the Annagram game: six themes (`geography`, `history`, `sport`, `science`, `literature`, `music`), each a list of
`[word, hint]` pairs. About 240 words in all, each 8 or more letters (a to z only), with a short hint that does not contain the word.

**Source:** written for this app, so there is no outside licence. To add words, add `["theword", "A short hint"]` to a theme and run
`npm test -- annagram-words`, which checks the length, the characters, that the hint does not give the word away, and that no word
appears twice.

## `connections-categories.json` and `connections-puzzles.json`
The data behind the Connections game. `connections-categories.json` is the source: about a hundred themed categories, each a
label and a pool of 6 to 8 words (so the same category can supply a different four words each time it is drawn into a
puzzle). `connections-puzzles.json` is the **built** file the game actually reads: a list of puzzles, each with 4 groups of
4 words and a label for each group (shown once that group is solved, or the round ends).

**Source:** written for this app, so there is no outside licence.

**The trap.** A good round has a word that looks as if it belongs to a different group than the one it is really in (the
point of the game). This is done by choosing categories whose real-world members overlap: *panther* is both a big cat and
an NFL team, so when both categories are drawn for the same puzzle, one of them quietly skips that word and uses another
of its pool instead, so the same word never appears twice in one puzzle. 62 of the category pairs in the file overlap this
way on purpose; `build-connections.js` finds and avoids the clash, it does not go looking for it, so adding a new category
that happens to share a word with an existing one is exactly how a new trap gets made.

To rebuild the puzzle list (always do this after changing the category file, rather than editing `connections-puzzles.json`
by hand):

```sh
node words/build-connections.js        # writes 250 puzzles (1,000 groups), the default
node words/build-connections.js 500    # or ask for a different number
```

It draws a fixed, reproducible set (a seeded shuffle, not `Math.random`), so running it again without changing the
categories produces the same file. To add a category, add a key with a `label` and at least 4 `words` (a to z only) to
`connections-categories.json` and rebuild. `npm test -- connections-words` checks the built file: every puzzle has 4
groups of 4 words, no word repeated within a puzzle, and every label is sensible.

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

## `disposable-email-domains.txt`
Domains of free, no-registration throwaway inboxes (Mailinator, Guerrilla Mail, 10 Minute Mail and similar), one per
line, lowercase, `#` comments allowed. `isDisposableEmail()` in `server.js` checks a sign-up or make-a-board email
against it; see **Abuse hardening** in the main README.

**Source:** written for this app from well-known public disposable-mail providers, so there is no outside licence.
It is a defence in depth, not the main one: it only catches a handful of well-known providers and is never kept
exhaustive (new throwaway services appear constantly). To add a domain, add it to the list; no rebuild step is
needed, it is read as plain text. Set `BLOCK_DISPOSABLE_EMAIL=0` to switch the check off entirely.
