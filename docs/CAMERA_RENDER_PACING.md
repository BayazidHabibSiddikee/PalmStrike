# Separate camera lag from scene rendering lag

A slow hand-landmarker result can occur even when scene rendering is cheap. The preceding tracker-priority beta treated both conditions as severe render pressure, spacing draws by 220–400ms. This could make a still-running fight look frozen.

The new pacer uses two independent levels:
- Slow tracker only: a bounded 50ms gap after the preceding completed draw, with at most 100ms before drawing even when inference is pending.
- Actual costly draw: 120–220ms after the preceding completed draw, latched briefly after a costly submission. An event-loop gap following a cheap draw does not by itself imply expensive graphics.
- Normal tracking and explicit Cinematic retain the normal draw path.

Deadlines are anchored to completed draws. Repeated pending-worker callbacks cannot postpone them forever. The measured submission duration, gap and submitted draws/sec are available beside local camera timing in the existing settings/preview; these are not GPU presentation FPS, and nothing is uploaded.

The controller changes only rendering cadence. The same graphics budget, pinned Ao models, hand classification/identity, 400ms freshness cutoff, 3-frame recovery and neutral no-hand simulation remain intact.

Controlled synthetic 10s scheduling comparison (same pending camera schedule and equal render cost):
- Cheap 6ms submissions: 41 old draws versus 94 new draws; maximum completion gap 240ms versus 112ms.
- Costly 110ms submissions: 21 versus 42 draws; maximum gap 495ms versus 255ms.

These numbers validate policy behavior, not physical-device FPS or accuracy. A real-device observation remains necessary.
