# Camera-first anonymous avatar play

PalmStrike is a gesture-controlled virtual fighting game. The camera is the primary controller, not a video call. The optional unscored keyboard/touch dojo is collapsed under local controls and cannot join multiplayer.

## Privacy boundary
- The explicit Enable Camera / match start action requests a front-facing video-only stream at an ideal 320×240. MediaPipe Hand Landmarker runs in the player browser (GPU delegate where supported, CPU fallback); model and WASM downloads come from the existing Google/jsDelivr endpoints. No rented GPU, remote image inference, or new paid service is used.
- Battle preview paints a dark background and hand skeleton, not raw webcam pixels. The explicitly opened settings calibration view may show a mirrored local video preview. Closing it clears the canvas immediately; stopping capture clears both the preview and the local brightness sampling canvas.
- Authoritative multiplayer sends a fixed set of numeric movement axes, action, guard and sequence fields; the direct-peer beta sends avatar pose and virtual actions. The camera stream is not attached to either network transport. Voice is a separate opt-in microphone-only connection; leave voice off for identity privacy.
- This is avatar-based pseudonymity, not guaranteed network anonymity: a chosen nickname, persistent random player ID and IP/connection metadata can identify or correlate sessions. Use a nickname rather than a real name. Remote rivals see your avatar and game events, not the webcam image. Camera permission is not proof of a human player and does not prevent modified clients from cheating.

## Lifecycle and recovery
- Permission is obtained on the click before lazily loading the tracking module. An abandoned, failed, or late capture is closed even when the module import has not finished.
- A superseded startup cannot stop the newer camera or replace its detector; a late detector is closed. CPU fallback runs only if the request is still current. Unplugged/ended video tracks clear input and report a camera error.
- Hiding the page or page navigation cancels capture. Returning requires an explicit camera action. This does not pause an authoritative multiplayer server for other players.
- Frozen frames or repeated detection failures neutralize local movement and guards after 400 ms. A returning hand does not inherit pre-loss velocity. Network serialization stays unchanged.
- Automated tests exercise delayed permission, overlapping video/detector startup, GPU→CPU fallback, disconnection, frozen frames, local preview and stale provider queues. These use fake camera streams and detector results; they do not establish real gesture recognition accuracy.

## Device acceptance
On two real browsers or phones over HTTPS:
1. Enable camera, close permission or disable during model initialization, then re-enable. Verify camera indicator shuts off after cancellation.
2. Verify no webcam image appears during a match; open settings and verify local calibration image, then close it. Leave voice off.
3. Create and join a room with nicknames, start a countdown, verify avatars react to gestures on both devices.
4. Freeze/remove camera or hide a tab while moving/blocking; verify local input releases and returning requires camera re-enable.
5. Test dim light, partial occlusion, both hands, phone orientation, CPU fallback and sustained responsiveness. Record only consented test results, not raw video.
6. Check the actual browser network traffic for unexpected media or image transfers.

No deployment, billing changes, or physical camera tests are claimed by this source branch.

## Camera readiness (follow-up)
- A loaded camera/model is not treated as ready for a new fight. Three distinct tracked hand frames, with gaps no greater than 400 ms, are required locally before entering a scored solo match, joining/creating a fighter room, or requesting a match start. One visible hand is sufficient; two are recommended for movement. This is readiness, not biometric identity or anti-cheat verification.
- Gesture training can start as soon as the camera is initialized to help the player learn. Spectators may join without camera access.
- Home and server lobby display clear permission, loading, hand-detection and ready messages. A pending join is cancelled if its lobby is dismissed. When local camera readiness is lost, new entry waits for fresh frames; server-authoritative matches are not paused for other participants.
- The automated readiness tests exercise the actual game entry gate with a deterministic clock. They do not measure physical-camera performance or enforce readiness for remote clients on the Worker server.
- The chosen lobby nickname is captured at the Join or Create click and sent in place of the saved fighter-profile name. Names in the server roster are rendered as plain text. A host's lobby stays visible until the server confirms that the match has started.
