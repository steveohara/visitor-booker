'use strict';
// Copies the face-tracking runtime used for the Talk board's camera gestures into public/vendor, where server.js serves it.
//   npm install && npm run vendor
// What it needs:
//   - @mediapipe/tasks-vision (Apache-2.0, a devDependency): the JavaScript API plus the WebAssembly runtime. Both the
//     SIMD build and the plain build are copied, because the library picks whichever the browser can run.
//   - face_landmarker.task (Apache-2.0, ~3.7 MB), Google's face model, downloaded once. It outputs the blendshape scores
//     (blink, brow raise, smile, tongue out, nose wrinkle, jaw open) that become gestures.
// public/vendor is not committed (see .gitignore); deploy.sh runs this before copying files to the host.
const fs = require('fs');
const path = require('path');

const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const pkg = path.join(__dirname, '..', 'node_modules', '@mediapipe', 'tasks-vision');
const out = path.join(__dirname, '..', 'public', 'vendor', 'mediapipe');

(async () => {
  if (!fs.existsSync(pkg)) { console.error('Run `npm install` first (it provides @mediapipe/tasks-vision).'); process.exit(1); }
  fs.mkdirSync(path.join(out, 'wasm'), { recursive: true });
  const copy = rel => fs.copyFileSync(path.join(pkg, rel), path.join(out, rel));
  copy('vision_bundle.mjs');
  for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'vision_wasm_nosimd_internal.js', 'vision_wasm_nosimd_internal.wasm']) copy('wasm/' + f);
  const model = path.join(out, 'face_landmarker.task');
  if (!fs.existsSync(model)) {
    console.log('Downloading the face model...');
    const r = await fetch(MODEL_URL, { signal: AbortSignal.timeout(120_000) });
    if (!r.ok) throw new Error('model download failed: HTTP ' + r.status);
    fs.writeFileSync(model, Buffer.from(await r.arrayBuffer()));
  }
  fs.writeFileSync(path.join(out, 'README.txt'),
    'MediaPipe Tasks Vision (Apache-2.0, https://github.com/google-ai-edge/mediapipe) and its Face Landmarker model (Apache-2.0).\nCopied here by scripts/vendor.js; do not edit.\n');
  console.log('Face-tracking files are in public/vendor/mediapipe');
})().catch(e => { console.error(e.message); process.exit(1); });
