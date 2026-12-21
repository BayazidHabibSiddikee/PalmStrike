import init, { default_chess_config, default_chessboard_params, detect_chessboard, rgba_to_gray } from '@vitavision/calib-targets';

interface DetectRequest {
  id: number;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  columns: number;
  rows: number;
  rgba: Uint8ClampedArray;
}

let ready: Promise<void> | undefined;
let config: ReturnType<typeof default_chess_config>;
let params: ReturnType<typeof default_chessboard_params>;

self.onmessage = (event: MessageEvent<DetectRequest>) => {
  const request = event.data;
  void (ready ??= init().then(() => {
    config = default_chess_config();
    params = default_chessboard_params();
  })).then(() => {
    const started = performance.now();
    const rgba = new Uint8Array(request.rgba.buffer, request.rgba.byteOffset, request.rgba.byteLength);
    const gray = rgba_to_gray(rgba, request.width, request.height);
    const found = detect_chessboard(request.width, request.height, gray, config, params);
    const corners: Array<{ x: number; y: number; u: number; v: number; score: number }> = found?.corners.length === request.columns * request.rows
      ? found.corners.map((corner: { position: [number, number]; grid: { u: number; v: number }; score: number }) => ({ x: corner.position[0], y: corner.position[1], u: corner.grid.u, v: corner.grid.v, score: corner.score }))
        .sort((a: { u: number; v: number }, b: { u: number; v: number }) => a.v - b.v || a.u - b.u)
      : [];
    self.postMessage({ id: request.id, sourceWidth: request.sourceWidth, sourceHeight: request.sourceHeight,
      width: request.width, height: request.height, columns:request.columns, rows:request.rows,corners, cellSize: found?.cell_size ?? null,
      durationMs: performance.now() - started });
  }).catch((error: unknown) => {
    self.postMessage({ id: request.id, error: error instanceof Error ? error.message : String(error) });
  });
};
