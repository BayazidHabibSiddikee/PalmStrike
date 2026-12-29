# Camera combat and Ao hand rig recovery

Reported on 29 December: fighter did not attack; both camera tracking and rendered hands appeared broken.

## Confirmed source defects
- The close-guard branch used to precede the punch branches. The old special pose also triggered while a fist was raised or moving, repeated every cooldown, and consumed ordinary strike opportunities even if the game rejected the special for insufficient chi. A deliberate moving fist now takes priority over guard, and special requires both high fists held still for 300ms once per pose. A recognized attack releases the prior provider guard.
- Both exact approved Ao VRM0 models have normalized left-arm rest axes of -X and right-arm axes of +X. The old solver assumed the opposite and applied forward targets in the unrotated VRM0 scene. The solver now measures the actual arm axis, maps authored targets and elbow poles through the VRM0 half-turn, and uses that axis for wrist roll and finger curls. Hand-mounted cosmetic effects follow the measured finger direction too. The original model assets and outfits are unchanged.
- Reduce capture resolution after two repeated 180ms+ processing intervals / frame gaps, before the 260ms continuity window is exceeded. Keep the independent 400ms freshness limit and neutral recovery unchanged.

## Test evidence
- Deterministic landmark-to-GestureEngine-to-WebcamHandProvider-to-InputHub tests: left/right punches from close guard, elevated jab rather than special, single special per hold, release and retrigger; stale/occluded input remains neutral.
- Exact embedded model hierarchies: paired wrists remain ahead of and above hips; middle fingers curl toward the palms. Existing 21-state limb-length and finite-bone checks remain.
- 263 automated tests passed, TypeScript and both production builds passed. The real production model loader fetched the existing pinned assets, decoded textures, and rendered both models with zero WebGL errors in isolated Chromium scene. Real device gesture accuracy, frame rate, and combat responsiveness still require a physical test; simulated landmarks are not evidence of real MediaPipe camera accuracy.
