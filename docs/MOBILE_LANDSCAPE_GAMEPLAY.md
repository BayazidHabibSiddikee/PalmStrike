# Phone landscape gameplay

PalmStrike is now landscape-first for phones and compact coarse-pointer
touchscreens (screen short side ≤ 820 CSS px). The title, settings and
camera tutorial remain usable upright; desktops and large touch devices
can still choose arbitrary window sizes. The decision uses actual viewport
dimensions and a live coarse-pointer query, not UA sniffing.

## Player flow

- Tap a fight/training/practice entry in portrait: the rotate dialog appears
  before match simulation or webcam permission. On rotating, **Continue**
  is an explicit user gesture; Cancel discards the pending action. The app
  does not assume a browser can force landscape on iOS/Android.
- Returning upright during a local match freezes simulation, countdown,
  replay recording and combat inputs. Returning sideways resumes the same
  round, without restarting or awarding a result. Held keys, queued hand
  gestures and guard state are released on orientation changes; a short
  300 ms post-rotation guard discards stale input.
- On an active online match, the authoritative/host round clock continues,
  the rotated player's movement and combat input are neutralized, and the
  prompt explains that the match is still running. The user may explicitly
  exit via the same existing leave/title path. Watch-only spectators may
  still use portrait. New fighter room/join/start/team requests use the
  orientation gate.
- Webcam permission and optional local controls are separate. The rotate
  prompt itself never enables the webcam or microphone. In landscape,
  the compact left/right practice controls preserve the central battle area.

## Verification

`bun run test:visual-quality` includes phone vs desktop orientation policy,
actual game orientation transition/input neutralization, and offline versus
online clock behavior. 181 tests passed. The actual Chromium with emulated
touch viewport (390×740, rotated to 740×390) passed the browser script:

1. Portrait Enter Arena shows the gate; camera requests remain zero.
2. Cancel returns to the upright title. Portrait practice also gates.
3. Rotate; the match still waits for Continue. Tap Continue in landscape:
   every practice button center is reachable.
4. Rotate upright during the fight: HP stays unchanged and the underlying
   game HUD is inert. Rotate sideways: the same practice session resumes.
5. Rotate again and Exit match: safe return to responsive title.

The actual browser test uses unscored local practice and an instrumented
camera-request counter; it does not claim physical phone testing, real
webcam tracking, or online matchmaking on a rotated phone. The host/server
logic is unchanged; the online neutral-input behavior is covered by tests.

Run `scripts/check-landscape-browser.cjs` with the local production server
and Playwright/Chromium using configuration described in
[BROWSER_DEVICE_READINESS.md](BROWSER_DEVICE_READINESS.md).

The final source was retested through the live Chromium orientation script:
all four transition/cancel checks passed without browser script/WebGL
errors. The local multiplayer regression also passed room joins, countdown,
synchronized damage, rematches, spectator handling and cleanup. Both
production builds remain within their bundle budgets.
