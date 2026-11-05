'use strict';
// A slider's own value text can read very differently at different settings (for example "1 of 20, very slow" against "8 of
// 20", or "400%/s, needs a fast, vigorous movement" against "0%/s, a gentle movement is enough"). Settings → Gestures, the
// Talk board's menu and the alphabet/Boggle board's menu all share this slider control (see headRows and gestureCard in
// public/index.html). Before this fix, that growing or shrinking text changed how much room the slider got, or flipped
// whether its row fit beside its label, so the slider itself visibly moved as its value changed (worst on an iPad,
// dragging the slider with a finger). The fix reserves a constant box for a slider's value text (CSS, .tk-set .tk-range
// output), so every slider's row stays the same size whatever it currently reads.
// The face model is a stand-in (FACE_STUB in helpers.js); Chrome's fake camera supplies the video.
const { suite, startApp, makeUsers, launch, openAs, wait } = require('./helpers');

const MAP = { blink: 'tap', brow: 'tap', smile: 'none', pucker: 'none', frown: 'none', mouth: 'park' };

// Opens Settings → Gestures with the head pointer already on, at the given mode and viewport.
async function page(browser, S, user, { viewport, mode }) {
  const p = await openAs(browser, S, user, {
    viewport, scale: 1, face: true, path: '/settings/gestures',
    gestures: { on: true, map: MAP }, head: { point: 'on', mode },
  });
  await p.waitForSelector('.gx-card');
  await wait(400);
  return p;
}
// Sets a slider by its aria-label and returns a snapshot of everything whose position or size could have shifted:
// the slider input's own box, the row's height, and the position of whatever sits right after it in the card.
async function setAndMeasure(p, aria, v, afterLabel) {
  return p.evaluate(([aria, v, afterLabel]) => {
    const input = document.querySelector(`input[aria-label="${aria}"]`);
    input.value = v; input.dispatchEvent(new Event('input')); input.dispatchEvent(new Event('change'));
    const row = input.closest('.tk-set');
    const card = document.querySelector('.gx-card');
    const after = afterLabel ? [...document.querySelectorAll('.tk-set > label')].find(l => l.textContent === afterLabel) : null;
    return {
      inputBox: input.getBoundingClientRect().toJSON(),
      rowHeight: Math.round(row.getBoundingClientRect().height),
      afterTop: after ? Math.round(after.getBoundingClientRect().top) : null,
      cardOverflow: card.scrollWidth > card.clientWidth + 1,
      text: row.querySelector('output').textContent,
    };
  }, [aria, v, afterLabel]);
}

(async () => {
  const t = suite('Slider layout stability');
  const S = await startApp({ accounts: true });
  const browser = await launch('chrome', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
  try {
    const users = await makeUsers(S, { sam: 'Sam Okafor' });

    for (const [label, viewport] of [['an iPad-sized screen', { width: 1180, height: 820 }], ['a phone-sized screen', { width: 430, height: 900 }]]) {
      // "Look to steer": the Speed slider's text grows a lot at each end ("1 of 20, very slow" / "20 of 20, very fast").
      const steer = await page(browser, S, users.sam, { viewport, mode: 'steer' });
      const mid = await setAndMeasure(steer, 'How fast the ring travels', 8, 'Still zone');
      const slow = await setAndMeasure(steer, 'How fast the ring travels', 1, 'Still zone');
      const fast = await setAndMeasure(steer, 'How fast the ring travels', 20, 'Still zone');
      t.ok(/^8 of 20$/.test(mid.text) && /very slow/.test(slow.text) && /very fast/.test(fast.text), `on ${label}, the Speed slider's text reads as expected at each level ("${mid.text}", "${slow.text}", "${fast.text}")`);
      t.ok(JSON.stringify(mid.inputBox) === JSON.stringify(slow.inputBox) && JSON.stringify(mid.inputBox) === JSON.stringify(fast.inputBox),
        `on ${label}, the Speed slider itself does not move or resize as its value (and the words next to it) change`);
      t.ok(mid.rowHeight === slow.rowHeight && mid.rowHeight === fast.rowHeight, `on ${label}, the Speed row stays the same height at every level (${mid.rowHeight}px)`);
      t.ok(mid.afterTop === slow.afterTop && mid.afterTop === fast.afterTop, `on ${label}, the Still zone row right after it does not shift up or down`);
      t.ok(!mid.cardOverflow && !slow.cardOverflow && !fast.cardOverflow, `on ${label}, the longest Speed text never overflows the card sideways`);
      await steer.context().close();

      // "Nudge on nod": Minimum movement and Vigour grow a long hint onto the end at the extremes of their range.
      const nudge = await page(browser, S, users.sam, { viewport, mode: 'nudge' });
      const sensAria = 'How far the head must move before it counts as an attempt at a nod: higher needs a bigger movement';
      const vigAria = 'How fast the movement must be to count as a nod: higher needs a faster movement, or Any speed to go by distance alone';
      const lowS = await setAndMeasure(nudge, sensAria, 5, null);
      const lowV = await setAndMeasure(nudge, vigAria, 0, 'Dead time');
      const highS = await setAndMeasure(nudge, sensAria, 200, null);
      const highV = await setAndMeasure(nudge, vigAria, 400, 'Dead time');
      t.ok(/small movements fire it/.test(lowS.text) && /needs a big, deliberate movement/.test(highS.text), `on ${label}, Minimum movement's hint text is the long one at each end ("${lowS.text}" / "${highS.text}")`);
      t.ok(/Any speed/.test(lowV.text) && /needs a fast, vigorous movement/.test(highV.text), `on ${label}, Vigour's hint text is the long one at each end ("${lowV.text}" / "${highV.text}")`);
      t.ok(JSON.stringify(lowS.inputBox) === JSON.stringify(highS.inputBox), `on ${label}, Minimum movement's slider does not move between its shortest and longest hint`);
      t.ok(JSON.stringify(lowV.inputBox) === JSON.stringify(highV.inputBox), `on ${label}, Vigour's slider does not move between its shortest and longest hint`);
      t.ok(lowV.rowHeight === highV.rowHeight, `on ${label}, Vigour's row is the same height at both ends (${lowV.rowHeight}px)`);
      t.ok(lowV.afterTop === highV.afterTop, `on ${label}, Dead time right after it does not shift (longest hint wraps inside Vigour's own box instead)`);
      t.ok(!lowS.cardOverflow && !highS.cardOverflow && !lowV.cardOverflow && !highV.cardOverflow, `on ${label}, the longest Minimum movement and Vigour text never overflows the card sideways`);
      await nudge.context().close();
    }
  } finally {
    await browser.close();
    await S.close();
  }
  process.exit(t.done());
})();
