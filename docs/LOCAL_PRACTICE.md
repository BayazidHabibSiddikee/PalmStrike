# Try without camera

Play → **Try without camera** opens the local Training Village using the selected fighter and game pack. It is a separate, noncompetitive sandbox. No camera prompt, hand-tracking model, server room, voice service, or login is required for its controls. Initial game assets still need to load; this is not a promise of full offline installation.

- Keyboard: WASD or arrows move; J jab, K cross, L heavy, U hold block, I hold strong guard, O special (starts charged; usual charge rules apply afterward).
- Touch: use the labelled direction and attack buttons, hold movement or guard, or tap attacks. Pointer capture handles fingers leaving a button; simultaneous holds are independent.
- Pause or Exit from the control pad. Esc pauses; resume returns to the same practice phase, not a scored duel. Restart from pause resets the practice session. Blur, hidden tabs, pause and settings clear held inputs. Actual gesture training remains the separate **Gesture Training** menu option.

Manual inputs never register in the shared input hub. Activation requires local solo training and no active or pending multiplayer connection. Regular fights, gesture training, daily trials, replay and online retain their prior input behavior. Practice stops the replay recorder and cannot finish a ranked/normal match or persist its scores. The entry cancels queued camera startup and stops an already active camera. Camera controls are disabled within practice.

Validation: unit tests exercise keyboard/touch ownership, edges, cancellation, input phase/mode gates, actual match entry/resume methods in a local object harness, and existing multiplayer regression. Browser touch layout, camera cancellation on physical devices, and FPS must still be tested on actual hardware. No new external services or GPU rental.
