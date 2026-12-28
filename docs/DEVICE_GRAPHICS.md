# Device graphics presets

PalmStrike is a browser game. The player device renders Three.js graphics and runs hand recognition locally (MediaPipe GPU delegate with CPU initialization fallback); the server exchanges game state. There is no cloud-rendering or cloud-GPU dependency. These changes do not provision services, change Cloudflare deployment, alter billing, or make additional AI requests.

Settings → Graphics:
- Auto (default): caps DPR at 1.25 on constrained devices and 1.5 otherwise. The existing local Blood/WASM governor can reduce drawing resolution during sustained frame pressure, then recover. It uses 1024px or 2048px shadows depending on device capability.
- Smooth: fixed ≤0.85 DPR, ≤512px directional shadow map. The 3D models, animations, materials, lighting, input, multiplayer, and fight rules are unchanged.
- Cinematic: fixed ≤1.25/1.5 DPR with 2048px shadows on devices reporting sufficient texture support, otherwise ≤1024px. No frame-time governor in fixed manual modes. This is a quality choice, not a guarantee of fast frames.

At equal CSS viewport sizes, a high-density phone with the Auto initial 1.25 DPR uses about 54% fewer drawing-buffer pixels in Smooth (0.85² / 1.25² ≈ 46%). A 512² directional shadow map has 75% fewer texels than 1024², or 93.75% fewer than 2048². These are workload estimates, not measured FPS or GPU memory usage; camera tracking, geometry, draw calls, and thermal throttling can still bottleneck gameplay.

Profiles persist locally; old saves default to Auto. Switching to Auto resets sampling history. Graphics changes deferred during XR apply on return to regular desktop/mobile view. WebGL context restoration retains selected drawing resolution. No paid services involved.

Validation: pure budget and storage tests; actual Three.js directional-light object test; optional Blood governor tests; default and motion-beta builds; existing local authoritative multiplayer smoke. Still requires real device/browser visual inspection, frame-time and sustained performance measurement, and camera tests. Do not infer a public-release readiness result from these tests.
