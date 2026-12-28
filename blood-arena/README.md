# PalmStrike: Crimson Court — Blood experiment

An original, deliberately small, offline spell-duel preview, not a replacement
for PalmStrike's existing Three.js/VRM game. The visual direction is inspired by
the broad dark-fantasy concepts of resource-driven magic, wards and recovery,
not Diablo names, characters, assets, dialogue, or copied skill specifications.

## Play

Download `web/PalmStrike-Crimson-Court.html`, then open the saved HTML in a
desktop browser. No server, camera, network, account, or paid API is required.
The 3-second countdown leads to a one-player duel; use the four buttons or 1–4.
Ember Palm replenishes essence, Scarlet Halo spends it for damage, Veil of Ash
reduces the incoming rival pulse, and Wraith Bloom trades essence for damage
and recovery. The rival's pulse is telegraphed. New duel resets everything.

The SVG scene and responsive controls are original, with distinct cast effects.
All rules, including countdown, rival behavior, health, essence, cooldowns and
outcomes, are written in Blood. The generated WebAssembly module is 4.6 KiB,
with no imports; HTML/CSS/JS handle browser input, animation and rendering only.
This is not a claim that all of PalmStrike is rewritten in Blood.

## Rebuild locally

Use the pinned [Blood 0.0.25 release](https://github.com/anomalyco/blood/releases/tag/v0.0.25)
with Clang 16+ and wasm-ld (verified on Debian Clang/LLD 19.1.7). Blood's official
release notes describe it as pre-alpha; keep the experimental module isolated,
do not replace the production game, and do not use its unaudited crypto/TLS.
Rattle's official [research preview](https://github.com/anthropics/rattle)
is not the chosen web runtime.

From this directory:

```sh
blood --version # 0.0.25
blood test
blood check
blood lint
blood build blood_arena --target wasm32-unknown-unknown --emit cdylib --release -o web/arena.wasm
node make-preview.mjs
node --test web/arena.test.mjs web/host.test.mjs
```

The HTML embeds that exact WASM module, not a JavaScript rules replica. The
repository's original app, models, camera and multiplayer paths are unchanged.

## Verification

- 5 native Blood tests, type and ownership check passed; lint notes intentional
  96-byte copy state (advice, no errors).
- 5 WASM tests plus 2 standalone host tests passed. The actual compiled WASM
  is instantiated and exercised in Node; host event/UI logic uses a DOM test
  double, not a real browser. Art SVG rendered and inspected as a static image.
- Actual interactive browser launch could not be verified: local browser binary
  unavailable, and cloud browser could not connect to the local test server.
- This is a first isolated playability and toolchain proof, not a production
  release. Gesture/3D avatars, camera, online modes, animation depth, browser
  compatibility, device performance, accessibility and actual playtesting
  remain to be integrated and verified. Improve the existing 3D experience
  incrementally; do not discard working features or claim a full migration
  before equivalent behavior is tested.
