// Optional, same-page adapter for PalmStrike's actual NormalizedInputFrame
// contract. Does not request camera access or transmit video or coordinates.
const ACTIONS = Object.freeze({
  left_punch: "LEFT_PUNCH", right_punch: "PUNCH",
  heavy_strike: "KICK", block: "BLOCK",
  strong_guard: "BLOCK", special: "CHI"
});
export function makeRigBridge(send, clock = () => performance.now()) {
  let sequence = 0;
  const processed = new Map();
  return frame => {
    const now = clock();
    if (!frame || !Number.isFinite(now) || !Number.isFinite(frame.timestamp)
        || now - frame.timestamp > 350 || now < frame.timestamp) return 0;
    let count = 0;
    for (const e of Array.isArray(frame.actions) ? frame.actions : []) {
      if (!e || e.sourceKind !== "webcam" || e.pressed !== true
          || typeof e.action !== "string" || !Object.hasOwn(ACTIONS, e.action)
          || !Number.isFinite(e.timestamp) || now - e.timestamp > 350
          || now < e.timestamp) continue;
      const key = e.sourceId + ":" + e.action;
      if ((processed.get(key) ?? -Infinity) >= e.timestamp) continue;
      processed.set(key, e.timestamp);
      send(JSON.stringify({v: 1, seq: ++sequence, action: ACTIONS[e.action], age_ms: now - e.timestamp}));
      count++;
    }
    return count;
  };
}
