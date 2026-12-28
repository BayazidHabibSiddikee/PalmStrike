# Free-hosted multiplayer: directory budget

Verified against [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/) on 2026-12-28. Workers Free offers SQLite-backed objects subject to account-wide daily quotas (100,000 requests, 13,000 GB-s duration, 100,000 rows written, 5 million rows read); limits may change and operations can fail when exhausted. No live account plan, usage, billing, or remote deployment was inspected.

## Change

The room directory exposes only code, mode, game pack, player/spectator counts and phase. Previously a 50 ms fighting room also refreshed that directory every time it persisted a recovery snapshot (approximately once per second). The directory now refreshes every 30 seconds during otherwise unchanged play. Initial creation/join, configuration, match start/end, and disconnection still publish immediately. The existing two-hour stale listing cleanup and last-update ordering remain; unchanged listings now change their recency less often. Requests are serialized per room so delayed updates do not overwrite a newer event or resurrect a deleted room. Directory errors are reported to logs and periodic attempts are rate bounded; the next heartbeat or event can refresh the entry. A terminal directory failure can leave a stale listing until the existing cleanup.

## Measured locally

The actual Worker class was run with a deterministic clock, local SQLite and an in-memory directory transport. A two-minute test fed identical virtual attacks, movement and guard input to both paths:
- Old periodic behavior: 120 internal directory requests/upserts.
- New periodic behavior: 4 requests/upserts (96.7% fewer for this component).
- Both: 120 recovery saves, 2,400 simulation ticks and identical snapshots, including actual damage.

Initial and event-triggered requests are excluded from the periodic counts. Console build and local multiplayer verification do not establish production Cloudflare behavior. The 50 ms fighting interval still prevents the room hibernating, and the room still performs its recovery writes. Inbound WebSocket messages, joins, match history, directory traffic and storage also consume shared limits. The reduction is not a 96.7% saving across the entire service, nor a guaranteed player capacity.

No cloud GPU, paid service, billing adjustment, deployment, schema migration or combat-rule change was required. Next: verify actual Worker/DO runtime and quotas on a confirmed Workers Free account before any public rollout.
