# PalmStrike on Cloudflare Free

Use a Cloudflare Workers Free account with a workers.dev subdomain. This configuration creates a Worker called palmstrike and a new SQLite RoomHub namespace. Existing arena rooms and leaderboard data stay on their original service. No voice keys are required. Keep optional SFU and TURN credentials unset for this build.

Use Node 22.19 or newer and Bun. From a full checkout including the public assets, run these commands in the repository root.

```sh
bun install --frozen-lockfile
npm run preview:free
```

Check the local address printed by Wrangler. Select Settings → Fight environment to switch scenery. Stop the preview, then publish from the same checkout with an authorized account.

```sh
npx --yes wrangler@4 login
npm run deploy:free
```

For Workers Builds, use the repository root, build command `bun install --frozen-lockfile && node scripts/build-free.mjs` and deploy command `npx --yes wrangler@4 deploy --config wrangler.free.jsonc`. Use only reviewed branches. The deployment uploads the staged site under .cloudflare/free/site and the Worker. The regular development build keeps its separate API URL.

Check /api/health for ok, backend and arenaRateLimits. Open two clients at the HTTPS root and create and join a room. Verify a long-distance miss, close punch, and reconnect. Camera access requires HTTPS or localhost.

Monitor Workers and Durable Objects usage in the dashboard. The free plan has daily request, compute and SQLite limits. Active rooms simulate at 20 Hz and refresh storage and the room directory roughly once per second. Do not assume unlimited concurrent play.
