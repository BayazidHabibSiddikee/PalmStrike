# Testing

Install locked dependencies with `bun install --frozen-lockfile`.

- `bun run lint` type-checks browser and server TypeScript.
- `bun run test` runs Node tests for combat, input, assets, campaign and multiplayer.
- `bun run build` creates production browser assets.
- `bun run check:bundle` enforces entry and engine bundle budgets.
- `node --check cloudflare/worker.js` checks Worker syntax.
- `node scripts/pack-motions.mjs --check` verifies generated animation packs.
- CI runs a Chromium Sword Duel startup and marker artwork smoke test.

Marker unit fixtures are in `tests/marker.test.ts`. They cover two code identities, four planar angles, scale variation, swing rearming, ambiguous hands and brief loss. They do not establish camera accuracy under real perspective, blur, occlusion or varied lighting. Use a physical camera and report measured latency before making those claims.
