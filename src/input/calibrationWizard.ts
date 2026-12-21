export interface CalibrationBoardSettings {
  columns: number;
  rows: number;
  squareMillimetres: number;
}

export interface CalibrationFrameQuality {
  laplacianVariance: number;
  meanLuminance: number;
  clippedFraction: number;
  fingerprint: string;
  warnings: string[];
}

export function analyzeCalibrationFrame(rgba: Uint8ClampedArray, width: number, height: number): CalibrationFrameQuality {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 9 || height < 9 || rgba.length !== width * height * 4) {
    throw new Error('Invalid calibration frame dimensions.');
  }
  const luminance = (x: number, y: number) => {
    const offset = (y * width + x) * 4;
    return 0.2126 * rgba[offset] + 0.7152 * rgba[offset + 1] + 0.0722 * rgba[offset + 2];
  };
  let sum = 0, clipped = 0;
  const count = width * height;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const value = luminance(x, y); sum += value;
    if (value < 4 || value > 251) clipped++;
  }
  const meanLuminance = sum / count;
  let laplacianSum = 0, laplacianSquared = 0, samples = 0;
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const center = luminance(x, y);
    const response = 4 * center - luminance(x - 1, y) - luminance(x + 1, y) - luminance(x, y - 1) - luminance(x, y + 1);
    laplacianSum += response; laplacianSquared += response * response; samples++;
  }
  const laplacianVariance = Math.max(0, laplacianSquared / samples - (laplacianSum / samples) ** 2);
  const grid = new Float32Array(9 * 8);
  for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 9; gx++) {
    const x = Math.min(width - 1, Math.floor((gx + 0.5) * width / 9));
    const y = Math.min(height - 1, Math.floor((gy + 0.5) * height / 8));
    grid[gy * 9 + gx] = luminance(x, y);
  }
  let fingerprint = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    fingerprint += grid[y * 9 + x] > grid[y * 9 + x + 1] ? '1' : '0';
  }
  const clippedFraction = clipped / count;
  const warnings: string[] = [];
  if (laplacianVariance < 18) warnings.push('Low edge sharpness; check focus and motion blur.');
  if (meanLuminance < 24) warnings.push('Frame is very dark.');
  if (meanLuminance > 232) warnings.push('Frame is very bright.');
  if (clippedFraction > 0.98 && laplacianVariance < 18) warnings.push('The frame is nearly flat and clipped near black or white.');
  return { laplacianVariance, meanLuminance, clippedFraction, fingerprint, warnings };
}

export function fingerprintDistance(a: string, b: string): number {
  if (a.length !== b.length || !/^[01]*$/.test(a) || !/^[01]*$/.test(b)) return Infinity;
  let distance = 0;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) distance++;
  return distance;
}

export const CALIBRATION_VIEWS = [
  'Center, medium distance, board facing the camera',
  'Move the board toward the left side of the image',
  'Move the board toward the right side of the image',
  'Move the board toward the top of the image',
  'Move the board toward the bottom of the image',
  'Move the board closer to the camera',
  'Move the board farther from the camera',
  'Tilt the board so its left edge is closer to the camera',
  'Tilt the board so its right edge is closer to the camera',
] as const;

export function validBoardSettings(settings: CalibrationBoardSettings): boolean {
  return Number.isInteger(settings.columns) && settings.columns >= 3 && settings.columns <= 50
    && Number.isInteger(settings.rows) && settings.rows >= 3 && settings.rows <= 50
    && Number.isFinite(settings.squareMillimetres) && settings.squareMillimetres >= 0.1 && settings.squareMillimetres <= 1000;
}

export function calibrationCommand(settings: CalibrationBoardSettings, sessionId?: string): string {
  if (!validBoardSettings(settings)) throw new Error('Invalid checkerboard settings.');
  if (sessionId !== undefined && !/^[a-z0-9]+$/.test(sessionId)) throw new Error('Invalid capture session ID.');
  const pattern = sessionId ? `palmstrike-checkerboard-${sessionId}-*.png` : 'palmstrike-checkerboard-*.png';
  return `python3 scripts/calibrate-camera.py --cols ${settings.columns} --rows ${settings.rows} --square-mm ${settings.squareMillimetres} --output camera-calibration.json ${pattern}`;
}
