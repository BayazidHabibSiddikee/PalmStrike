# Included VRM fighters

The Character Studio ships four real VRM 0.x files. It downloads each model only when a player selects it, then stores the selected fighter locally in IndexedDB. A fresh install uses Long Hair as the player fighter and Dress Style as the Training Village rival so the game opens with real VRMs; saved selections take precedence.

| In game | VRoid Hub title | Creator | File |
| --- | --- | --- | --- |
| Dress Style | 【Free model】dress style | 白い白米 | `public/vrm/dress-style.vrm` |
| Long Hair | long hair | siroihakumai | `public/vrm/long-hair.vrm` |
| Retro 26 | 26 | siroihakumai | `public/vrm/retro-26.vrm` |
| Space Suit | space suit | siroihakumai | `public/vrm/space-suit.vrm` |

Each source file embeds a VRoid Hub permission URL with redistribution, modification, commercial use, and violent expression allowed; credit is marked unnecessary. Keep the embedded metadata with the models when distributing the game.

Full source models are preserved in `assets/vrm`. Run `node scripts/pack-avatars.mjs` with FFmpeg installed to rebuild the 512-pixel texture editions served from `public/vrm`. Tests compare the non-image buffers, extensions, materials, meshes, color channels and skeletons against the originals. Saved custom avatars remain unchanged.

## Studio previews

The small transparent WebP previews in `public/vrm-previews` are rendered from the included VRMs using the game's VRM loader and idle pose. They load independently of the full character models.

To regenerate them, start Vite on port 4291 and run `node scripts/render-vrm-previews.cjs` with Playwright and its Chromium browser available. Set `PALMSTRIKE_PREVIEW_URL` to use a different server. Review the images and update their SHA-256 entries in `docs/release-assets.json` after regeneration.
