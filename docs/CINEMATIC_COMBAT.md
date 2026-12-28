# Cinematic combat / January 10 readiness

This source stage extends the existing playable 3D game, not the isolated
Blood/WASM prototype. It keeps the existing four VRMs, authored Obsidian
Courtyard, procedural instancing, PBR, PCF shadows, Blood render governor and
all combat damage, ranges, scoring and server authority.

## Implemented

- Original world-space flare, broken pressure-wave and ground shockwave
  textures (128x128, generated once; no third-party media). Six pooled impact
  slots and one packed instanced stream of at most 96 directional sparks.
  Distinct vocabulary for strikes, ward/block, parry, heavy hits, finishers,
  KO and boss surge. The Dark Arena's Arcane Sorcery visuals become crimson;
  fantasy energy, not blood/gore. Effects only occur on confirmed game events.
- Depth-tested additive planes, analytic frame-partition-independent streak
  trajectories, one bounded non-shadow-casting point light. No full-screen
  strobe or extra shadow maps. Legacy particles submit no instances when idle.
- Arcane projectile visuals have a smooth core, billboard glow and existing
  rotating halo; blade trails are now tapered vertex-alpha ribbons. Projectile
  hit callbacks and timing are unchanged.
- Live solo/versus hit branches, server-authoritative events and replayed
  events use the same dispatcher. A replay seek, scene/round reset and replay
  exit clear stale effects. A new arena cancels old visual projectile callbacks.
  Peer-to-peer guest effect parity is not asserted without live tests.
- Replays now offer **Clean view (H)**, hiding combat HUD, letterboxing, previews
  and transport controls for manual screen capture. H or first Escape restores
  controls, second Escape exits. Hover/focus upper-right on desktop, or use
  the visible touch-device restore button. It does not record automatically
  or access microphone/camera. Existing replay speed and director settings remain.
  Replay saves currently do not pin both VRM asset IDs; choose the intended
  two characters explicitly before a capture. Do not present a replay as proof
  of the exact historically selected avatars.

## Evidence

The representative crimson finisher was exported from the *actual runtime*
Three.js pool at 0.12 sec, including three planes, exact alpha textures,
sixteen spark matrices, and light. Blender imported those into the actual
courtyard asset and the rendered frame was inspected using stand-in fighters.
Blender's transparent emission/lighting approximates WebGL; it is **not**
a gameplay screenshot or GPU benchmark.

```sh
bun assets/blender/export_courtyard_detail.ts > /tmp/courtyard-detail.json
bun assets/blender/export_cinematic_impact.ts > /tmp/cinematic-impact.json
PALMSTRIKE_DETAIL_JSON=/tmp/courtyard-detail.json \
PALMSTRIKE_IMPACT_JSON=/tmp/cinematic-impact.json \
PALMSTRIKE_ART_PREVIEW=/tmp/cinematic-impact.png \
blender -b --python assets/blender/render_obsidian_courtyard.py
```

Run `bun run test:visual-quality`, `bun run lint`, `bun run build`,
`bun run check:bundle`, and `node --check cloudflare/worker.js`.
Tests exercise pool bounds, immediate hit-stop frame, expiration/clear,
classified hit events, animation determinism, procedural texture alpha,
vertex-alpha slash geometry, projectile callback cleanup, capture state, and
previous arena/VRM/Blood quality. No rendered WebGL or physical camera test
is claimed.

## Release gates (target: before January 10, no paid infrastructure)

1. Real desktop/mobile browser launch, shader compilation, camera permissions
   and gesture/tutorial flow; measure real FPS and p50/p95 frame times with
   the same VRMs, viewport and DPR before and after the art/VFX passes.
2. Play all four packs, defend, parry, dodge, finishers, boss, three-second
   countdown, KO/win/loss/rematch. Check effects don't cover input cues.
   Prove a match with two real clients for peer and authoritative modes.
3. Review capture controls, replay seek/exit/round transitions and director
   camera; pin VRM IDs and safe asset fallback in replay before promising
   reproducible cinematic captures. Capture a short original muted scene with
   confirmed model licenses. No third-party anime clips.
4. Validate every shipped visual asset's provenance and commercial-use
   terms; do not commit a Suno stream recording. A soundtrack is optional,
   and may be integrated only from user-provided licensed downloads.
   Game sound settings and no-music fallback must remain usable.
5. Fix defects, rerun full build and device smoke, document limitations,
   then publish a preview/production release only with matching evidence.

This is a source candidate, not a declaration that these release gates passed.

## Replay cast continuity

New replay records save SHA-256 identities of the actual avatar bytes presented
at match start. A procedural rig is recorded explicitly as null; an old replay,
an unavailable digest (e.g. insecure browser context), or a model that changed
during the match remains unverified. The four bundled VRM files have exact
pinned hashes. Replay loads only these known bundles or a matching existing
local slot; it never stores or follows a replay-supplied URL, uploads an avatar,
or duplicates private avatar bytes in the vault. A changed custom slot can
therefore be unavailable in an older replay. Older records still play using
procedural substitutes with a visible notice rather than claiming exact identity.
Clean view is enabled only after both recorded fighters resolve exactly. Playback
waits for resolution; escape cancels pending work and restores the prior studio
selection. This does not certify model copyright, gameplay motion fidelity, or
device memory/FPS. Verify cross-arena replay, both custom slots, cancellation,
legacy records and low-memory mobile before release.

## Slow-network cast loading

