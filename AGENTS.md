# Instructions for coding agents

This project's rules live in **`.kiro/steering/`**. That folder is the source of truth for every coding agent (Kiro, Claude Code,
OpenCode, Codex, Cursor, Gemini CLI, GitHub Copilot and any other). This file and the other agent files (`CLAUDE.md`, `GEMINI.md`,
`opencode.json`, `.github/copilot-instructions.md`) only point to it.

## Read the steering files first

At the start of every session, before you plan, answer or change anything, read **every file in `.kiro/steering/` in full**. They
apply to every task, all of the time, and they hold decisions that have already been made. Follow them as if they were written here.

If your tool has already put them in your context (Kiro, Claude Code, Gemini CLI and OpenCode do this through the imports below or
their own settings), you do not need to read them again.

| File | What it covers |
|---|---|
| `.kiro/steering/product.md` | What Visit booker is, who uses it, the accessibility rules, and decisions not to undo without asking |
| `.kiro/steering/workflow.md` | The definition of done, working style and how to report back |
| `.kiro/steering/tech.md` | How the code is built: project layout, backend and frontend conventions, dependencies |
| `.kiro/steering/testing.md` | Tests are always written; the changed area's tests always run, the whole suite (`npm test`) on demand, with Playwright |
| `.kiro/steering/docs-and-screenshots.md` | The README, the Help site and its screenshots stay in step with the code |
| `.kiro/steering/safety-and-data.md` | Live data, privacy, destructive actions and secrets. Never touch `data/` or the dev server on port 3000 |
| `.kiro/steering/writing-style.md` | Never write an em dash; plain UK English |

The same files, imported for the tools that read imports (Claude Code and Gemini CLI):

@./.kiro/steering/product.md

@./.kiro/steering/workflow.md

@./.kiro/steering/tech.md

@./.kiro/steering/testing.md

@./.kiro/steering/docs-and-screenshots.md

@./.kiro/steering/safety-and-data.md

@./.kiro/steering/writing-style.md

## Rules for these instruction files

- **Change the rules in `.kiro/steering/`, never here.** Do not copy rules into `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` or
  `.github/copilot-instructions.md`. If they disagree, the steering file wins.
- When the developer gives a standing instruction, add it to the right steering file (see `workflow.md`).
- When a steering file is added, renamed or removed, update both lists above. `tests/agent-instructions.test.js` (part of
  `npm test`) fails until they match the folder.
- If a steering file has front matter with `inclusion: fileMatch` or `inclusion: manual`, it is meant only for some tasks: read it when
  its `fileMatchPattern` matches a file you work on, or when the developer names it. Files without front matter apply always.
