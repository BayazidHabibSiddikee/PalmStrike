# Amber Aqueduct and Frostbell Monastery

Select either location on the arena strip, then start a duel. Both locations are available to new and returning players. Saved arena selection and exploration portals support the two new IDs. Arcade and seeded daily selection still use the existing four-stage order.

Amber Aqueduct has a broken southern viaduct, an intact northern arcade, flanking colonnades, amber dust and sunset reflections. Frostbell Monastery has tiered timber temples, two cloisters, lattice lantern windows, fir trees and falling snow under blue-hour lighting.

Both locations preserve the 5.2 m circular ring. Decorative architecture begins outside the exploration radius. Batches use deterministic transforms with at most eight instanced architecture meshes per site. Each map borrows the existing CC0 courtyard material maps, floor and six animated inner braziers. The GLB supplies textures only and is disposed on exit, including late loads. The cold map uses its own gradient and the existing studio environment. See OBSIDIAN_COURTYARD.md for source credits.

Run node --test tests/heritage-layout.test.ts and bun test tests/heritage-arenas.test.ts tests/arena-detail.test.ts tests/arena-firelight.test.ts. Blender layout reviews approximate the renderer and do not establish gameplay FPS.
