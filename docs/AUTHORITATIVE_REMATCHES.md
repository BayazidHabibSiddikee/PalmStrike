# Authoritative rematches

The existing Play Again button now starts a fresh match in the same room on both the local and Cloudflare backends. Only the host can start a lobby or restart an ended match, with at least two fighters and both teams represented outside Royale. Spectators retain their role. Active matches cannot be restarted.

- The server assigns a fresh match ID and retains monotonic event/spell IDs across rematches. New clients stamp their input with match and round identity; stale stamped packets are ignored, and the three-second countdown never buffers an attack. Older clients may omit the new stamps for protocol compatibility.
- Each new match resets HP, Chi, posture, kills/deaths, scores, position, velocities, actions, timers, events and projectiles. Round transitions retain match statistics as before.
- The game clears old celebration/impact effects and snaps existing rigs to authoritative spawn coordinates; it keeps loaded VRMs, camera requirement and spectator privacy. The lobby offers Play Again after an ended match.
- On the Worker, terminal history recording is serialized before a rematch can begin. The previous simulation timer is stopped before any awaited history call; an old finishing tick cannot clear a new match's timer or set its recorded flag. Retries reuse a single captured history payload with the prior match ID. The directory's existing unique match ID makes repeat recording idempotent. The existing history write can still fail in an outage; this is not a crash-proof accounting or delivery guarantee.
- No new periodic cloud requests, paid services, or GPU requirements. No change to combat damage, spell scoring or the existing directory heartbeat.

Verification uses the actual local WebSocket client and server with host, guest and spectator, checking a best-of-three duel, rematch, stale input rejection and a new event on every connection. The local Worker-class harness uses SQLite and deliberately delays the previous match recording, checking that the next match cannot inherit its history or state. Actual deployed Worker and physical webcam/device play still require testing.
