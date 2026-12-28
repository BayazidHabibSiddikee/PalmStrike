# Two-camera duel regression and physical-device checklist

This extends the single-browser/virtual-opponent test with **two independent
Chromium instances**, each running the real PalmStrike UI, camera worker,
MediaPipe model, independent canvas-backed MediaStream, and actual
authoritative WebSocket client. The two camera streams use the same
hash-pinned public test hand photo with independent image transformations,
not a person's physical webcam. No landmark result, combat input, or
opponent protocol packet is manufactured by the test.

Run the local rehearsal using the project-original fighters:

```sh
PALMSTRIKE_HAND_AI_OFFLINE=1 VITE_ARENA_URL=same-origin bun run build:rehearsal
NODE_ENV=production PALMSTRIKE_REHEARSAL=1 PORT=4173 bun server.ts
```

In the same local development environment, with Playwright/Chromium available:

```sh
PALMSTRIKE_REHEARSAL=1 PALMSTRIKE_HAND_FIXTURE=/path/to/thumb_up.jpg bun run test:two-camera-duel
```

The fixture is the public Google MediaPipe Hand Landmarker example image
(`https://storage.googleapis.com/mediapipe-assets/thumb_up.jpg`, SHA-256
`5d673c081ab13b8a1812269ff57047066f9c33c07db5f4178089e8cb3fdc0291`).
The script rejects any other photo, uses only a loopback server, blocks
external HTTP and checks that outgoing input messages carry neither
landmarks nor audio/video. The photo is not shipped with PalmStrike.

Checks:
- Separate camera preflights; blank host cannot create, blank guest cannot
  join the fighter roster. Visible hands enable the actual create/join UI.
- Independent server player identities in the same six-character room.
- Three-second countdown freezes damage and attack input.
- Each client's actual two-hand tracking produces movement and the
  authoritative server changes that fighter's position.
- Each client's actual hand gesture produces a punch recognized by the
  server, with an attributed hit and HP change synchronized to the other.
- Removed hands neutralize movement and guard independently.
- Departure returns the other player to the same lobby without a false
  victory. Closing the lobby via Escape does not itself leave the room.
- Explicit camera shutdown ends native tracks; both leaving removes room.

## Before physical release

This is **not** a physical two-phone or webcam-accuracy test. Run a manual
test on two separate phones or computers using an authorized HTTPS preview.
Do not expose a private development host directly to the internet or bypass
browser certificate checks. Keep the separate LAN backup untouched; the
older LAN edition has its own host/TLS setup in docs/LAN_EDITION.md on that
branch. The current rehearsal can be tested locally without a bill; a
reachable, trusted HTTPS preview must be arranged before remote phone tests.

1. Landscape, Smooth graphics, start each camera independently; test poor
   lighting and another person's hand shapes, without providing photos to
   any third-party service.
2. Join by code, verify a blank/dropped camera cannot engage in combat,
   countdown matches, and both players can independently punch, move, guard,
   and trigger game abilities using the in-game gesture tutorial.
3. Put one phone in background or disconnect Wi-Fi, confirm neutral inputs
   and no stuck guard; return to the game. Check exit/home and camera
   indicators turn off as expected.
4. Complete and rematch a best-of-three. Record any camera recognition
   errors, latency, device model, graphics settings, and sustained frame
   timing; avoid treating software-renderer FPS as phone FPS.
5. Confirm no unexpected remote inference or paid services. Keep actual
   public release gated by verified assets and device results.

No deployment, registered domains, subscriptions, or rented GPU are
required by this automatic test.
