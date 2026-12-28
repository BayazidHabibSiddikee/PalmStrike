# Authoritative camera-input freshness

The phone can stop delivering controls if camera inference, rendering,
network transport, or the browser stalls while the WebSocket remains open.
Previously the authoritative simulation could keep moving or guarding
using the last input until another packet arrived.

Both the Node room server and Cloudflare RoomHub now give held movement
and guard a **500 ms lease** based on server receipt time. Every existing
simulation tick expires all fighters' leases before resolving any hit.
Expired, missing, backwards-clock, KO, countdown, round-transition, and
non-fighting states clear held movement, block, strong guard, and the
associated parry window. A genuinely fresh update resumes control. The
local camera result deadline remains 400 ms and is not relaxed.

This is distinct from an attack or dodge already accepted by the
authoritative simulation: accepted move timing, spell flight, hitstun,
knockback, scores, and the match clock continue normally. A lost camera
update neither ends a match nor pauses the opponent's clock.

RoomHub persists and restores a neutral held-input state: old or current
storage snapshots cannot resurrect a stale guard or movement after
eviction. It preserves accepted move and knockback information.
No lease timers, new network requests, or extra storage writes were added;
the existing 20 Hz simulation tick enforces the lease. A client with an
8 KiB or greater WebSocket send backlog drops new camera-control packets
rather than accumulating more delayed actions. This is backpressure,
not a guarantee of a strict network delivery bound.

## Verification

- Both real simulation implementations are tested for the 499/500 ms
  boundary, all-fighter expiry before hit resolution, accepted move
  continuity, resumed movement, KO/clock discontinuity, and restored
  neutral state.
- The actual RoomHub handler and tick are exercised with a deterministic
  server clock and local SQLite stub, including a 450 ms delayed tick.
  Held input clears exactly at the lease deadline, no extra persistence
  writes occur, and the 120-second directory/write regression remains.
- The actual Node server and two real game protocol clients exercise an
  input stall with sockets still connected, observe neutral guard and
  unchanged position, verify the match timer advances, then resume
  movement without reconnecting. The existing full match suite includes
  countdown, combat, rematch, all packs, and spectators.
- This protects the default authoritative online path. The separate
  opt-in peer-to-peer beta uses another protocol; it is not a release-ready
  substitute. The independent LAN edition and backup remain untouched.
- No Cloudflare deployment, paid resource, real phone camera, or physical
  mobile network has been used.
