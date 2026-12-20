# PalmStrike asset catalog

This catalog records what the project includes and the release constraints found during the supplied-folder audit. Files in `Game_assets` that are not named below are not automatically included in the game.

| Asset | Project use | Source and release status |
| --- | --- | --- |
| `public/animations/mixamo-humanoid.glb` | VRM retarget source for idle, walk, run, punch, slash and die | Exported from the user's `last_bell` project. Its README marks that project private/personal-use. The origin of these exact files needs confirmation before a public release. |
| `public/animations/melee-kick.fbx` | Wrestling heavy strike and finisher. Mixamo rig, 57 leg samples, peak forward extension at 38%. | Pro Melee Axe Pack, standing melee attack kick ver. 1.fbx. No license bundled. |
| `assets/reference/kick.fbx` | Original Last Bell kick retained for reference. FBXLoader reads one key per leg. Excluded from deployment. | Same Last Bell restriction as above. |
| `public/animations/capoeira-pack.glb` | Capoeira locomotion, footwork and attacks (39 clips) | Converted from the supplied Capoeira Pack ZIP; all clips use a matching 65-bone Mixamo rig. ZIP has no license/readme, so public redistribution rights are unresolved. |
| `public/animations/sword-shield-pack.glb` | Sword-and-shield locomotion, attacks, blocks and reactions (49 clips) | Converted from the supplied Sword and Shield Pack ZIP; all clips use a matching 65-bone Mixamo rig. ZIP has no license/readme, so public redistribution rights are unresolved. |
| `public/animations/melee-axe-pack.glb` | Pro Wrestling unarmed idle, forward/backward walk and run, plus victory taunt; 47 clips total | Converted from Pro Melee Axe Pack; same 65-bone Mixamo rig. The archive contains no axe model or license/readme. |
| `public/animations/shooter-pack.glb` | Rifle locomotion, firing, reload, grenade toss and reactions (16 clips) | Converted from Basic Shooter Pack; same 65-bone Mixamo rig. The archive contains no rifle model or license/readme. |
| `public/animations/longbow-pack.glb` | Bow-style locomotion and turns (12 clips) | Converted from Longbow Locomotion Pack; same 65-bone Mixamo rig. The archive contains no bow model or license/readme. |
| `public/animations/combat-extras.glb` | Pro Wrestling special uses Fist Fight A; Hand Combat uses Dying/Taunt; also includes standalone Capoeira | Converted from the supplied standalone FBXs; same 65-bone rig. Their source pages were not included. |
| `public/weapons/chevalier-sword.glb` | Stage-selected sword prop | `rubenve`, CC BY 4.0; source and license are embedded in the GLB metadata. |
| `public/weapons/soulsucker-sword.glb` | Stage-selected sword prop | `tuomaspaul`, CC BY 4.0; source and license are embedded in the GLB metadata. |
| `public/vrm/*.vrm` | Four selectable VRM fighters | Each contains VRoid Hub permission metadata allowing redistribution, modification, commercial use and violent expression. |
| `public/mediapipe/hand_landmarker.task` and `public/mediapipe/wasm/*` | Locally hosted two-hand landmark inference assets | Hand Landmarker model from Google MediaPipe (SHA-256 pinned by an automated test) and SIMD/fallback WASM files copied from pinned `@mediapipe/tasks-vision` 0.10.35. Apache-2.0; accompanying license and attribution are in `public/mediapipe/`. |
| `public/models/village-dojo.glb` | Training Village dojo | Original project-authored Blender model; editable source is `assets/blender/village_dojo.blend`. |
| `src/arenas.ts` | Procedural arenas, foliage, lighting and props | PalmStrike source. |

## Supplied `Game_assets` folder

The inspected animation packs contain 163 usable ZIP clips: Capoeira (39), Sword and Shield (49), Pro Melee Axe (47), Basic Shooter (16), and Longbow Locomotion (12). The four standalone FBXs add Capoeira, Dying, Taunt and Fist Fight A. Every successfully imported clip uses the same 65-bone Mixamo naming convention. Each ZIP also has an `X Bot.fbx` character that Blender 5.3 cannot import (FBX version 6100). The Sword and Shield, Axe, Shooter and Longbow ZIPs contain animations but no matching weapon meshes, and none includes a license/readme. Their rig and file structure appear to be Mixamo exports; Adobe's [Mixamo FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) allows its animations in games, and [Adobe General Terms §3.6](https://www.adobe.com/legal/terms.html) allows Content Files embedded in an end product while forbidding stand-alone distribution. Keep the game files as runtime content and retain this attribution/source note. Kenney packs in the folder include CC0 materials; any new use should retain their included attribution/asset metadata where supplied.

## Animation license review

Adobe's Mixamo FAQ says its characters and animations can be used royalty-free in games. Adobe's terms allow Content Files as part of an end product and prohibit distributing them as stand-alone files. The user's Last Bell README still says “Private — For personal use only,” so the precise origin/permission for these particular FBXs remains an unresolved release check. See [Adobe Mixamo FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) and [Adobe General Terms §3.6](https://www.adobe.com/legal/terms.html).

## Release inventory

See the [source archive listings and deployed clip names](ASSET_INVENTORY.md). The converted glTF libraries use glTF's meter and Y-up convention. Runtime playback transfers rotations to normalized humanoid joints while gameplay owns fighter displacement. Do not apply an additional FBX centimeter conversion to those GLBs.

The melee ZIP contains a single set1_outline FBX and separate texture maps. Its contents lack a redistribution grant and verified individual grip transforms. It is excluded from the equipment pool. The two playable swords come from standalone GLBs. The animation archives supply motion, not weapon geometry. The empty smb_ep archive could not be inspected.
