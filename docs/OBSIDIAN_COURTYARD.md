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
