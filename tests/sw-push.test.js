'use strict';
// The service worker's push handler (public/sw.js), run against a fake worker scope. A push flagged `quiet` (a move in a
// Wordcross round) is shown as usual, except when a visible window of the app is already on that very game: then the
// notification is made silent and taken down again, never skipped (Safari can cancel a subscription whose pushes show
// nothing). Every other push is shown exactly as before.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { suite } = require('./helpers');

const t = suite('Service worker push');
const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');

async function run(payload, windows) {
  const shown = [], closed = [], handlers = {};
  const note = (opts) => ({ close: () => closed.push(opts.tag) });
  const self = {
    location: { origin: 'https://example.test' },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting() {}, clients: { claim() {}, matchAll: async () => windows },
    registration: {
      showNotification: async (title, opts) => { shown.push({ title, ...opts }); },
      getNotifications: async ({ tag }) => shown.filter(n => n.tag === tag).map(n => note(n)),
    },
  };
  vm.runInNewContext(source, { self, URL, setTimeout: fn => { fn(); return 0; }, console });
  const waits = [];
  handlers.push({ data: { json: () => payload }, waitUntil: p => waits.push(p) });
  await Promise.all(waits);
  return { shown, closed };
}
const move = { title: 'Your turn in Wordcross', body: 'Sam played CAT.', url: '/b/ward/play/game/g1', tag: 'wordcross-g1', quiet: true };
const win = (url, visibilityState = 'visible') => ({ url: 'https://example.test' + url, visibilityState });

(async () => {
  let r = await run({ title: 'Visit confirmed', body: 'x', url: '/visits', tag: 'booking' }, [win('/visits')]);
  t.ok(r.shown.length === 1 && !r.shown[0].silent && r.closed.length === 0, 'an ordinary push is shown as before, even with the app open on that screen');

  r = await run(move, []);
  t.ok(r.shown.length === 1 && !r.shown[0].silent && r.closed.length === 0 && r.shown[0].data.url === move.url, 'a move with no window of the app open is shown as a normal notification');

  r = await run(move, [win('/b/ward/visits')]);
  t.ok(r.shown.length === 1 && !r.shown[0].silent && r.closed.length === 0, 'a move while the app is open on another screen is still shown normally');

  r = await run(move, [win('/b/ward/play/game/g1', 'hidden')]);
  t.ok(r.shown.length === 1 && !r.shown[0].silent && r.closed.length === 0, 'a move while the game is open in a tab nobody is looking at is still shown normally');

  r = await run(move, [win('/b/ward/visits'), win('/b/ward/play/game/g1')]);
  t.ok(r.shown.length === 1 && r.shown[0].silent === true, 'a move while that game is on screen is shown silently, not skipped');
  t.ok(r.closed.length === 1 && r.closed[0] === 'wordcross-g1', 'and is then taken down again, since the page itself has already said it out loud');

  process.exit(t.done() ? 1 : 0);
})();
