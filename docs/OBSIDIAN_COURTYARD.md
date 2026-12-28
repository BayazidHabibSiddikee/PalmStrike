# PalmStrike — Obsidian Courtyard art pass

The Dark Arena now has an authored, original 3D exterior instead of primitive
cones alone. It uses the existing 3D game and stays on the VRM quality branch's
Blood rendering policy. There is no separate simplified game or engine rewrite.

## Shipped art

- Original Blender 4.3.2 architecture: four open ruined arches, individually
  modeled vault stones, piers and plinths, low broken perimeter walls, buttresses,
  lantern details, irregular layered basalt silhouettes and scattered rubble.
  Grouped into 24 sector/material mesh batches instead of hundreds of draw
  objects. The actual exported mesh has **28,340 triangles** and a minimum
  horizontal vertex radius of **10.55 m**. It stays outside the unchanged
  5.2 m fight ring and the existing realm portal locations. No collision or
  gameplay rule changes.
- Local photo-based PBR weathered stone and natural rock maps. The fighting
  floor uses dedicated cobblestone albedo, normal and roughness maps, with
  a muted tint, repeating UVs and trilinear filtering. The original procedural
  floor remains the fallback until all three textures load.
- Real CC0 1024×512 sunset panorama, with restrained dark-arena exposure and
  a separately generated reflection target. The gradient and previous studio
  reflections remain when HDR loading or GPU processing fails. Restore and
  dispose sky, floor maps, materials and geometry on arena exit; stale async
  loads never attach to the next arena.
- The existing ring braziers, realm portals, fog, camera, VRMs, input,
  gameplay rules and other arena designs are unchanged. The exterior is
  decorative, not new interactive collision scenery.

Total new downloadable art: 3,486,320-byte GLB, 516,506 bytes of floor JPEGs,
1,219,444-byte HDRI (about 4.98 MiB together). Assets load only in Dark Arena;
the main JS bundle remains within its existing budgets. No runtime hotlinks.
The original high-resolution textures were deliberately not bundled.

## License and origin

