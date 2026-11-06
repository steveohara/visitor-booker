# Head tracking and face gestures: how it works

This is the engineering write-up for the camera-based face gestures and head pointer described to visitors in
[`help/src/content/docs/face-gestures.mdx`](../help/src/content/docs/face-gestures.mdx). That page tells a carer or
patient how to turn it on and tune it. This page is for anyone changing the code: what runs where, why it is built
this way, how reliable it actually is, and what else is worth trying.

The feature belongs to the whole app on a device, not to one board or game (see `product.md`). It is read from
`localStorage` and applied in `public/index.html`; nothing about it is sent to the server.

## What it is for

Someone on the Talk board, or playing a game, may not be able to reach the screen: a blink, a smile or a small head
turn stands in for a tap or a key. It needs no extra hardware beyond the device's own front camera.

## The pieces

| Piece | What it does | Where |
|---|---|---|
| Camera | Supplies video frames | `navigator.mediaDevices.getUserMedia` |
| Face model | Turns a frame into 52 expression scores and a set of face landmarks | MediaPipe Tasks Vision, `FaceLandmarker` |
| Gesture engine | Turns expression scores into a fired gesture (hold time, re-arm, "only the strongest wins") | `makeGestureEngine` in `public/index.html` |
| Head pose | Turns three landmarks into a left/right, up/down offset from the middle | `headPose` / `headFeed` |
| Head pointer | Moves a ring on screen from that offset, three ways (steer, follow, nudge) | `headTick`, `headNudgeTick` |
| Flick | Extra travel for a quick look, in Follows your head | `headFlickTick` |
| Dwell click | Presses whatever the ring is resting on, once it has stayed still for a configurable time | `headDwellTick` |
| Action dispatch | Turns a fired gesture into a key press, a tap, Back/Forward, scroll, or a board's own action | `gxAct`, `gxKey`, `gxScroll` |

### The model: MediaPipe Face Landmarker

The app uses Google's [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) library
(`@mediapipe/tasks-vision`, pinned at `1.1.1` in `package.json`, Apache-2.0) and its bundled `face_landmarker.task`
model (float16, ~3.7 MB, also Apache-2.0). `npm run vendor` (`scripts/vendor.js`) copies the JavaScript bundle, both
WebAssembly builds (SIMD and plain, so whichever the browser supports is used) and downloads the model once into
`public/vendor/mediapipe`, which is git-ignored and served by `server.js`. `deploy.sh` runs `npm run vendor` before
copying files to the host, so the files exist in production without being committed.

One call, `FaceLandmarker.detectForVideo(videoElement, timestamp)`, returns two things from the same pass over the
picture:

- **Blendshapes**: 52 named scores from 0 to 1 (`eyeBlinkLeft`, `browInnerUp`, `mouthSmileLeft`, `jawOpen`, and so
  on), one per facial action unit the model was trained on.
- **Landmarks**: around 480 points in the picture, in normalised 0 to 1 coordinates. Only three are used (see below).

The model tries a GPU delegate first and falls back to CPU (`make('GPU')` then `make('CPU')` in `camStart`), so it
runs on whatever the device offers.

### One model pass, two uses

