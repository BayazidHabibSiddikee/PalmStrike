# Deployment requirements

PalmStrike's camera and microphone flows require a secure browser context. Serve the frontend over HTTPS (localhost is exempt for local development). A plain HTTP public deployment will prevent `getUserMedia()` and the camera/microphone controls will fail even when the rest of the page loads.

The game now explains insecure contexts and browser permissions-policy
blocks on screen. If embedding the game, check both the host's
`Permissions-Policy` and frame-embedding headers and the iframe's `allow`
attribute. The Node server defaults to same-origin framing and device access.
Opening the game directly on its HTTPS URL is the simplest supported setup.

The browser's default authoritative arena service is `https://palmstrike-arena.palmstrike-bhs04.workers.dev`; override it at build time with `VITE_ARENA_URL` when deploying a different Worker. The service must permit HTTPS API requests and WSS upgrades at `/ws/arena`, and its Durable Object namespace must be bound. The static frontend must keep `/animations/*`, `/models/*`, `/vrm/*`, and `/mediapipe/*` available at the paths in the application. The MediaPipe model and WASM files are shipped locally so camera startup does not rely on external model CDNs. The CI production smoke test fetches representative MediaPipe files from the built server.

For a static site hosted under a repository path, build with the matching
prefix, including its trailing slash. For example

```sh
PALMSTRIKE_BASE_PATH=/PalmStrike/ VITE_ARENA_URL=https://your-arena.example bun run build
bun run stage:release -- /tmp/palmstrike-release
```

Publish the staged directory at `/PalmStrike/`. The camera model, bundled VRMs,
motion library, dojo model and release manifest use this prefix. The default
build targets `/`. The nested-path browser check can be run with
`PALMSTRIKE_EXPECT_BASE=/PalmStrike/` and
`PALMSTRIKE_TEST_URL=http://127.0.0.1:4199/PalmStrike` against a server
hosting the staged files at that path.

Local checks cover source types, asset structure, production build, bundle budget, and server health. They do not establish cross-device combat, voice, camera permission on every browser, TURN reachability, or production frontend configuration. Verify those against the actual HTTPS deployment before advertising public multiplayer as available.

After deploying the arena Worker, run `npm run check:deployed-worker`. It checks the live health response and confirms the deployed Worker exposes its SFU and TURN readiness without revealing secret values. Set `PALMSTRIKE_ARENA_URL` when the deployment uses a different Worker URL. Before releasing voice chat, run `npm run check:deployed-worker -- --require-voice`; this also requires both the Realtime SFU and TURN secrets to be configured. A passing health check does not replace a two-device microphone test.

## Asset release review

Run `npm run build` followed by `npm run check:release-assets -- --dist` before publishing. The check compares every public asset with the SHA-256 and review status in `docs/release-assets.json` and verifies that the build contains the same files. It fails while any permission review is pending. `--inventory-only --dist` checks file integrity while reporting outstanding reviews.

For a distribution that excludes pending assets, build normally and run
`npm run stage:release`. This creates `release-dist/` from the built output,
copies only documented public assets, and writes `release-availability.json`.
Motion loading uses procedural fallbacks for excluded files. Publish only
the contents of `release-dist/` for this distribution. The command refuses
to overwrite an existing destination. To choose a fresh location, pass it
after `--`, for example `npm run stage:release -- /tmp/palmstrike-release`.
The staged build can have fewer animations than the full development build.
Review the staged game and its remaining assets before publication.

To serve the staged build with the Node arena server, set
`PALMSTRIKE_STATIC_ROOT` to the staged directory when running `npm start`.
The readiness endpoint checks that same directory. Static hosting must serve
the entire staged directory, including `release-availability.json`.

For each pending file, establish permission for the intended distribution, record the source and grant in the manifest evidence, and change its status to `documented` only after review. A matching hash verifies file identity, and the status records the reviewer's assertion. Neither proves legal permission. See `docs/ASSET_CATALOG.md` for source details. Private files in Git history require separate review before making the repository public.

Full motion exports are kept in the ignored `.local-assets/motions` directory on the original development machine. CI checks packed files against the release inventory and verifies clip structure. With the source exports present, `node scripts/pack-motions.mjs --check` also regenerates and compares the packed bytes.

## Cloudflare staging Worker

The isolated configuration in `cloudflare/cloudflare.config.ts` targets
`palmstrike-arena-staging`. It declares a SQLite Durable Object, rate-limit
bindings and required voice secrets. It does not change the existing public
Worker. The separate package keeps deployment tooling out of the game bundle.

Use Node 22.19 or newer and install the locked tools.

```sh
npm ci --prefix cloudflare
npm --prefix cloudflare run check
npm --prefix cloudflare run dev -- --host 127.0.0.1 --port 4198
```

With the local dev server running, run `node scripts/check-local-cloudflare.mjs`
from the repository root. Local development can run without voice secrets.
The check exercises health, rate-limit bindings, a duel join and 4v4 movement
replication across eight local protocol clients.

The dry run builds and checks the Worker without uploading it. For an
authorized staging deployment, first verify that the Worker name and rate-limit
namespace IDs are unused in the intended account. Configure the four voice
secrets described in [Voice chat setup](VOICE_CHAT_SETUP.md) using the
Cloudflare CLI's secret handling. Keep secret files outside the repository.
The CLI supports `cf deploy --secrets-file /secure/path/voice.json` from the
`cloudflare` directory for an authorized deployment. Review the target and
credentials before running it.

Build the frontend with `VITE_ARENA_URL` set to the resulting staging Worker
HTTPS URL. Stage the reviewed frontend assets in a fresh directory and verify
the deployed health endpoint, room joins and two-device voice before considering
a production rollout. The public Worker currently lacks the new voice health
fields, so the strict deployed voice check fails.