Original mesh/script authored for PalmStrike. The following four independently
licensed CC0 assets come from [Poly Haven](https://polyhaven.com/license).
No PUBG or Diablo artwork, models, or sound effects are included.

| Asset | Author(s) | Use |
| --- | --- | --- |
| [Rock Wall 09](https://polyhaven.com/a/rock_wall_09) | Dimitrios Savva | wall/arch albedo, OpenGL normal, roughness |
| [Dark Rock](https://polyhaven.com/a/dark_rock) | Amal Kumar | basalt/rubble albedo and OpenGL normal |
| [Cobblestone Floor 08](https://polyhaven.com/a/cobblestone_floor_08) | Rob Tuytel | ring PBR floor |
| [Wasteland Clouds (Pure Sky)](https://polyhaven.com/a/wasteland_clouds_puresky) | Sergej Majboroda, Jarod Guest | 1K RGBE panorama and reflections |

The official 1K files were retrieved through Poly Haven's asset manifests,
verified by source hash, and downsized/re-encoded for mobile-aware use
(1024 albedo/512 detail maps; sky kept as HDR). Exact source and output paths
are encoded in `assets/blender/fetch_courtyard_material.py`; verified source
SHA-256 values make regeneration fail if assets change. These assets can
be redistributed commercially under CC0.

## Verification

- Blender generated the GLB and re-imported that actual exported binary for an
  internal CPU-rendered art review. The review has stand-in scale figures,
  not VRM gameplay or live WebGL. The sky exposure was reduced after checking
  the first render.
- Godot 4.8 headless imported the actual GLB, generating 24 meshes, 24 surfaces,
  28,340 triangles and 8 textured surfaces, with no import errors.
- 29 Bun tests passed across the art and prior quality tests (plus the 3
  existing Blood native tests), covering actual GLB geometry and PBR material
  maps, HDR decode, deferred asset/floor/sky success/failure/arena-exit,
  per-resource disposal, prior kick/VRM tests and performance policy.
- TypeScript checks, Vite production build, bundle budget, Worker syntax,
  and a direct Bun production server health/load test passed. Built server
  returned byte-identical arena, floor and HDR assets.
- Browser/GPU performance and visual parity remain unverified. The internal
  Blender review does not establish live gameplay visuals, PUBG-level realism
  or actual FPS. Test one full portal round trip, matching camera and
  fixed pixel ratio before enabling a comparative FPS claim.

## Regenerate

From the repository root with Python Pillow and Blender 4.3+:

```sh
python assets/blender/fetch_courtyard_material.py
PALMSTRIKE_SKIP_RENDER=1 blender -b --factory-startup -t 4 --python assets/blender/generate_obsidian_courtyard.py
PALMSTRIKE_ART_PREVIEW=/tmp/obsidian-review.png blender -b --factory-startup -t 4 --python assets/blender/render_obsidian_courtyard.py
godot --headless --path "$(pwd)/assets/godot/art-validation" --script check.gd -- "$(pwd)/public/models/obsidian-courtyard.glb"
bun run test:visual-quality
bun run lint
bun run build
bun run check:bundle
```

The material cache is ignored; GLB and shipped local maps are versioned.
Blender script is the editable source of the mesh. The Godot import fixture is
a compatibility check, not a port of PalmStrike to Godot.

## Procedural detail and shadow pass

The runtime now builds a deterministic, decorative scree band between the raised
fight slab and the authored ruin sectors. This is not a replacement for the
original Blender scene. The same seed reproduces 144 individually rotated,
scaled and tinted chips in three irregular rock forms. The four spatial sectors
produce at most 12 Three.js InstancedMesh batches, 11,520 submitted triangles
before culling, and three shared geometries rather than 144 independent draw
objects. The matrices are static, bounding volumes are explicitly calculated,
and portal/brazier clearance and actual mesh vertices are tested. Gameplay
collision, navigation, fighters, scoring, network state and Blood resolution
policy are unchanged.

The already loaded CC0 Dark Rock albedo and normal maps are shared by the
scree and the outdoor terrain. The Rock Wall 09 stone albedo, normal and
roughness are shared by the rim, with separately tiled geometry UVs. There
are **no additional texture requests, copies of texture images or binary
assets**. Procedural materials survive a missing import, and texture ownership
remains with the imported courtyard. Instance buffers, geometry and material
are disposed on arena transitions.

The renderer now explicitly selects the supported PCF shadow mode (the pinned
Three.js version removed PCFSoftShadowMap). Dark Arena uses a 25 m-wide fixed
orthographic projection, 45 m far plane and tuned bias, normal bias and radius.
Rubble, bronze braziers and fallback monoliths cast and receive shadows; the
real VRM and arena floor retain their existing shadows. Shadow resolution stays
1024 or 2048 according to the existing hardware check. Other arenas restore the
original 20 m-wide projection. The projection was checked for the full near
perimeter at both map resolutions, including points above the ground; this is
a CPU-side projection test, not a visual GPU-shadow or performance benchmark.

For a Blender visual check using the exact runtime geometry and instance
transforms (with approximate review lighting, not the playable renderer):

```sh
bun assets/blender/export_courtyard_detail.ts > /tmp/courtyard-detail.json
PALMSTRIKE_DETAIL_JSON=/tmp/courtyard-detail.json \
PALMSTRIKE_ART_PREVIEW=/tmp/courtyard-detail.png \
blender -b --python assets/blender/render_obsidian_courtyard.py
```

The review imported all 144 runtime transforms and all three unique forms into
Blender 4.3.2, and the rendered result was visually inspected.

Verification: 33 visual-quality tests passed, including seed/clearance,
instanced geometry bounds, shared PBR resources and disposal, and shadow
coverage/reset; TypeScript checks, Vite build, bundle budget, Worker syntax
and local production HTTP asset/health smoke passed. No measured GPU frame rate,
actual WebGL draw count, shadow-acne verdict, or physical device/gameplay
validation is claimed. For real-device acceptance, run the same camera/pose,
viewport, DPR and quality tier on the prior and current branch; compare
p50/p95 frame time, renderer calls/triangles and visible shadows at feet and
ring border. Test repeated arena switches before a release.
