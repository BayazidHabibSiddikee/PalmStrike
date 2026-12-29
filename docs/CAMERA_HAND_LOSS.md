# Keep the fight running when hands leave view

A live camera can return zero hands, or return a successful result too late to use. Neither means the camera is disconnected. Before this fix, slow successful readings caused a blocking recovery modal and after twelve seconds could close the live camera; resuming demanded visible hands. This turned an ordinary hand-loss episode into a soft lock.

- Normal hand loss and slow/restarting tracking now clear held/buffered input without changing the active game phase or round clock. The player sees the existing camera preview status (SHOW HANDS / TRACKING SLOW).
- A successful detector result refreshes its liveness deadline even when late or empty. A frame older than 400ms still cannot produce actions or satisfy the initial entry gate. Three consecutive fresh results are still required to leave data recovery; reacquired hands never inherit old velocity.
- Only a genuinely disconnected, stopped or nonresponding camera can pause offline combat; a real failure remains a bounded retry, with no stale input. The server/peer clock is never paused by a local camera.
- Manual Pause, Resume and Escape use one existing-round policy. Resume works with a live camera and no hands, while a new fight still requires initial hand readiness. Title cancellation and landscape gating remain intact.

Regression checks cover a simulated minute of empty frames followed by a real gesture classification; repeated late results beyond the old 12-second deadline followed by fresh recovery; no auto-pause during transient tracking or worker restart; explicit terminal failure and retry; manual pause/resume with no hands and remote clock behavior. The browser fixture uses a native fake camera and deterministic local worker results, not actual hand-recognition accuracy.
