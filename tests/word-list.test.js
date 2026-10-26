'use strict';
// The word game's lists: the secret words (words/5letter.txt) and the much bigger list of words a player may guess
// (words/5letter-guesses.txt). Ordinary words must never be turned away, people's names and offensive words must never be accepted as
// guesses, and the server must really use the bigger list.
const fs = require('fs');
const path = require('path');
const { suite, startApp, call, makeUsers, asUser, ROOT } = require('./helpers');

const lines = f => fs.readFileSync(path.join(ROOT, 'words', f), 'utf8').split('\n').map(w => w.trim()).filter(w => w && !w.startsWith('#'));

(async () => {
  const t = suite('Word list');
  const answers = lines('5letter.txt'), guesses = lines('5letter-guesses.txt'), notGuesses = new Set(lines('not-guesses.txt'));
  const G = new Set(guesses), A = new Set(answers);
  t.ok(guesses.every(w => /^[a-z]{5}$/.test(w)) && G.size === guesses.length, `the guess list is ${guesses.length} different words of exactly 5 letters, a to z`);
  t.ok(answers.every(w => G.has(w)), `every one of the ${answers.length} secret words can be guessed`);
  t.ok(guesses.length >= 4500, `the guess list is a lot bigger than the secret words (${guesses.length} against ${answers.length})`);

  const simple = 'gated faded dated baked tired loved moved cooks wiped hated mated rated sized caged paged waged toned zoned boned honed taped hoped coped roped aimed aided armed asked based bikes cakes clubs coins crews doors eased edged fixed games hairs jumps kicks lakes lined lists mixed named noted opens paced pairs plays rules sells sizes tunes walls weeks'.split(' ');
  const missing = simple.filter(w => !G.has(w));
  t.ok(!missing.length, 'simple everyday words are accepted, such as gated, faded, dated, baked and tired' + (missing.length ? ' (missing: ' + missing.join(' ') + ')' : ''));

  const names = 'garth gemma jenny logan nancy tammy peter henry jerry kelly jimmy terry perry louis lewis maria molly sonny marge mavis nelly donna ginny silva weber'.split(' ');
  t.ok(!names.some(w => G.has(w)), 'people\'s names that happen to be in the dictionary are not accepted' + (names.some(w => G.has(w)) ? ': ' + names.filter(w => G.has(w)).join(' ') : ''));
  t.ok([...notGuesses].filter(w => /^[a-z]{5}$/.test(w)).every(w => !G.has(w) || A.has(w)), 'nothing on the not-guesses list is accepted (unless it is already a secret word)');
  const rude = /fuck|shit|cunt|nigg|bitch|whore|slut|wank|twat|bastard|asshole|motherf|goddam|^dick|^cock(s|er)?$|^pussy|^fag|^piss|^spic|^kike|^chink|^wop|^coon|^paki|^dildo|^penis|^vulva|^negro|^honky|^dagos|^gooks|^darky|^sambo/;
  t.ok(!guesses.filter(w => !A.has(w)).some(w => rude.test(w)), 'no slurs or vulgar words have been added');
  t.ok(!guesses.some(w => /\u2014/.test(w)) && !['gonna', 'gotta', 'wanna', 'dunno', 'innit'].some(w => G.has(w)), 'and no spoken fragments such as gonna or innit');

  // on the server: the bigger list is what guesses are checked against
  const S = await startApp({ accounts: true });
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });
    const as = asUser(users.sam);
    const g = (await call(S, '/api/game/create', { invited: [], minutes: 5 }, as)).j;
    let truth; await S.patchDb(d => { truth = d.games.find(x => x.id === g.id).word; });
    t.ok(A.has(truth), `the secret word is always one of the everyday words (${truth})`);
    await S.patchDb(d => { d.games.find(x => x.id === g.id).word = 'crane'; });
    const guess = w => call(S, '/api/game/guess', { id: g.id, word: w }, as);
    let r = await guess('gated');
    t.ok(r.ok && r.j.players[users.sam.id].guesses.length === 1, 'the server accepts "gated"');
    r = await guess('faded');
    t.ok(r.ok && r.j.players[users.sam.id].guesses.length === 2, 'and "faded"');
    r = await guess('nancy');
    t.ok(r.status === 400 && /word list/.test(r.j.error), 'but not a name such as "nancy": ' + r.j.error);
    r = await guess('zzzzz');
    t.ok(r.status === 400 && /word list/.test(r.j.error), 'or letters that are not a word');
    r = await guess('crane');
    t.ok(r.ok && r.j.players[users.sam.id].won === true, 'and the secret word itself is still accepted');
  } catch (e) { console.error(e); t.ok(false, 'unexpected error: ' + e.message); }
  finally { await S.close(); }
  process.exit(t.done() ? 1 : 0);
})();
