# PalmStrike Godot Web candidate
A source-only, browser-first experimental port of PalmStrike, kept isolated
from the current production Three.js game. This branch is not a release and
does not change the existing domain, worker, matchmaking deployment or CI.
No APK, ZIP, compiled game, private assets, user photographs or future library
map are committed here.

## Implemented
- Two-bone IK and 30 finger joints per VRM, local MediaPipe wrist/finger observations,
  kick/punch/guard/Chi and first/third-person practice controls.
- Existing anonymous room protocol; server selects one of five original arenas
  and remains authoritative for HP, Chi, movement, rounds and spells.
- Two-stage Chi (30 then 15 damage, requires recharge), twin visual orbs and
  deduplicated impact presentation; interpolated fighter position/yaw/animation.
- Auto/Smooth/Cinematic graphics modes preserve arena geometry and both
  fighters, with render-budget hysteresis linked to live detector latency.
- Local-only camera processing; no video or landmark uploads.
- Compressed single-thread WebAssembly (<25 MiB per static file).

## Local development
Use the Godot 4.8 Web export template, Node with the locked Vite/MediaPipe
dependencies and Python 3. The original source used by the port was pinned
to `4a1c5be393e9995f26f146c5bfbe98b3c2f4bf0b` from this repository.
The camera source is the tested local adaptation of that revision, with
its dependency lock. To open the Godot project without private resources:
```sh
godot --path . --editor
godot --path . -- --duel-practice
```
This uses simple developer placeholders, not the original VRMs. Keyboard
practice: J punch, K kick, B guard, L Chi, V view, WASD movement.

For the full browser candidate, provide authorized local asset copies:
```text
local-assets/
  space-suit.vrm
  arenas/
    mountain_dojo.glb
    sky_shrine.glb
    dark_arena.glb
    amber_aqueduct.glb
    frostbell_monastery.glb
  hand-ai/0.10.35/hand_landmarker.task
```
The GLB cooker in verification/arenas derives these from the original
pinned Three.js arena builders. Use a separate checkout, install
Three 0.186.1, three-mesh-bvh 0.9.18 and Vite 8.3.0, copy
export-original-arena.ts into src/export.ts, serve an HTML page importing
that module and run cook.cjs with a Playwright Chromium executable,
OUT set to a local directory, and Vite listening on port 4194.
Original floor PBR textures must be present. The expected digest and
size manifest are checked at build and runtime. Regenerations that differ
must be reviewed and the two manifests updated together. Obtain the
original versioned hand model through the existing project's asset setup.
No redistribution rights for the VRM or third-party texture assets are
asserted by this branch; use only authorized copies in local testing.

```sh
bash build-web.sh /path/to/local-assets /path/to/new-output
python web/serve-compressed.py /path/to/new-output --port 4192
```
Open http://127.0.0.1:4192. Enable camera intentionally. Online matchmaking
requires the original Worker on the same origin, plus all five digest-
checked arenas. The local static server is only for practice. The draft
wasm-static-worker.mjs serves gzip for the engine but is not deployed;
integrate it with the original RoomHub route before a release.

## Checks
```sh
node bridge.test.mjs
node pose-bridge.test.mjs
node motion-bridge.test.mjs
node verification/online/chi-adapter.test.mjs
godot --headless --path . --fixed-fps 60 -- --duel-test
godot --headless --path . --script verification/performance/render-budget-test.gd
godot --headless --path . --fixed-fps 60 --script verification/online/chi-rig-test.gd -- --duel-practice
```
Verification results from the private build include two independent
anonymous browser clients on the original Worker in Miniflare, exact 30/15
Chi server damage and third-cast rejection, all five arenas rendered in
Chromium, real MediaPipe inference with photo-fed simulated camera, and
Amber Aqueduct software rendering 156→75 draw calls with Smooth (restored
exactly in Cinematic). The camera fixture produced 82 solved poses, two kicks
(100→83→66 opponent HP), movement and loss-of-tracking stop. These tests are
not a physical-camera test, actual phone FPS, production hosting validation
or a claim of release clearance. Review rights and real-device behavior
before making the Godot candidate public as a playable release.
