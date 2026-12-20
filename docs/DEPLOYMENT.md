# Deployment requirements

PalmStrike's camera and microphone flows require a secure browser context. Serve the frontend over HTTPS (localhost is exempt for local development). A plain HTTP public deployment will prevent `getUserMedia()` and the camera/microphone controls will fail even when the rest of the page loads.

The browser's default authoritative arena service is `https://palmstrike-arena.palmstrike-bhs04.workers.dev`; override it at build time with `VITE_ARENA_URL` when deploying a different Worker. The service must permit HTTPS API requests and WSS upgrades at `/ws/arena`, and its Durable Object namespace must be bound. The static frontend must keep `/animations/*`, `/models/*`, `/vrm/*`, and `/mediapipe/*` available at the paths in the application. The MediaPipe model and WASM files are shipped locally so camera startup does not rely on external model CDNs. The CI production smoke test fetches representative MediaPipe files from the built server.

Local checks cover source types, asset structure, production build, bundle budget, and server health. They do not establish cross-device combat, voice, camera permission on every browser, TURN reachability, or production frontend configuration. Verify those against the actual HTTPS deployment before advertising public multiplayer as available.
