# Sakura Ridge and Jade Cloud Terrace art upgrade

Two existing PalmStrike arena stages now receive original deterministic 3D environment art, replacing their earlier primitive cone peaks, simple columns and floating cones. No new arena IDs, unlock rules, multiplayer simulation or collision changes.

- **Mountain Dojo / Sakura Ridge**: layered vermilion torii, hip-roof timber pavilions with lattice windows, branching sakura canopies, granite paving, metal-capped luminous lanterns, fractured near rocks and two layers of multi-summit mountain heightfields.
- **Sky Shrine / Jade Cloud Terrace**: detailed fluted shafts and stone voussoir arches, a central open temple loggia with jade roof, engraved-style trim, railings, tall foliage and cooler rocky mountain layers, pale marble paving and jade lanterns.

The original PBR maps are generated in code: two deterministic 256×256 albedo, tangent-space normal and roughness sets for paving and naturally layered rock, with different stone palettes/relief. All new props and landscape use static instances and share geometries/materials. No new external downloads, large binary asset files, cloud GPU or cloud API calls. Current authored art counts (excluding existing game characters, ring/portal meshes and airborne particles):
- Mountain: 19 instanced batches, 560 instances, 42,016 triangles.
- Shrine: 17 instanced batches, 450 instances, 30,178 triangles.

Both terrain forms avoid the playable 5m-radius slab; rim stones are flat, peripheral lanterns avoid the portal approaches and major décor is outside the arena. Existing ambient petals/motes and sky/fog remain. Runtime uses its existing single directional shadow light (distant terrain does not cast into the near shadow budget). Each arena owns and disposes its six textures, geometries, materials and instanced buffers; no new asset requests or lifecycle race.

Reproducible art review:
```sh
bun assets/blender/export_landscape.ts mountain > /tmp/mountain.json
PALMSTRIKE_LANDSCAPE_JSON=/tmp/mountain.json PALMSTRIKE_LANDSCAPE_PREVIEW=/tmp/mountain.png blender -b --python assets/blender/render_landscape.py
```
Use `shrine` for the other map. Optional `PALMSTRIKE_AVATAR_REVIEW` points at locally copied original VRM binaries with .glb suffixes for manually posed scale context. The review imports exact runtime mesh positions, normals, UVs, instance matrices/tints and PBR maps. Blender approximates the environment lighting, background terrain and camera; this is an asset review, not a rendered game frame. No new VRM or model license clearance is claimed.

Tests verify normalized PBR maps, deterministic instances, finite transforms/normals, clear playable center, triangle/batch budget and disposal. Physical-device FPS, in-browser visual fidelity and actual gameplay remain unmeasured.
