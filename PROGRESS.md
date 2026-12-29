# Progress

## 2026-12-29 — Local fighting check

- Added a shared local contact predicate for range and forward-facing checks; special moves retain their facing bypass and still require range.
- Added a clean-hit item to camera training. It checks an unblocked confirmed impact, separately from gesture/action registration.
- Reviewed `/home/bayazid/Documents/Game_assets` and `/home/bayazid/Downloads`. `Fist Fight A.fbx` has no accompanying redistribution terms and was not modified or included.
- Evidence: focused tests passed (17 tests across local strike, local practice and camera readiness); full suite passed (287 tests); `npm run lint`, `npm run build`, `npm run check:bundle`, `node --check cloudflare/worker.js`, and `git diff --check` passed.
- Build asset review still reports two open VRM provenance reviews. Physical mobile camera and rendered contact validation remain open.

## 2026-12-29 — Production readiness pass

- Production Vite build passed using the installed Node/Vite tools; both TypeScript projects, bundle budget, hand-tracking output integrity, Cloudflare Worker syntax, and `git diff --check` passed.
- Ran the complete suite (287 tests) and authoritative multiplayer smoke checks (all protocol, rematch, stale-input, spell, and cleanup cases passed). A Chromium 157 / SwiftShader browser run exercised the static beta's real MediaPipe detector, simulated native camera frames, mobile rotation, cancellation and title cleanup.
- Fixed the browser harness to use the production 320×240 camera negotiation; its previous 640×480 expectation caused false startup failures.
- Deployed static camera beta version `b8f93dba-ba51-4fe5-a8a4-90b0cbe7c59a` to `https://palmstrike-camera-beta.2208053-mte-ruet.workers.dev`. Remote checks confirmed the title, noindex and local-resource CSP, expected model/AI assets at HTTP 200, and held/original fighter paths at HTTP 404. Cloudflare reports the Worker has assets and no JavaScript modules.
- Published GitHub prerelease [v0.1.0-beta.1](https://github.com/BayazidHabibSiddikee/PalmStrike/releases/tag/v0.1.0-beta.1) with a verified 48 MiB static build archive (SHA-256 `ec46650cdd0a0c6a68e2f0de6ecdf40ae0ed0d7078fd8d56d1b95ed70abeabdd`). The source commit is `efe4782` on `feature/mobile-combat-practice`.
- The static beta is released with two documented preferred fighters and solo camera play. The separate full commercial release remains gated by Long Hair and Retro 26 source evidence; physical device camera/contact validation also remains open.
