# Word lists

## `5letter.txt`
Five-letter answers and guesses for the word game.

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