Gestures and the head pointer are not two features bolted together: they read the same `detectForVideo` result.
`camLoop` calls it once per frame that is due, then hands the blendshapes to the gesture engine and the landmarks to
`headFeed`. Adding a second detector, or a second pass over the same picture, would double the cost for no benefit
(see `tech.md`'s "one model pass per frame" rule). This is why the code is structured as one loop (`camLoop`)
feeding two consumers rather than two independent loops.

### Gestures: from blendshape score to a fired action

`GEST` in `public/index.html` maps each gesture to a small formula over the raw blendshapes:

```
blink:  min(eyeBlinkLeft, eyeBlinkRight)        (both eyes, not a wink)
brow:   max(browInnerUp, avg(browOuterUpLeft, browOuterUpRight))
smile:  avg(mouthSmileLeft, mouthSmileRight)
pucker: mouthPucker
frown:  avg(browDownLeft, browDownRight), but 0 while smiling ≥ 0.3
mouth:  jawOpen
```

The frown rule exists because a broad smile measurably squints the eyes, and the model reads that as pulled-down
brows (0.84 on a test photo of a smile); without the override, smiling would misfire as frowning.

`makeGestureEngine` then applies, per gesture, per video frame:

1. **Threshold** (`cfg.thr[g]`, 0.1 to 0.95, a per-gesture setting): the score must be at or above this to count at
   all.
2. **Hold time** (`cfg.hold`, 150 ms to 2000 ms, one setting for all gestures, 450 ms to begin with): the score must
   stay above threshold continuously for this long. A natural blink is roughly 150 ms; this is long enough to ignore
   one but short enough not to feel slow.
3. **Only the strongest gesture leads.** Among gestures currently above their threshold and not already mid-cooldown,
   the one with the highest score ÷ threshold ratio is the only one whose hold timer runs. This stops a gesture that
   also moves a neighbouring muscle (smiling lifts the brows a little) from firing twice.
4. **Re-arm after relaxing** (`GX_REARM = 0.85`): once fired, a gesture cannot fire again until its score has dropped
   below 85% of its threshold and stayed there for 150 ms. The 85% figure (rather than a stricter "back to zero") was
   chosen because many faces rest with raised brows already at 0.3 to 0.4 against a 0.5 threshold; requiring a full
   reset meant the gesture fired once and then never again.

A fired gesture calls `camFire(g)`, which looks up the gesture's current action (`gxEffectiveAction`, which checks
for a per-screen override first) and dispatches it through `gxAct`.

### Head pointer: from landmarks to a moving ring

Three landmarks drive the head pointer: the nose tip (index 1) and the left/right edges of the face at eye level
(indices 234 and 454). `headPose` computes:

- the face width (distance between the two edge points), used to make the offset scale-invariant, so moving nearer
  or further from the camera does not move the ring;
- the roll (how much the line between the two edge points is tilted), used to rotate the nose's offset back to
  horizontal/vertical before measuring it, so a tilted head does not read as a turn;
- `u`, `v`: the nose's horizontal and vertical offset from the midpoint of the two edge points, as a share of face
  width, with tilt removed.

The first `HEAD_CAL_FRAMES` (8) good readings after turning the pointer on are averaged into a calibrated middle
(`HEAD.u0`, `HEAD.v0`): "look straight ahead for a moment" in the Help page. Everything after that is measured
relative to this middle, scaled by `HEAD_REACH` (a 0.12 share of face width counts as a full left/right turn, 0.10
for up/down, roughly a 20 degree turn), and smoothed with a time-based exponential filter (half the way to a new
reading in about 33 ms, scaled by how long it has actually been since the last frame, so the feel does not change
between 15 and 30 looks a second).

Three ways of turning that smoothed offset into ring movement:

- **Look to steer** (default): the offset is treated like a joystick. Outside a dead zone (`headStill`), the ring
  moves at a speed set by `headSpeedPx(headSpeed())`, from 15 to 600 pixels/second across 20 levels (each step about
  20% faster than the last), scaled down near the dead zone edge for fine aiming.
- **Follows your head**: the ring's target position is the offset scaled by `headGain` and mapped directly to screen
  coordinates; the ring eases toward that target (a faster ease the further away it is). See "Flick" below for the
  extra travel a quick look can add on top of this.
