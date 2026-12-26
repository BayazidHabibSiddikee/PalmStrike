# PalmStrike asset catalog

`public/pose-marker-chevalier.svg` and `public/pose-marker-soulsucker.svg` are project-created 72 mm square fiducials for calibrated local Sword Duel weapon identity and pose, with workbench diagnostics. The legacy `public/weapon-marker.svg` is also first-party: its SVG source contains PalmStrike-specific ring geometry and print instructions and was authored into the repository in commit `08f5dd2`. These are not third-party weapon models. Pose-based visual control requires a saved matching camera calibration; the legacy ring remains a fallback.

This catalog records what the project includes and the release constraints found during the supplied-folder audit. Files in `Game_assets` that are not named below are not automatically included in the game.

| Asset | Project use | Source and release status |
| --- | --- | --- |
| `.local-assets/last-bell/mixamo-humanoid.glb` | Private reference only, excluded from Git and the game build | Exported from `last_bell`, whose README marks the project private/personal-use. No release permission has been established. |
| `public/animations/melee-kick.fbx` | Wrestling heavy strike and finisher. Mixamo rig, 57 leg samples, peak forward extension at 38%. | Pro Melee Axe Pack, standing melee attack kick ver. 1.fbx. No license bundled. |
| `.local-assets/last-bell/kick.fbx` | Private reference only, excluded from Git and deployment | Same Last Bell restriction as above. |
| `public/animations/capoeira-pack.glb` | Capoeira locomotion, footwork and attacks (14 of 39 source clips) | Converted from the supplied Capoeira Pack ZIP; all clips use a matching 65-bone Mixamo rig. ZIP has no license/readme, so public redistribution rights are unresolved. |
| `public/animations/sword-shield-pack.glb` | Sword-and-shield locomotion, attacks, blocks and reactions (19 of 49 source clips) | Converted from the supplied Sword and Shield Pack ZIP; all clips use a matching 65-bone Mixamo rig. ZIP has no license/readme, so public redistribution rights are unresolved. |
| `public/animations/melee-axe-pack.glb` | Pro Wrestling unarmed idle, forward/backward walk and run, plus victory taunt; 11 of 47 clips, including reactions and recovery | Converted from Pro Melee Axe Pack; same 65-bone Mixamo rig. The archive contains no axe model or license/readme. |
| `.local-assets/motions/shooter-pack.glb` | Rifle locomotion, firing, reload, grenade toss and reactions (16 clips) | Converted from Basic Shooter Pack; same 65-bone Mixamo rig. The archive contains no rifle model or license/readme. |
| `.local-assets/motions/longbow-pack.glb` | Bow-style locomotion and turns (12 clips) | Converted from Longbow Locomotion Pack; same 65-bone Mixamo rig. The archive contains no bow model or license/readme. |
| `public/animations/combat-extras.glb` | Pro Wrestling special uses Fist Fight A; Hand Combat uses Dying/Taunt; standalone Capoeira remains in the source library | Converted from the supplied standalone FBXs; same 65-bone rig. Their source pages were not included. |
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

## Runtime motion export

Full Blender exports live locally under `.local-assets/motions` and are excluded from Git. Run `node scripts/pack-motions.mjs` after changing the selection. The build serves selected actions across four compact GLBs, plus the separate motion file. Each selected action preserves the 20 core rotation channels and original rest transforms. With local sources present, the check regenerates deployed files in memory. CI without those sources checks the packed hashes and clip structure instead. Unused packs stay outside the build.

## Broader source search

A local search of Documents and Downloads found 79 top-level ZIPs plus six nested ZIP entries. Two files, smb_ep.zip and snake-city.zip, failed ZIP parsing. The five nested archives in Game_assets contain industrial buildings, two copies of NewCity, a trailer and P90 components. None provides a missing melee rig. The sixth contains unrelated project material. Private unrelated filenames are omitted.

The three.ws character-studio and animation-sources folders include Boxing, Punching, DodgingRight, Shoved, HurricaneKick, MmaKick and Great_Sword_Idle FBX candidates. The code license alone does not establish third-party motion rights. No additional files from those projects were bundled. The VRM viewer moves include greetings, running and dance motions. The existing licensed roster remains selected.

## Sword audio

Kenney Vleugels, RPG Audio (CC0). The supplied `Game_assets/audio/sfx/kenney_rpg-audio` folder provides knifeSlice for air cuts, metalClick for guard contact and drawKnife2 for parry accents. The three original Ogg files and [license](../public/audio/blades/License.txt) ship together. Only sword mode loads them. Synthesized effects remain available on decode failure.

## Weapon alignment and avatar sizing

Chevalier points along source +Z and Soulsucker along −Y. Each registry entry defines a source grip center and rotation to the common +Y blade axis. Soulsucker’s two turntable effects are hidden. The four original VRMs live in `assets/vrm`, with [texture export details](VRM_CONTENT.md) for the browser copies.

## Private reference exclusion

The Last Bell reference files are kept locally in the ignored `.local-assets/last-bell/` directory. Runtime playback no longer requests the private library. Unarmed punches use the procedural retargeter, and idle and footwork use the supplied unarmed motion pack. The files appeared in earlier Git history, so removing them from the current tree does not remove historical copies. Review repository history before making it public. Other supplied motion packs still need their own rights review.

## Release-cleared unarmed motion pack

`public/animations/unarmed-cc0.glb` contains eight rotation-only unarmed
motions from Quaternius's Universal Animation Library, exported by KinemIQ
under CC0 1.0. Source revision, archive hash, compatibility notes and
reproduction instructions are in [CC0 unarmed motions](CC0_UNARMED_MOTIONS.md).
