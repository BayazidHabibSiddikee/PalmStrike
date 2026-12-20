# PalmStrike asset catalog

This catalog records what the project includes and the release constraints found during the supplied-folder audit. Files in `Game_assets` that are not named below are not automatically included in the game.

| Asset | Project use | Source and release status |
| --- | --- | --- |
| `public/animations/mixamo-humanoid.glb` | VRM retarget source for idle, walk, run, punch, slash and die | Exported from the user's `last_bell` project. Its README marks that project private/personal-use. The origin of these exact files needs confirmation before a public release. |
| `public/animations/kick.fbx` | Retargeted kick action | User-supplied FBX from the same `last_bell` project; same personal-use note applies. |
| `public/vrm/*.vrm` | Four selectable VRM fighters | Each contains VRoid Hub permission metadata allowing redistribution, modification, commercial use and violent expression. |
| `public/models/village-dojo.glb` | Training Village dojo | Original project-authored Blender model; editable source is `assets/blender/village_dojo.blend`. |
| `src/arenas.ts` | Procedural arenas, foliage, lighting and props | PalmStrike source. |

## Supplied `Game_assets` folder

The scan found loose FBX props and vehicles, weapon/environment ZIPs, animated GLBs, images, SVG UI art and audio. No loose FBX held a humanoid combat rig. Weapon ZIPs had no clear redistribution terms, so those files are not pulled into the public build. Kenney packs in the folder include CC0 materials; any new use should retain their included attribution/asset metadata where supplied. Imported assets should be listed here with source, license and intended use before shipping.

## Animation license review

Adobe's Mixamo FAQ says its characters and animations can be used royalty-free in games. Adobe's terms allow Content Files as part of an end product and prohibit distributing them as stand-alone files. The user's Last Bell README still says “Private — For personal use only,” so the precise origin/permission for these particular FBXs remains an unresolved release check. See [Adobe Mixamo FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) and [Adobe General Terms §3.6](https://www.adobe.com/legal/terms.html).
