export interface CalibrationBoardSettings {
  columns: number;
  rows: number;
  squareMillimetres: number;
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
