# Amber Aqueduct and Frostbell Monastery

Select either location on the arena strip, then start a duel. Both locations are available to new and returning players. Saved arena selection and exploration portals support the two new IDs. Arcade and seeded daily selection still use the existing four-stage order.

Amber Aqueduct has a broken southern viaduct, an intact northern arcade, flanking colonnades, amber dust and sunset reflections. Frostbell Monastery has tiered timber temples, two cloisters, lattice lantern windows, fir trees and falling snow under blue-hour lighting.

Both locations preserve the 5.2 m circular ring. Decorative architecture begins outside the exploration radius. Batches use deterministic transforms with at most eight instanced architecture meshes per site. Each map borrows the existing CC0 courtyard material maps, floor and six animated inner braziers. The GLB supplies textures only and is disposed on exit, including late loads. The cold map uses its own gradient and the existing studio environment. See OBSIDIAN_COURTYARD.md for source credits.

Run node --test tests/heritage-layout.test.ts and bun test tests/heritage-arenas.test.ts tests/arena-detail.test.ts tests/arena-firelight.test.ts. Blender layout reviews approximate the renderer and do not establish gameplay FPS.

## Surface and camera effects

Dark Arena, Amber Aqueduct and Frostbell Monastery share the same material pass. World-space ridged noise darkens weathering and changes microfacet roughness. Overlapping waves perturb the PBR normals and reduce roughness in damp patches between radii 6.4 and 15 metres. This is a shallow surface effect with no geometry or collision changes. Forward scattering uses an analytic phase approximation and height falloff in addition to existing scene fog.

Auto grades environment surfaces and animates wet stone. Smooth omits noise and waves. Cinematic adds a framebuffer copy, a midtone grade and local five-tap directional blur driven by projected glove motion for the player and one rival. DOM controls stay sharp. Reduced motion freezes waves and disables the screen pass. XR disables the screen pass and procedural weather. Frame jumps and seeks invalidate blur history. No performance claim is made for physical devices.
