# PalmStrike: character and visual quality pass

This pass targets the existing 3D game, not the separate Crimson Court prototype.
Its original VRM files already exceed the requested 20,000 triangles. A mesh
definition is not a polygon or a draw call: each model has three mesh
definitions, split into 24–29 primitives. Creating thousands of mesh objects or
subdividing existing triangles would add overhead without creating authored
detail. All original geometry, UVs, weights, metadata and assets remain intact.

| Bundled character | Triangles | Mesh definitions | Primitives | Unique position accessor records | Images | Estimated uncompressed RGBA image bytes (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Dress Style | 40,095 | 3 | 28 | 27,808 | 54 | 255.3 |
| Long Hair | 56,099 | 3 | 29 | 39,828 | 53 | 245.3 |
| Retro 26 | 60,400 | 3 | 28 | 42,678 | 52 | 221.3 |
| Space Suit | 39,724 | 3 | 24 | 26,964 | 45 | 210.3 |

The image estimate is calculated from the embedded original PNG/JPEG dimensions
at four bytes per pixel, not measured GPU memory. Some images repeat or may
not be uploaded; actual allocation depends on renderer and usage. The models'
source texture samplers use linear minification without mipmaps. Instead of
increasing geometry unnecessarily:

- Character Studio displays audited triangle counts before downloads, and live
  loaded geometry count separately. Retargeting and original asset metadata are
  preserved.
- Select eligible original color maps for trilinear filtering and bounded
  anisotropic sampling. Deduplicate texture objects by identity, prioritize
  face/skin and hair, skip authored non-linear/custom/compressed/invalid maps.
  Cap estimated additional mip allocation to 24 MiB per desktop avatar and
  8 MiB for constrained devices. Keep original pixels, UVs, alpha, color space,
  shaders and normal-map slots. This is a visual enhancement, not a GPU memory
  reduction claim.
- 2048 shadow maps on non-constrained capable hardware; 1024 otherwise. The
  original arena palettes now have a small periodic albedo/bump detail map
  instead of uniform outer ground, adding no draw calls.
- Hand Combat's existing heavy strike now has a guard-break **virtual kick**
  presentation, with animated knee hinges in the fallback rig and a shared
  pose envelope on the VRM retargeter. The sword, brawl and sorcery moves are
  unchanged; server move IDs, hit rules, damage, timings and networking are
  unchanged. No new camera gesture is claimed. Old replay animations remain
  supported.
- The actual game entry optionally loads a 2.6 KB Blood 0.0.25 WebAssembly
  performance policy with zero imports. It samples 60-frame windows, lowers
  drawing resolution after two sustained slow windows, and recovers after
  four healthy windows, never above the renderer's original pixel ratio. It
  ignores hidden/inactive/XR sessions and invalid frames; loading or engine
  failure keeps the existing rendering path. It does not change simulation
  time, hit logic, or character geometry. It is not a claim of improved FPS
  until measured on real hardware.

## Verification and rebuild

- Bun 1.5.0, frozen lockfile; TypeScript browser/server checks, Vite production
  build, Worker syntax and bundle budgets pass. The exact compiled Blood WASM
  appears in the Vite production entry. No dependency lockfile changes.
- 20 Bun tests: actual GLB geometry and VRM metadata, MToon sampling, budgets,
  compiled WASM hysteresis, renderer fallback/resize behavior, actual embedded
  skeleton hierarchy for all four VRMs playing/recovering the kick pose, and
  deterministic terrain pixels. Skeleton tests reconstruct source nodes and
  bone mappings; they don't decode skins, textures or test GPU output.
- Three Blood native tests, check, lint (zero findings) pass.
- Production health and HTML served when launched with Bun directly. The
  existing tsx startup script was blocked by the environment's IPC socket
  restriction, not verified. Actual browser rendering, VRM skin deformation,
  frame timings, touch/gesture and GPU benchmarks remain to be tested.

Run `bun run test:visual-quality`, `bun run lint`, `bun run build`, and
`bun run check:bundle`. To rebuild the policy, use official Blood 0.0.25
with Clang/wasm-ld (tested 19.1.7), from `blood-render-quality`:

```sh
blood test
blood check
blood lint
blood build render_quality --target wasm32-unknown-unknown --emit cdylib --release -o ../src/game/render-quality.wasm
```

Blood is early pre-alpha; it is an isolated optional policy, not a replacement
for Three.js or an audited/production-ready general game engine. These changes
are a quality foundation, not PUBG-level photorealism. Higher-end scene
materials, original models/animations, real gameplay, and measured quality
on devices are still needed before final release.
