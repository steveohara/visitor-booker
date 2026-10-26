# Writing style: never use em dashes

**Never write an em dash (the long dash, U+2014) anywhere.** This is a standing rule for everything you generate: screen text, error messages, Help pages,
README and other docs, code comments, commit messages, steering files, test output and chat replies.

- Do not use `--` or `---` as a stand-in for a dash in prose either. The Help site's Markdown renderer turns ` -- ` in an `.mdx` file
  into a real em dash, so it ends up on the page anyway. (The `|---|---|` separator row of a Markdown table and command-line flags such
  as `--save-dev` are fine.)
- Do not use a spaced en dash (U+2013) as a dash. A range such as `100–999` or `A–Z` may use an en dash, or say "100 to 999".
- Instead, use whatever the sentence actually needs:
  - a **full stop** and a new sentence: "Only the winner scores. Everyone who joined counts as played."
  - a **comma**: "Start the round, then the clock runs."
  - a **colon** for an explanation or a list label: "**Blocked**: the admin has closed that slot."
  - **brackets** for an aside: "Anyone signed in (the person being visited or a visitor) can start a game."
  - a **semicolon** between two closely linked clauses.
  - or reword so it is not needed.
- Keep prose plain and UK English, in short sentences.

## Check before you finish

Search for any that slipped in (this must print nothing):

```sh
grep -rIn "$(printf '\342\200\224')" . --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist --exclude-dir=.astro --exclude-dir=data --exclude-dir=vendor --exclude-dir=.idea
grep -rIn " -- " README.md help/README.md help/src words/README.md
grep -n "'[^']* -- [^']*'" public/index.html server.js   # text shown to people
```

Older code comments may still use ` -- `. Leave them, but do not write new ones that way. Text you did not write is left alone: third-party licence notices (for example `words/SCOWL-COPYRIGHT.txt`) must be kept word for
word. After building the Help, `grep -rl "$(printf '\342\200\224')" help/dist` should print nothing too.

If a screen text changes, retake any Help screenshot that shows it.
