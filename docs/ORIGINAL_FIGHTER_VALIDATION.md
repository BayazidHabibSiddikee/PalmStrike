# Original armored fighter validation

Ronin Zero and Arcane Shade are generated project-original VRM 1.0 fighters
for the distinct, local release rehearsal. The normal private preview still
uses the four existing higher-detail character files. Their release holds
are not changed. LAN and online backup refs remain separate.

## Rig and visual checks

The automated original-fighter tests load the actual generated GLB through
Three.js GLTFLoader and the real VRMLoaderPlugin (no simulated skeleton). For
both fighters, they exercise all 21 animation states, check all eight limb
segment lengths, and sample 100 skinned vertices per frame. All coordinates
remain finite and vertices actually move. These are CPU geometry checks;
they don't establish perfect armor intersection or physical phone FPS.

The local browser map sweep uses the actual production rehearsal and draws
all five combat arenas with the original pair, including the cinematic
surface shaders and frame-copy effect. The optional camera-free dojo is
used only as a deterministic visual test, not a replacement for anonymous
camera-controlled combat. The browser regression checks the actual HUD
names on every map in rehearsal mode.

## Byte identity and replay

One pinned catalog now supplies both the Character Studio/default fighter
selection and the bundled replay digest map. Before parsing a catalog
download as VRM, the full received buffer must match its expected SHA-256.
Custom user imports retain their existing separate path; they are not
claimed to be a pinned catalog model. An inaccessible digest or wrong bytes
fails closed for a bundled selection, preserving the previously loaded
fighter or the lightweight fallback.

The browser replay regression seeds synthetic keyframes into the actual
IndexedDB replay store (not a filmed or completed real match), then opens
the Replay Vault normally. It checks that:
- a catalog button receiving another valid fighter's bytes is rejected and
  the existing selection survives;
- a replay with the two fighters swapped fetches both recorded identities;
- returning substituted real VRM bytes triggers an identity warning and
  disables clean view;
- correct bytes restore the exact cast, seek and clean view;
- exiting both cases returns to the user's original pair.

Run the production rehearsal locally:

```sh
PALMSTRIKE_HAND_AI_OFFLINE=1 VITE_ARENA_URL=same-origin bun run build:rehearsal
NODE_ENV=production PALMSTRIKE_REHEARSAL=1 PORT=4173 bun server.ts
```

With Playwright available and local server running:

```sh
bun run test:original-replay
PALMSTRIKE_REHEARSAL=1 PALMSTRIKE_FAST_SWEEP=1 PALMSTRIKE_TEST_PROFILE=cinematic node scripts/check-heritage-browser.cjs
```

No paid GPU, API, live deployment, or physical-device performance claim.
