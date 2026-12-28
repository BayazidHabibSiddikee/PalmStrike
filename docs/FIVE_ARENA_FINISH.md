# Five-arena graphics integration

This integration starts from both verified GitHub source branches:
- `feature/sakura-jade-arena-art` at `515df0031cda48312094bb8380562b0943761d47`
- `feature/heritage-duel-arenas` (PR #4) at `24fc80ba4277ef15573ef0681e829ca1805c8018`

Both histories are preserved, including the newest heritage branch browser frame-capture checks, extended here to five maps. No production branch, published site or billing setting is modified. The five combat arenas are Sakura Ridge (Mountain Dojo), Jade Cloud Terrace (Sky Shrine), Obsidian Courtyard (Dark Arena), Amber Aqueduct, and Frostbell Monastery. Training Village remains a sixth tutorial location. All five combat arenas are available on new and migrated saves, preserving user stats and the existing arcade/daily route.

All five use PBR materials, world-space multi-scale ridged erosion, animated wet-surface wave normals and roughness, directional atmospheric single-scattering approximation, and an individual color grade. Mountain and Shrine reuse their own generated PBR rock and paving textures; Amber, Frostbell and Obsidian keep their existing courtyard PBR material source and fallback. Wet patches are peripheral, not collision or gameplay simulation.

Auto animates weather and grades the surface. Smooth skips procedural erosion/waves. Cinematic enables a bounded single framebuffer copy, display-referred midtone grading and a localized five-tap glove-motion shutter. The compositor stays off for XR, reduced-motion preferences, inactive scenes, and drawing buffers above four million pixels. Camera/round/replay changes invalidate shutter history; no full-screen persistent blur or extra shadow render pass is used. The existing directional shadow map is retained with the expanded arena frustum. Portal layout supports all five destinations from each location; new lamps avoid the added approaches.

The shader verifier captures the expanded sources directly from the installed Three.js WebGLProgram, compiles/links each ground, instanced and screen variant with Mesa llvmpipe OpenGL ES 3.2, and renders a synthetic 128×128 frame through each post shader. Readback verifies grade differences, local shutter changes and disabled-pass discard. This is genuine software shader compilation and pixel testing, not a browser gameplay benchmark.

```
bun scripts/export-arena-shaders.ts > /tmp/palmstrike-five-shaders.json
python scripts/check-arena-shaders.py /tmp/palmstrike-five-shaders.json
bun run test:visual-quality
bun run lint
bun run build
bun run check:bundle
bun run test:local-match
```

No paid/cloud GPU or additional inference/network service. Actual in-browser framebuffer-copy integration, physical webcam play, device FPS and Cloudflare deployment remain separate verification gates. The atmospheric and wave effects are approximations, not a fluid solver or volumetric raymarcher.
