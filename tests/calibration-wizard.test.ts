import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCalibrationFrame, CALIBRATION_VIEWS, calibrationCommand, fingerprintDistance, validBoardSettings } from '../src/input/calibrationWizard.ts';

function checkerboard(width = 72, height = 64): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const value = Math.floor(x / 8) % 2 === Math.floor(y / 8) % 2 ? 220 : 35;
    const offset = (y * width + x) * 4;
    pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = value; pixels[offset + 3] = 255;
  }
  return pixels;
}

test('guided calibration covers positions, distance and two board tilts', () => {
  assert.equal(CALIBRATION_VIEWS.length, 9);
  assert.match(CALIBRATION_VIEWS[0], /Center/);
  assert.ok(CALIBRATION_VIEWS.some(view => /closer/.test(view)));
  assert.ok(CALIBRATION_VIEWS.some(view => /farther/.test(view)));
  assert.equal(CALIBRATION_VIEWS.filter(view => /Tilt/.test(view)).length, 2);
});

test('checkerboard settings are bounded and command preserves measured board geometry', () => {
  assert.equal(validBoardSettings({ columns: 9, rows: 6, squareMillimetres: 25 }), true);
  assert.equal(validBoardSettings({ columns: 2, rows: 6, squareMillimetres: 25 }), false);
  assert.equal(validBoardSettings({ columns: 9.5, rows: 6, squareMillimetres: 25 }), false);
  assert.equal(validBoardSettings({ columns: 9, rows: 6, squareMillimetres: Infinity }), false);
  assert.equal(validBoardSettings({ columns: 9, rows: 6, squareMillimetres: 0.05 }), false);
  assert.match(calibrationCommand({ columns: 9, rows: 6, squareMillimetres: 25 }), /--cols 9 --rows 6 --square-mm 25/);
  assert.match(calibrationCommand({ columns: 9, rows: 6, squareMillimetres: 25 }, 'runabc'), /palmstrike-checkerboard-runabc-\*\.png/);
  assert.throws(() => calibrationCommand({ columns: 9, rows: 6, squareMillimetres: 25 }, '../unsafe'));
});

test('frame checks flag blur, darkness and saturation and fingerprint repeated views', () => {
  const sharp = analyzeCalibrationFrame(checkerboard(), 72, 64);
  assert.ok(sharp.laplacianVariance > 18);
  assert.equal(sharp.warnings.length, 0);
  const repeated = analyzeCalibrationFrame(checkerboard(), 72, 64);
  assert.equal(fingerprintDistance(sharp.fingerprint, repeated.fingerprint), 0);
  const blank = new Uint8ClampedArray(72 * 64 * 4);
  for (let i = 0; i < blank.length; i += 4) { blank[i] = blank[i + 1] = blank[i + 2] = 8; blank[i + 3] = 255; }
  const blurred = analyzeCalibrationFrame(blank, 72, 64);
  assert.ok(blurred.warnings.some(warning => warning.includes('sharpness')));
  assert.ok(blurred.warnings.some(warning => warning.includes('dark')));
  const saturated = new Uint8ClampedArray(72 * 64 * 4);
  for (let i = 0; i < saturated.length; i += 4) saturated[i] = saturated[i + 1] = saturated[i + 2] = saturated[i + 3] = 255;
  assert.ok(analyzeCalibrationFrame(saturated, 72, 64).warnings.some(warning => warning.includes('clipped')));
  assert.equal(fingerprintDistance(sharp.fingerprint, 'bad'), Infinity);
  assert.throws(() => analyzeCalibrationFrame(new Uint8ClampedArray(4), 1, 1));
});
