# Prioritize camera tracking when the arena competes for resources

The user identified the remaining failure as **tracking slow / freezes**, not merely an unrecognized attack. A cloud Chromium test reached the arena but timed out awaiting two accepted hands even with a mock instantaneous detector. A real pinned MediaPipe worker had previously returned two sets of 21 landmarks but was too slow for live controls on the software-rendering test machine. This does not identify the user's exact hardware bottleneck.

## Changes
- Local processing time, frame cadence, capture size and raw detected hand count are available in the existing camera HUD/settings. Frame age is still enforced before any input; raw counts cannot emit an action.
- Auto/Smooth now use detector timing as well as graphics frame time to prioritize the camera; an emergency tier lowers pixel work further and bypasses optional scene effects. Temporary detector restart retains the tier, avoiding a graphics upgrade during recovery. Cinematic remains explicitly selectable and restores its original graphics budget.
- Explicit software-rendering browsers start at a 320px full-frame capture; the existing adaptive budget can regain detail if fast enough. No cropping or rotation changes; no camera frame leaves the device.
- Optimize only the two exact pinned Ao VRM assets with the supported three-vrm combineSkeletons utility, rather than separate per-mesh skeleton updates. Raw VRM downloads, geometry, clothing, textures, credits, and poses are unchanged.

## Actual asset evidence
The old production loader allocated 28 + 24 independent skeletons with 267 + 258 bone matrices. The new loader consolidates each into one skeleton (111 and 72 bones respectively). An isolated Chromium invariant test on the actual source files posed both arms, sampled 1,614 Dress Style and 1,350 Space Suit world-position coordinates before/after combining the same live meshes, and measured zero difference. A separate cross-load pose comparison was confounded by independent animation timing; it was not used as skin invariance evidence. This is an asset-workload reduction, not a claimed handset FPS improvement.

The MediaPipe model and safety/continuity thresholds are unchanged; camera timing and render contention, not speculative threshold loosening, are addressed. Real-device speed and physical gesture accuracy still need testing.
