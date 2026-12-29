# Cloudflare camera beta

The static, camera/solo preview is intentionally separate from the paid-risk
multiplayer backend. Live URL:

https://palmstrike-camera-beta.2208053-mte-ruet.workers.dev

Release record (2026-12-29): static camera beta version
`b8f93dba-ba51-4fe5-a8a4-90b0cbe7c59a` was deployed after the production
static-beta build and a real MediaPipe browser regression with a local
camera-stream fixture. The deployment contains only the documented Dress
Style and Space Suit VRMs and static assets; it has no JavaScript Worker
module. Held community VRMs and generated rehearsal fighters return 404.
The source is tagged as [v0.1.0-beta.1](https://github.com/BayazidHabibSiddikee/PalmStrike/releases/tag/v0.1.0-beta.1); the release includes a zip of the same static build.

Deploy the audited original fighter assets only. Never add the four held
community VRMs to this public beta. The production Worker named palmstrike
and its domain bindings, Durable Objects, settings, and the LAN branch are
not changed by this static deployment.

Build with:

```sh
PALMSTRIKE_HAND_AI_OFFLINE=1 bun run build:static-beta
```

The output is dist-static-beta, distinct from the private tester and
ordinary graphics builds. Ads and external fonts are removed; the app
announces the solo-beta limitation, disables online-room creation and join,
and ignores online invitation URLs. Hand recognition stays on-device.
The HTML carries a local-resource CSP and noindex directive.

Deployment uses Cloudflare's documented static-assets-only upload API:
register the exact file manifest, upload requested assets in buckets,
then PUT the completion JWT in metadata with no JavaScript module, no
Worker invocation, no AI, no KV, no databases, and no Durable Objects.
Cloudflare documents static asset delivery as free on both plans.
See https://developers.cloudflare.com/workers/static-assets/direct-upload/
and https://developers.cloudflare.com/workers/platform/pricing/.

The connected Cloudflare identity could not read billing subscriptions
(HTTP 403, missing billing-read grant); therefore do not attach or enable
a cloud multiplayer Worker or assume it is free. Real phone tests remain
required before the public multiplayer release. The separate secure local
tester supports multiplayer without a Cloudflare bill.

## Simplified entry
The public menu has Enter Arena, How to play, and Settings only. Enter
requests landscape and camera permission, shows local tracking feedback,
and selects one of the five combat arenas after fresh hands are observed.
Training Village is excluded; no immediate map repeat. Rematches keep the
current map. The camera setup can be cancelled; permission denial and a busy
camera show different recovery instructions. The private build keeps its
advanced tools and selectors. No avatar studio, roster, or map-selection
controls are reachable in the public menu or in the fight dock.

For public-beta browser regression, serve dist-static-beta on localhost
and run `bun run test:simple-camera-entry` with the same browser and
official hand-photo fixture configuration used by check-webcam-browser.cjs.
This exercises phone rotation, permission denial, retry, fresh actual
MediaPipe results, and entry into a randomly assigned combat map. It
does not represent physical-camera testing.

Camera startup diagnostics (source-only follow-up): permission prompts
remain cancellable even if the browser never answers. Once permission is
granted, component loading, first video frame, and local detector startup
show separate statuses and bounded errors. Cancellation stops late streams.
No camera frames are transmitted or logged. The existing three-fresh-hand
observation gate and 400 ms limit are unchanged.

Set `PALMSTRIKE_CHECK_STARTUP_STAGES=1 PALMSTRIKE_DEFAULT_GRAPHICS=1` in the
browser regression to hold and release permission, component and video
startup independently, then verify actual MediaPipe recognition and arena
entry at the default Auto graphics setting with test footage.

## Server-assigned maps (source-only multiplayer preparation)

New authoritative rooms on the Node server and standalone Cloudflare
Worker share an arena assignment derived from the server-generated random
room code. The five combat maps are validated against their visual ring
sizes, and the backend clamps movement to the assigned ring. Room snapshots,
rematches, spectator joins and reconnects use the same map; a player cannot
change the active scene independently. Durable Object persistence restores
the assigned arena. The local room protocol regression covers actual
WebSocket clients, virtual combat, rejoin and rematch. These changes do not
enable automatic anonymous matchmaking or deploy a multiplayer backend;
the Cloudflare subscription and physical-device camera gates still apply.