For bundled replay assets, the 20-second limit now measures **lack of byte
progress**, not the duration of the whole transfer. A 240-second absolute
deadline and 40 MiB decoded-body cap still bound a request; headers alone are
not trusted. Cancellation aborts active reads, and the byte count is shown in
half-MiB steps while the model downloads. URL redirects are rejected. The
resulting SHA-256 must match the pinned identity before decoding. Transport
errors and temporary HTTP failures are retryable, while unavailable, oversized,
or unverifiable assets show an honest substitute. Retry restarts playback at
zero and requests only transiently failed fighter slots; already resolved
fighters stay attached. Original studio models are still restored on exit.

Reproduce the transport check with `bun scripts/replay-download-smoke.ts` from
the repository root. It serves the actual Space Suit file on loopback at about
6 Mbps, checks the complete byte count and SHA-256, and verifies that a transfer
longer than 20 seconds succeeds. It is not a browser render or phone test.
For real phone testing, use a secure context (HTTPS or Android localhost with
authorized USB port forwarding); plain LAN HTTP can disable Web Crypto and
camera access. Check secure context, cold and warm loading, cancel, retry,
cross-arena cast restoration and clean view on hardware.

Measured local smoke on this revision: 20,625,940 bytes in 30.83 s, pinned
SHA-256 matched. All 56 automated tests passed; browser gameplay remains pending.

## Playable match and local server verification

The local Node/Bun WebSocket server now accepts the same query-based room
creation/join protocol as the browser's authoritative client. Legacy JSON
create/join still works. Previously, the browser waited for a join result while
the local server waited for a JSON command. The terminal match state is now
broadcast even when the simulation tick changes the room to ended. Non-host
start requests, one-player starts, spectator input, and early inputs remain
rejected; a team match must have fighters on both sides.

Local solo/arcade/same-device-versus/daily play and the server-authoritative
room simulation now have a 3-2-1 start for each round (not free training).
Countdown freezes round time, combat and movement; gestures are discarded
rather than buffered. The Cloudflare source mirrors the simulation countdown
and persisted room state; no deployment was made. Old Worker snapshots without
the field still load. Peer-to-peer WebRTC is intentionally unchanged pending
a two-device synchronized ready-handshake test.

A local, no-cloud build can be created with:

```sh
VITE_ARENA_URL=same-origin bun run build
NODE_ENV=production bun server.ts
bun run test:local-match # starts its own isolated local server
```

The ordinary build keeps the configured Cloudflare endpoint. Voice and
persistent cloud leaderboards are not implemented by the local server; no
credentials or paid services are required for this test.

The match smoke uses the actual AuthoritativeRoomClient class connected over
loopback WebSockets, not a mock. It checks host creation and join-code handling,
host-only start, rejected single-player start, spectator join, a frozen
three-second countdown under early input, both rounds of a best-of-three
virtual duel, KO events, terminal state on both fighters and a spectator,
and room cleanup. Additional sessions check synchronized damage and countdown
in all four game packs across 1v1, team and royale modes. Two fighters were
used for the team and royale checks, not eight. Browser rendering, camera
gestures, WebRTC peer flow, eight-player load, live Worker, and device FPS
remain unverified. Use localhost or a secure HTTPS origin on the phone for
camera/Web Crypto; local HTTP on a LAN alone does not establish camera access.

On the tested local source: 59 automated checks passed, the complete real
WebSocket smoke passed, and both same-origin and default builds plus bundle
budgets passed. Worker simulation countdown/migration functions passed in a
plain JS harness; deployed Durable Object behavior is still untested.

## Direct peer beta: explicit readiness and host-owned match clock

The existing Direct P2P tab was intentionally hidden in the public build.
It stays hidden unless a developer builds with `VITE_DIRECT_P2P_BETA=1`.
This is a test-only path pending an actual two-browser WebRTC/camera run; the
server-authoritative rooms remain the public default.

In the beta, a host explicitly challenges its current active opponent, with
the selected arena/pack and a new bout ID. The guest must explicitly accept
and enable its own camera before sending readiness; incoming peer packets
do not open a camera permission prompt. The host then starts the 3-2-1 clock,
and sends countdown, pause, round-transition, fighting and terminal snapshots
to that opponent only. Guest combat and its local timer remain gated by those
snapshots rather than starting another clock. Combat/pose packets carry a
bout/round stamp; queued peers, stale rounds, duplicate actions, malformed
positions and old unscoped start/rematch packets can't affect the bout.
Rematch uses a new ID, and host sends the final state before rotating the queue.
Leaving or losing the pinned peer cancels the live bout.

Build a test-only peer client using:

```sh
VITE_DIRECT_P2P_BETA=1 VITE_ARENA_URL=same-origin bun run build
NODE_ENV=production bun server.ts
```

Use the Direct P2P (Beta) panel in two secure-context browser tabs/devices.
For a same-browser check, room codes use BroadcastChannel; across devices
use the existing manual offer/answer exchange or authorized signaling service.
No new service or credentials have been provisioned. Verify countdown input,
disconnect/reconnect, camera denial and readiness, pause, both round resets,
final state, rematch, queued challenger isolation and real timing.

Unit tests drive the actual MultiplayerManager send/receive callbacks across
in-memory ordered links and the shared PeerBout protocol, not a WebRTC stack.
They don't prove NAT traversal, video/camera access, latency on real devices,
complete peer match visuals or eight-player group play.

On this revision: 64 automated checks passed, both beta and default builds
passed with bundle budgets intact, and the real local authoritative match
regression passed across all four packs. Browser peer testing remains pending.
