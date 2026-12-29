# Fighter motion asset audit

The supplied `Game_assets` folder and matching files in Downloads were inspected for redistributable humanoid fight clips before changing the fighter animation source.

The loose FBX files are `sticks.fbx`, `Smoke.fbx`, a Datsun vehicle, and an AR model. None contains a humanoid fighting skeleton or combat clip. FBX files inside the checked weapon and environment ZIP archives are props and weapons, not fighter motion.

The animated GLBs include a runner creature, a behemoth, and `cool_man.glb` clips named `Pose`, `salute`, `sit`, `shakehand`, `walking`, and `cough`. The remaining animated GLBs are environment assets. These clips do not match PalmStrike's humanoid fighter rig or combat actions, so they are not retargeted onto the fighters.

Fighter movement continues to use PalmStrike's own combat poses. Webcam movement and the hand landmark overlay now use frame-rate-aware smoothing. VRM arm targets are filtered before IK, with a shorter reach limit to keep a visible elbow bend and reduce joint flipping.

Weapon ZIP files with no included redistribution terms remain outside the release build. PalmStrike's current weapon packs use its existing game-owned procedural props until a weapon asset with clear redistribution permission is selected.

The Downloads folder also contains `Fist Fight A.fbx`. It is a candidate
animation file, but no accompanying license or redistribution permission was
found. It remains unmodified and outside the release build. Existing local
`.local-assets/motions` files likewise are not release inputs unless their
source, license and rig compatibility are verified separately.