- **Nudge on nod**: the ring does not glide. Nudge mode has four separate tunables, because a nod is a quick,
  deliberate movement followed by a slower, unintentional drift back toward the middle, and the two must not be
  judged by the same rule:
  - **Minimum movement** (`headNudgeSens`, 5 to 200% of a full reach, default 20%): how far the offset must move
    from a slowly-adapting resting point (`HEAD.base`, a ~2 second time constant) before it counts as an attempt
    at a nod at all. A higher number needs a bigger movement.
  - **Vigour** (`headNudgeVigour`, 0 to 400%/s, default 60%/s): how fast that movement has to be (in the same
    units per second, tracked as `HEAD.vel`, a 60ms-smoothed look-to-look speed) to count as a nod rather than the
    slower return drift that follows one. A higher number needs a faster movement. Set to 0 to accept any speed
    and judge by distance alone.
  - **Dead time** (`headNudgeDead`, 0 to 2000ms, default 600ms): how long nothing is read at all right after a
    nod fires, covering the return trip so the exact moment the head settles back never needs to be caught. A
    higher number waits longer.
  - The same **Minimum movement** also still gates `HEAD.base` itself: the resting point only tracks the head while
    it is within that distance of where it currently sits, so a held-but-too-small nod cannot drag it over.
  - Each setting's displayed value names which end is which (for example "needs a big, deliberate movement" or "a
    gentle movement is enough"), because a higher number is not obviously stricter or looser from the figure alone.

  `headNudgeTick` only acts while `HEAD.armed`; `headFeed` re-arms it once the dead time since the last fire has
  passed. If the head's real resting place has drifted further than Minimum movement allows and the dead time
  keeps expiring without a successful return (a genuine drift over a visit, not a nod-and-settle), a 2.5 second
  backstop (`HEAD_STUCK_MS`) lets the base jump straight to wherever the head has been steadily sitting, so the
  gate can never lock up for good even if the head never comes back near where it started.

  Once armed and past both thresholds, the dominant direction (up/down/left/right) is read off, and
  `headNudgeNearest` finds a target that way: scored by how far along that direction it is plus a heavy penalty
  (×4) for how far it sits off that straight line, rather than by raw straight-line distance. A sideways nod is
  rarely made in a single plane, so without this, a target that is diagonally placed but slightly nearer overall
  could win over one that is genuinely in line, making a sideways nod look like it moved the ring diagonally. Left/right
  nudges are suppressed while the head is clearly tilted from its own resting roll, because tilting shifts the nose
  sideways too (the nose is not on the neck's rotation axis) and can look like a turn.

Whatever is currently under the ring (`headHit`, via `document.elementFromPoint`) gets a highlight outline. A
gesture set to **Tap** calls `gxPress` on it. Buttons with a `danger` class (delete/destructive actions) are
excluded from `HEAD_PRESS` targets outright, so a stray gesture cannot trigger one (see `safety-and-data.md`'s
destructive-action pattern: the head pointer's exclusion is the first line of defence for those, on top of the
sheet-and-typed-confirmation pattern those actions already use).

### Flick: extra travel for a quick look, in Follows your head

Follows your head maps head offset directly to screen position, which has a well-known trade-off: a gain low
enough to keep the middle of the screen calm often cannot reach the edges without an uncomfortable turn, and
raising gain to reach the edges makes the middle twitchy. Most dedicated head-mice (Apple's own Head Pointer,
Origin Instruments' HeadMouse Extreme) avoid this by using rate control instead, which is what Look to steer
already is; Flick is a lighter-touch option for people who prefer the more direct feel of Follows your head, based
on **pointer ballistics** (the velocity-dependent acceleration curve behind Windows' and X11's own mouse pointer
acceleration, and behind Apple's Head Pointer, which moves "faster the farther you turn your face... or the faster
you move your head", not from position alone). Unlike most mouse ballistics, which integrate relative deltas and
so naturally persist, Follows your head is an absolute mapping: multiplying the existing position mapping by a
velocity-dependent factor would not actually help, because the moment the head stops moving the multiplier (and
so the extra distance) would vanish immediately, right when the person most wants the ring to have arrived. Flick
is instead a small, separate rate-control supplement layered on top of the position mapping (close in spirit to
the CHI "RubberEdge" technique's hybrid of position and rate control, though triggered by speed here rather than
by nearing the edge of the controller's own range), so the extra distance it adds **persists** for a little while
after the head stops, rather than snapping back the instant it does:

- `headFeed` tracks `HEAD.flickVel` only in follow mode (`o`'s own speed, smoothed the same way as Nudge on nod's
  `HEAD.vel` but kept entirely separate, so a change to one can never affect the other).
- `headFlickTick`, run from `headTick`'s follow branch before computing the position-mapped target, grows
  `HEAD.flick` (an extra pixel offset, in the current direction of movement) at a rate (`HEAD.flickRate`) scaled
  by `headFlick()` (`vheadflick`, 0 to 200%, default 0/off) and by `headGain`, whenever `HEAD.flickVel`'s magnitude
  is above `HEAD_FLICK_MIN`, and always decays `HEAD.flick` back toward zero over `HEAD_FLICK_DECAY` (0.4 s)
  regardless, so a look that settles below `HEAD_FLICK_MIN` stops growing it but the already-grown extra distance
  bleeds away gradually rather than vanishing at once. `HEAD.flick` is simply added to the ordinary `tx`/`ty`
  target before the existing easing runs, so it moves exactly as smoothly as the rest of the ring's travel.
- `HEAD.flickRate` (the push actually applied) is itself eased toward whatever `HEAD.flickVel` currently says,
  over `HEAD_FLICK_SMOOTH` (0.12 s), rather than jumping straight to match it. `HEAD.flickVel` only gets a new
  reading once per camera look (15 to 30 times a second), and a single frame-to-frame delta is a noisy thing to
  measure a speed from on its own; feeding that straight into how fast `HEAD.flick` grew made the ring's extra
  travel feel lumpy, each new look's reading landing as a small jolt rather than a continued motion. Easing the
  *push* over a few looks' worth of time (separately from, and much shorter than, `HEAD_FLICK_DECAY`'s own longer
  lingering of the already-grown distance) fixed that without making Flick noticeably slower to respond to an
  actually fast look.
- Capped to `HEAD_FLICK_CAP` of the screen's shorter half, at 100% strength, regardless of how fast or how long a
  look has been moving, so a tracking glitch (the face lost and reacquired, a sudden pose jump) can never read as
  a huge, disorienting flick.
- `HEAD_FLICK_RATE`, `HEAD_FLICK_MIN`, `HEAD_FLICK_SMOOTH` and `HEAD_FLICK_DECAY` are starting points tuned only
  against the stand-in face model in `tests/head-pointer.test.js` (see that file's own Flick section), not a real
  person; they are likely to need adjusting once someone actually tries this.

### Dwell click: pressing without a gesture

`headDwellTick`, run from `headTick` right after `headDraw` on every screen refresh (so it always sees the current
`HEAD.hot`), lets the ring press by itself, with no gesture mapped to Tap at all:

- A single mutable anchor, `HEAD.dwell = { k, x0, y0, at, fired }`, tracks the one target currently being dwelled on:
  `k` is the element (`HEAD.hot`), `x0`/`y0` is the ring position when the anchor was last taken, `at` is when, and
  `fired` is whether it has already pressed for this anchor.
- Every tick, if there is no anchor yet, the hot element has changed, or the ring has moved more than
  `headDwellDist()` (10 to 80 pixels, default 30) from `x0`/`y0`, a fresh anchor is taken at the current position and
  time, with `fired: false`. Otherwise the existing anchor stands.
- `frac = (now - at) / headDwellTime()` (clamped to 1) is how far through the dwell time (300ms to 3000ms, default
  800ms) the current anchor is. It is written to the ring's own `--dwell` CSS custom property every tick
  (`headDwellDraw`), which the `.hp-cursor` background (a `conic-gradient`) uses to fill like a pie chart, so the
  person watching it can see a press about to happen and look away to cancel it.
- Once `frac` reaches 1 and the anchor has not already fired, `fired` is set and `gxPress(k)` is called exactly
  once; a brief `.fired` class flashes the ring's outline. Because `fired` only resets when the anchor itself is
  replaced (a real move or a different element), a press can never repeat while the ring simply keeps resting in
  the same place, however much longer the dwell time has run out by.
- It bails out (and clears any anchor, via `headDwellReset`) while the head pointer is off, suspended (`headTick`'s
  own waiting/lost/parked states), hidden (a scanning board), or there is nothing under the ring at all, so it can
  never fire on a board that chooses its own highlighted item or while nothing could be legitimately pressed.
- It shares `headHit`'s exclusions (destructive `.danger` buttons are never `HEAD.hot` in the first place) and
  `gxPress` itself, so a dwell press behaves exactly like a gesture's Tap press to every handler on the page: the
  same focus-then-click rule for text fields, the same thing.
- Settings (`headRows`) hides the "No gesture is set to Tap" warning while Dwell click is on, since nothing needs to
  be mapped to Tap at all in that case; it still warns if Dwell click is off and nothing presses.

### Frame scheduling and the CPU budget

The model is expensive: each `detectForVideo` call costs roughly 10 to 15 ms of page time and a similar amount of
GPU time (measured on a desktop with the real model). `camLoop` schedules *looks*, not frames:

- `requestVideoFrameCallback` (supported by Safari, so it works on iPad) fires once per actual new camera frame, so
  a frame is never processed twice; `requestAnimationFrame` is the fallback where that API is missing.
- `CAM.due` is a wall-clock time, not a frame count, so the achieved rate is correct whatever frame rate the camera
  actually delivers (a 20 fps camera still gives 15 looks/second, not 10).
- The target rate (`camRate()`) is 15/second normally, 30/second when the head pointer is in "follow" mode on
  Automatic speed, or whatever Settings → Gestures → Tracking speed asks for (Lighter = always 15, Smoother = always
  30).
- While no face has been seen for 1.5 seconds (`CAM_NOFACE_MS`), the rate drops to 4/second (`CAM_RATE_IDLE`),
  enough to notice someone sitting down without burning battery while the chair is empty.
- If the rolling average cost per look exceeds 14 ms (`CAM_HEAVY_MS`), the rate is held to 15/second even if 30 was
  requested, so a slow device degrades the look rate rather than the frame rate or the UI.
- The ring itself is redrawn every screen refresh (`headTick`, via `requestAnimationFrame`), independent of the look
  rate, so it still moves smoothly between looks.

Decorative animation (the aurora backdrop, header glow, pulsing free-slot dot) is switched off while the camera
preference is on (`gxStill()`, driven by the saved setting, not by whether the camera is running this instant), per
the "no endless decorative animation" rule in `tech.md`, because those redraws compete with the camera loop for the
same frame budget.

### Dispatch: gesture to action

`gxAct` turns a fired gesture's configured action into the real effect:

- **Tap**: presses whatever is under the head pointer's ring if the head pointer is on, otherwise whatever is under
  the last known pointer position (mouse, or the device's own accessibility pointer such as Dwell Control), via
  `gxPress`.
- **Enter / Space / Escape**: a synthetic `KeyboardEvent` dispatched to the focused text field if there is
  one, else to `document.body` (`gxKey`), so each screen's existing keyboard handling does the right thing (Enter
  speaks the Talk board's sentence; in a text field, the browser's own editing behaviour is replicated manually
  because a synthetic key event does not trigger it).
- **Delete** (`gxDeleteKey`): presses the board's own visible Delete key (`[data-act="back"]` on the Talk board,
  `[data-act="delete"]` on the word game, Boggle and Annagram) exactly as a Tap on it would, via the same `click()`
  a real tap on it would receive, so it gets that key's own press flash, sound and haptic (`press()`) instead of a
  silent `keydown` the board quietly acts on behind the scenes. Falls back to the plain `gxKey('Backspace')` path
  when there is no such key on screen at all, such as deleting a letter typed into a text field in Settings.
- **Back / Forward**: `history.back()` / `history.forward()`, so it respects the app's own routing rules (a board's
  Back takes two presses, per `tech.md`'s "every screen has an address" rule).
- **Scroll up / down**: scrolls whatever is under the pointer (or the screen's middle) by 60% of its height.
- **Park or move the head pointer**: toggles `HEAD.parked`; while parked nothing is outlined and Tap presses nothing,
  so the person can look away, rest, or talk to someone without triggering a press.
- A board can override one gesture's action with its own (`GX_SCREEN_FIRE`: "say the sentence", "clear the word"),
  calling the exact same function its own button would, so the override behaves identically to a manual press.

A key gesture is never sent to a currently-focused `<button>` (`gxKey`'s check for `tagName === 'BUTTON'`), so a
gesture can't press something that merely happens to hold keyboard focus without being looked at.

## How reliable this actually is

This section is deliberately plain about what is confirmed and what is not, because the Help page's own asides
already flag this and it matters for anyone relying on it.

**What has been measured:**

- CPU cost scales with looks per second, not frames per second: on a desktop with the real model, roughly 30% of one
  processor core at 30 looks/second, 18% at 15, under 10% at 4.
- The frown-while-smiling false positive (0.84 on a smiling photo) is measured and the mitigation (ignore frown
  above a smile score of 0.3) is in the gesture formula.
- Tongue-out gives no score at all from this model, and nose-wrinkle always reads 0 even on a clear photo of one.
  Both were offered in an earlier version and could never fire; they were removed rather than left as dead options.
- Pursed lips reliably reads 0.83 to 1.0 against near-zero at rest, which is why it replaced tongue-out as a usable
  gesture.

**What has not been confirmed:**

- None of this has been tried on a real iPad Air with a real person. The head pointer's landmark math was checked
  against a still photograph, not a moving face.
- Whether a real, quick blink is reliably caught at 15 looks/second (as opposed to 30) has not been tried.
- How quickly iPadOS actually releases the camera when Head Tracking or Eye Tracking is turned off (so the app's own
  camera can resume) has only been tested against a stand-in camera on a computer.
- The best per-gesture thresholds, hold time, head pointer speed, and dead zone for a real person with limited
  movement are unknown; the defaults are starting points to be tuned per person, not validated figures.

**Known, structural limits, independent of tuning:**

- Only one process can hold the device's front camera. iPadOS Head Tracking, Eye Tracking, or any other app that
  wants the camera will take it from the browser tab; there is no API to share it. The app detects this (a stopped,
  muted, or silently-stalled video track) and retries every 3 seconds, but cannot pre-empt it.
- The model gives a confidence score per blendshape, not a calibrated probability; "reliable" in this feature means
  "distinguishable from rest, with margin, for one person's face", established per person by watching the live
  meter in Settings, not inferred from the model's own output.
- Lighting, glasses, facial hair, and skin tone all affect face-landmark model accuracy in ways this feature does
  not compensate for; see the general research literature below.
- A browser tab can only use a frame when it has actually been delivered and the model has returned in time: a
  background tab, a backgrounded app, or a device under heavy load will all degrade the look rate before anything
  else does.

## What a user (or carer) can do to get more reliable results

This expands on the tuning guidance already in the Help page, from the gesture-engine mechanics above:

1. **Light the face evenly, from the front.** The model works from contrast in the picture; strong backlight (a
   window behind the person) silhouettes the face and starves every blendshape score.
2. **Keep the camera roughly level with the face**, 30 to 60 cm away, without a sharply upward or downward angle. The
   calibration step ("look straight ahead for a moment") assumes the resting head position is close to looking
   directly at the camera.
3. **Pick the most separable gesture for that person**, not the most convenient one. Watch the live meter in
   Settings → Gestures while the person tries each gesture at rest and deliberately: the gap between the resting
   score and the deliberate score is what matters, not the absolute number. A gesture that rests near its own
   threshold will misfire; one that barely reaches threshold when meant will under-fire.
4. **Lower the threshold for a gesture that is hard to trigger**, raise it for one that fires by accident, one step
   at a time, re-testing after each change.
5. **Raise the hold time** if gestures fire on involuntary movements (a blink, a reflex); lower it if deliberate
   gestures feel slow to register. 450 ms is a starting point, not a fixed value.
6. **Avoid combining gestures that share muscles.** Smiling and brow-raising both move the eye region on some faces;
   if two gestures the person actually needs both read high together, assign only one of them an action and leave
   the other on "Do nothing", rather than fighting the "strongest wins" rule.
7. **For the head pointer, re-centre after any change in position** ("Set the middle now"): after the device is
   moved, the chair is adjusted, or the person's resting posture drifts over the course of a visit.
8. **Try "Nudge on nod" before assuming head pointing won't work.** It needs a single clear, discrete movement
   rather than sustained aim-and-hold, which is easier for someone with limited or fatiguing neck control than
   "Look to steer" or "Follows your head".
9. **Use Settings → Gestures → Tracking speed → Smoother only if the ring visibly lags.** Smoother roughly doubles
   battery and processor use for a device that may already be running close to its limit; most people do not need
   it at 15 looks/second.
10. **If gestures or the pointer stop working mid-visit, check for "Camera in use elsewhere" first** before assuming
    a tuning problem. iPadOS Head Tracking or Eye Tracking being switched on elsewhere on the device is the single
    most common cause, and no amount of threshold tuning fixes it.

## Areas for further research

These are directions worth investigating, not commitments; any of them would be a larger change than the current
feature and should go through the normal steering/requirements process (`workflow.md`) before being built.

- **On-device calibration against the actual board layout.** The head pointer currently calibrates to "look
  straight ahead"; a short, built-in calibration routine that asks the person to look at a few real on-screen
  targets (as `WebGazer.js`'s self-calibration approach does for webcam gaze estimation, training a mapping between
  eye features and screen position from real interactions rather than a single straight-ahead sample) could improve
  accuracy for people whose natural resting head position is not centred on the camera.
- **A genuine eye-gaze mode, not just head pose.** Head pose is a workable, low-cost proxy for pointing, but true
  gaze estimation (where the eyes are looking, not just where the head points) would help someone with very limited
  head movement but working eye control. Research-grade open approaches exist (WebGazer.js; newer webcam gaze
  libraries such as EyeGestures and GazeFollower), but published accuracy for webcam-based gaze sits in the single
  degrees at best, with fixation-cluster spread and timing jitter that differ from lab eye trackers in ways a 2024
  arXiv capture-clock study specifically called out as often mismeasured. Any such mode would need its own
  accuracy testing against this app's actual key sizes before being offered as more than experimental, and would
  add a second, heavier model (face mesh plus eye-region regression) rather than reusing the existing one.
- **Per-device auto-tuning of thresholds.** Rather than asking a carer to manually move each slider, the engine
  could watch a short settling period after the camera starts and suggest starting thresholds and hold times from
  the observed at-rest noise floor for that face, that lighting, that day.
- **Better handling of facial hair, glasses glare, and skin tone variation.** This is a known, published limitation
  of webcam-based face and gaze models generally (for example, documented face-detector accuracy gaps by skin tone
  and the presence of a beard or glasses in work built on top of WebGazer). The app currently does nothing to detect
  or compensate for this; at minimum, the Settings page could warn when the model's own face-detection confidence is
  persistently low, rather than only showing "Face not seen".
- **A worker thread for the model pass**, if a real iPad Air shows visible stutter during a look. `tech.md` already
  notes this does not reduce the cost, only moves it off the main thread, so it is worth doing only once stutter is
  actually observed on target hardware, not pre-emptively.
- **Session-level reliability metrics.** Logging (locally, never to the server, consistent with "everything stays
  on the device") how often each gesture fires versus how often its score crosses threshold without reaching hold
  time, so a carer could see which gesture is close-but-unreliable for a given person over a real session, rather
  than only watching the live meter during setup.

## Third-party devices, if the device's own camera is not working out

The app is built around the device's own front camera and needs none of these; they are alternatives for someone
whose face movements, lighting, or mounting make the built-in camera approach unreliable enough that dedicated
hardware is worth the cost and complexity. None of these integrate with this app directly: they generally work by
taking over mouse/pointer and keyboard input at the operating-system level, so the app sees ordinary taps and key
presses, the same as a finger or Switch Control, through the "Tap", key, and scroll actions this feature already
defines.

- **Dedicated eye-tracking hardware** (for example [Tobii Dynavox's PCEye](https://uk.tobiidynavox.com/products/pceye)
  range): an infrared camera bar below the screen, built specifically for eye gaze rather than head pose, used with
  Windows and software such as [Smartbox Grid 3](https://www.inclusive.com/products/grid-3-from-smartbox). This is
  the established clinical-grade alternative when webcam-based head tracking isn't accurate enough; it needs
  dedicated hardware and is Windows-only, so it would sit alongside this app rather than inside it, driving the
  iPad or a Windows device's pointer directly.
- **Software head-mouse products using an ordinary webcam** (for example
  [Smyle Mouse](https://smylemouse.com/)): similar in spirit to this app's head pointer (head motion plus a facial
  gesture such as a smile presses), but running as a standalone Windows/Mac application that controls the whole
  operating system's pointer, not just this app's. Worth considering as a fallback for someone who needs this kind
  of control everywhere on a device, not only in the browser.
- **iPadOS's own Head Tracking and Eye Tracking** (Settings → Accessibility): already covered in the Help page as
  the main alternative on the same hardware. Because only one consumer can hold the front camera at a time, these
  and this app's camera gestures are mutually exclusive on the same device at the same moment; the app detects and
  waits for the camera rather than fighting for it.
- **Switch access hardware** (for example a sip-and-puff switch, a large mechanical button, or a dedicated switch
  interface box): not camera-based at all, but worth mentioning because the app's existing Switch Control and
  scanning support (see `product.md`) is often the more reliable fallback for someone whose face movements are too
  inconsistent for threshold-based detection, regardless of camera quality.

Any of these would be used instead of, not alongside, this app's own camera feature on the same device, because of
the single-camera-consumer limit and because most of them replace system-wide pointer/keyboard input rather than
talking to a web page directly.
