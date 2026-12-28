# Live scene-aware camera clearance

Built on the five-map selectable-viewpoint branch. The previous sampled
geometry checks showed clear compositions, but a future or late-loaded
scenery prop, rapid dolly motion, camera shake or new map could obstruct
a moving camera. The safety rig now checks the actual scene instead of
assuming its layout is always clear.

- A lazy CPU acceleration structure indexes opaque static standard-material
  scenery with per-instance world bounding boxes and a triangle BVH shared
  per distinct geometry. It copies position/index data only, uses the
  existing three-mesh-bvh dependency, and never adds rendered objects or
  changes original geometry/index buffers.
- Finite rays check three heights per visible fighter (up to eight), so
  objects behind fighters do not count as obstructions. Floors, sky,
  portals, ambient particles, nonopaque effects and very low rubble
  are excluded. Static lamp bodies remain included.
- In a blocked framed shot, the camera tries a higher angle while keeping
  the current dolly distance, then a compact elevated composition if needed.
  Each candidate recomputes its silhouette fit. At most seven alternatives
  are considered; impact shake cannot move a clear pose back behind a prop.
  A short hold plus gradual release avoids oscillation at the obstruction.
- The same guard serves the four live views and framed replay mode.
  Cinematic special shots retain their previous composition.
- Existing static geometry is indexed lazily, invalidated on a late authored
  scenery replacement, and disposed with the owning arena. Budget is capped
  at 4,096 items and 160,000 unique geometry triangles; tests assert the five
  current maps do not reach either limit. The guard is local and has no
  network or GPU service cost.

## Tests

The existing 11,520 static sampled sightlines remain. New tests compare the
actual Three raycasts and projected positions during moving duels, 4v4,
fighter removal, viewpoint changes, rapid zoom, shake and screen rotation
on all five maps (7,200 sampled dynamic rays, plus every-frame projection
checks). A late synthetic opaque prop explicitly blocks the old camera and
demonstrates that the guard recovers and releases. Additional tests verify
instanced geometry, finite rays, excluded/hidden props, index integrity,
rebuild and disposal. The deterministic moving trace reproduced 16 obstructed sampled rays
without the guard and zero with the guard.

The system is conservative and bounded, not a universal collision solver:
custom assets with atypical materials, non-indexed dynamic scenery, camera
inside arbitrary solid volumes, animated props and special replay shots
may still require checks. Real browser visuals and phone FPS remain pending.
