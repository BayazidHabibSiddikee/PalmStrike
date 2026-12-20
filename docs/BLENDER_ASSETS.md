# Blender-authored game assets

`public/models/village-dojo.glb` is an original low-poly dojo for Training Village. Its editable source is `assets/blender/village_dojo.blend`; `assets/blender/village_dojo_evidence.md` records the scale basis and uncertainty.

The model uses the game's existing meter scale as an estimate: the old village facade was 5.6 m wide and the player fighter is authored at 1.72 m. Those are game-world dimensions, not measurements of a real building. No third-party mesh or texture is included.

Training Village loads the GLB asynchronously. The current procedural facade stays visible until the model loads, and remains as a fallback if the file is missing. The game disposes the imported meshes when leaving the arena.
