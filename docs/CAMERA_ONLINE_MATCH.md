# Camera-driven online room regression

This stage fixes an actual integration bug found in the browser. The
Online Rooms modal shared the character-studio overlay flag, which
prevented the existing lightweight camera preflight from running.
While the modal was open in Chromium/SwiftShader, real hand worker
results arrived about 1.5–2.2 seconds late and were correctly rejected
by the 400 ms freshness gate. A blank camera was correctly unable to
create a fighter room, but a hand could not acquire readiness either.

The online lobby is now distinguished from the live character studio:
opening the lobby retains the low-cost title camera preflight. Real
studio/tutorial rendering and XR stay unchanged. A match paused solely
for camera recovery may similarly skip background rendering until the
camera is ready; normal player pause does not change. A server match
clock continues on the authoritative server and expired held controls
still go neutral under the prior 500 ms lease.

## Reproducible actual browser / local multiplayer check

`scripts/check-camera-online-match.cjs` uses the existing pinned Google
MediaPipe test photo [thumb_up.jpg](https://storage.googleapis.com/mediapipe-assets/thumb_up.jpg),
whose SHA-256 is checked. The photo is downloaded separately for private
testing, not bundled with the game. No real camera recording, face,
personal data, test landmarks or host-side keyboard attacks are used.
The actual game sees a native canvas-backed MediaStream. A moving
single photo exercises actual landmarker inference and punch mapping;
two separated mirrored photos exercise actual two-hand movement.
This is a synthetic transform of an image, not a human-motion accuracy
benchmark. The second player is a separate virtual WebSocket opponent,
not another camera-equipped phone.

Build the game for the local server and run from the same network
namespace as the browser:

```sh
VITE_ARENA_URL=same-origin bun run build
NODE_ENV=production PORT=4173 bun server.ts
# In the same environment, with Chromium/Playwright available:
PALMSTRIKE_HAND_FIXTURE=/absolute/path/to/thumb_up.jpg node scripts/check-camera-online-match.cjs
```

Use the Playwright module/executable/flags described in
[LOCAL_WEBCAM_AI.md](LOCAL_WEBCAM_AI.md). The script refuses non-loopback
origins and blocks external HTTP traffic. It observes the actual game
WebSocket frames; it does not inject combat controls into the camera
player. Only the separate virtual opponent sends protocol-controlled
movement to position itself for the test.

## Verified final result

Real Chromium 158 / SwiftShader, 740×390 landscape lobby and 480×270
active play:

- Blank-camera create-room request: no fighter room created.
- First positive lobby result after the fix: 139.6 ms (another run:
  118.3 ms), followed by three fresh observations and a real room.
- Actual browser created an anonymous 1v1 room, independent virtual
  opponent joined, and three-second authoritative countdown completed
  without damage or premature camera-driven attacks.
- A real camera-derived punch packet reached the server; opponent HP
  decreased from 100 to 91 with hit attribution to the camera fighter.
- Actual two-hand detection transmitted normalized movement and changed
  the authoritative fighter position, observed by the independent peer.
- Removing the image produced zero hands and neutral movement, without
  disconnecting the match; old results over the freshness deadline
  remained rejected.
- Explicit exit returned the opponent to the lobby without awarding a
  false victory. Camera shutdown stopped the native track.
- Only gameplay controls are transmitted, not video, landmarks or audio.

This demonstrates a full camera-to-authoritative-combat path and safe
exit, not a full best-of-three victory through physical hand gestures.
Separate protocol regression covers complete rounds, victory, rematches,
all packs and spectator behavior. Actual two-phone play, physical
gesture accuracy, battery/thermal conditions, and device FPS still need
real hardware; no paid GPU, external service or deployment was used.
