// Must match scripts/hand-ai-manifest.json and the locked npm runtime.
// Bump the versioned directory in tandem with any changed runtime/model bytes.
// Assets are generated and hash-verified at build time, not fetched from a
// third party when opening the webcam. Only the selected WASM variant loads.
export const HAND_TRACKER_VERSION = '0.10.35';
export const HAND_TRACKER_ROOT = `/hand-ai/${HAND_TRACKER_VERSION}`;
export const HAND_MODEL_PATH = `${HAND_TRACKER_ROOT}/hand_landmarker.task`;
export const HAND_WASM_PATH = `${HAND_TRACKER_ROOT}/wasm`;
