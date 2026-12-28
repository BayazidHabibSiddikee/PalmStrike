# Confirmed spell impact signatures

Builds on the arcane flight update. Four original glyphs are now reused at the confirmed target location, expanding and fading with distinct silhouettes and timings:
- Ember Bolt: warm flame-petal ring, short hot sparks.
- Arcane Lance: taller diamond pressure front and elongated streaks.
- Rune Shatter: angular breaking seal, counter-rotating floor glyph.
- Astral Nova: wide twin-ring starburst and floor seal.

Dark Arena keeps the crimson magical droplets/haze and each spell's dark palette. Blocks and parries retain blue/gold defense visuals; a slip/miss does not spawn a hit effect. Guard breaks remain orange. KO keeps its existing separate flourish. The same six impact slots, 96 luminous streaks, 60 droplets and one non-shadowed light are reused. Four additional 96px glyph textures are owned/disposed by the pool; no extra mesh, backend API call or cloud GPU.

The local and Worker room simulators attach the optional spell identifier from the *captured authoritative projectile*, not a new client claim. Events still expire on the existing cadence. Older servers and older local replays may omit this field; generic hit art remains available. Local replay records the confirmed identifier and selects the same shape/profile on playback. Cosmetic particle random seed depends on presentation sequence; this is not a pixel-identical replay guarantee. Local and online balance remain as in the preceding flight branch.

Verification: focused tests cover actual mapped meshes, defense and old-format compatibility, local replay serialization, and both simulated server implementations. Full local protocol smoke checks the two clients receive the same spell impact ID. No Cloudflare deployment, paid GPU, actual webcam/device frame-rate measurement or release asset clearance in this stage.
