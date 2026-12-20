# Fighter motion asset audit

The supplied `Game_assets` folder was inspected alongside `/home/bayazid/Documents/projects/library/last_bell`. The supplied folder has props and animated creatures, but no humanoid combat FBX clips. The Last Bell project contains seven matching Mixamo FBX actions (die, idle, kick, punch, run, slash, walk) on the same 65-bone source rig.

The loose FBX files are `sticks.fbx`, `Smoke.fbx`, a Datsun vehicle, and an AR model. None contains a humanoid fighting skeleton or combat clip. FBX files inside the checked weapon and environment ZIP archives are props and weapons, not fighter motion.

The seven FBX clips are bundled as `public/animations/mixamo-humanoid.glb` and retargeted at runtime to the selected VRM humanoid. Idle, walk, run, punch, kick, slash and die are mapped to combat states; tracked webcam hands are layered over the resulting animation. The GLB also includes the original `cool_man` utility clips, but PalmStrike uses only the seven named combat/locomotion actions.

The source Last Bell README labels its project “Private — For personal use only.” Adobe's Mixamo FAQ separately permits use of Mixamo characters and animations in video games, while Adobe's terms limit distributing content files to use as part of an end product. Confirm the origin and applicable license for these exact FBX files before a public release; the source project note is retained here rather than treating it as resolved.

Procedural combat poses remain the fallback when the animation asset fails to load. Webcam movement and the hand landmark overlay use frame-rate-aware smoothing. VRM arm targets are filtered before IK, with a shorter reach limit to keep a visible elbow bend and reduce joint flipping.

Weapon ZIP files with no included redistribution terms remain outside the release build. PalmStrike's current weapon packs use its existing game-owned procedural props until a weapon asset with clear redistribution permission is selected.
