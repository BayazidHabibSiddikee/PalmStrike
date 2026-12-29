# Anonymous duel beta
Preserves the confirmed direct-camera tracker, pinned preferred VRMs, two-stage Chi, and five battle arenas. It adds a single Find Opponent action. Both participants prepare their camera and assets before entering the queue; an empty but fresh frame suffices. The authoritative server pairs two strangers and starts a three-second countdown on the same randomly assigned map. There is no account, room code entry, nickname, microphone, persistent anonymous leaderboard record, or relayed camera footage. The queue expires after 45 seconds on the client; users can cancel or leave.

## Local validation
```sh
bun scripts/anonymous-match-smoke.ts
PALMSTRIKE_ANONYMOUS_BETA=1 PALMSTRIKE_HAND_AI_OFFLINE=1 bun run build:static-beta
PALMSTRIKE_ANONYMOUS_BETA=1 NODE_ENV=production PORT=4173 bun server.ts
# With local Chromium and Playwright, see docs/CAMERA_ONLINE_MATCH.md:
PALMSTRIKE_BROWSER_URL=http://127.0.0.1:4173/ node scripts/check-anonymous-browser.cjs
```
The Node test uses independent real WebSocket clients. The browser test uses a real locally running MediaPipe detector on a blank synthetic stream and an independent protocol peer. Neither proves two physical cameras or real-world mobile responsiveness.

## Cloud release gate
Do not enable remote anonymous matchmaking until the owner confirms the target account is on **Workers Free** (not a paid metered subscription). The existing asset-only camera-beta remains a separate rollback target. The anonymous beta needs a separate same-origin Workers deployment with the audited static build, a SQLite-backed RoomHub Durable Object bound as ROOMS, assets bound as ASSETS, and ANONYMOUS_ONLY=1. Route /ws/arena and /api/* through the Worker before static assets; no other multiplayer API, paid voice relay, or AI binding is needed. The anonymous queue uses a SQLite transaction to reserve up to two slots per room and expires unmatched reservations after 40 seconds. Free tier limits are account-wide, and requests must stop when exhausted. Validate the actual deployed worker with two clients before promoting. See https://developers.cloudflare.com/durable-objects/platform/pricing/ .

## Published beta (2026-12-30)
- Public link: https://palmstrike-anonymous-beta.2208053-mte-ruet.workers.dev/
- Owner confirmed Workers Free before release.
- Cloudflare Worker: `palmstrike-anonymous-beta`; deployed version `4d408505-1682-4cdd-a383-cec4217de9ea`, source commit `5eb0132efaaeb92cd00029434a7ed90e62234c18`. Separate SQLite namespace; no paid voice/AI bindings; previous solo camera-beta unchanged.
- Verified public HTML and entry JS match tested build byte-for-byte. Two independent live WebSockets paired on Mountain Dojo, automatically counted down, inflicted 20 HP each, and released the match on departure. Public room and voice endpoints rejected requests.
- Physical two-camera multiplayer and sustained device performance remain to be evaluated; the local browser test used actual MediaPipe inference with an empty camera fixture and a protocol peer.
