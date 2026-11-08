'use strict';
// The steering files in .kiro/steering are the source of truth for every coding agent. The other agent files only point to them, so this
// checks the pointers still cover every steering file: AGENTS.md lists and imports each one, CLAUDE.md and GEMINI.md import AGENTS.md,
// opencode.json loads the whole folder, and Copilot's file sends it there. Adding, renaming or removing a steering file fails this until
// AGENTS.md is updated.
const fs = require('fs');
const path = require('path');
const { suite } = require('./helpers');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const exists = f => fs.existsSync(path.join(root, f));

const t = suite('Agent instruction files');
const steering = fs.readdirSync(path.join(root, '.kiro/steering')).filter(f => f.endsWith('.md')).sort();
t.ok(steering.length > 0, `there are steering files (${steering.join(', ')})`);

const files = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', 'opencode.json', '.github/copilot-instructions.md'];
for (const f of files) t.ok(exists(f), `${f} exists`);

const agents = read('AGENTS.md');
// imports: "@path" at the start of a line, outside code (the files keep imports on their own lines)
const imports = text => text.split('\n').map(l => l.trim()).filter(l => /^@\S+$/.test(l)).map(l => path.normalize(l.slice(1)).split(path.sep).join("/"));
const listed = [...agents.matchAll(/`\.kiro\/steering\/([^`]+\.md)`/g)].map(m => m[1]);
const imported = imports(agents).filter(p => p.startsWith('.kiro/steering/')).map(p => path.basename(p));
for (const f of steering) {
  t.ok(listed.includes(f), `AGENTS.md lists .kiro/steering/${f}`);
  t.ok(imported.includes(f), `AGENTS.md imports .kiro/steering/${f}`);
}
for (const f of new Set([...listed, ...imported])) t.ok(steering.includes(f), `everything AGENTS.md names is a real steering file (${f})`);
for (const p of imports(agents)) t.ok(exists(p), `the import ${p} points at a file that exists`);

t.ok(imports(read('CLAUDE.md')).includes('AGENTS.md'), 'CLAUDE.md imports AGENTS.md, so Claude Code loads the steering files');
t.ok(imports(read('GEMINI.md')).includes('AGENTS.md'), 'GEMINI.md imports AGENTS.md, so Gemini CLI loads the steering files');

let oc = null;
try { oc = JSON.parse(read('opencode.json')); } catch (e) { t.ok(false, 'opencode.json is valid JSON: ' + e.message); }
t.ok(oc && Array.isArray(oc.instructions) && oc.instructions.includes('.kiro/steering/*.md'), 'opencode.json loads every file in .kiro/steering');

t.ok(read('.github/copilot-instructions.md').includes('.kiro/steering/'), "Copilot's instructions send it to .kiro/steering");

// the pointers hold no rules of their own and follow the writing style
for (const f of files) {
  const text = read(f);
  t.ok(!text.includes('\u2014') && !/ -- /.test(text), `${f} has no em dash and no " -- "`);
}
for (const f of ['CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md']) t.ok(read(f).split('\n').length < 20, `${f} stays a short pointer, with no rules copied into it`);

process.exit(t.done() ? 1 : 0);
