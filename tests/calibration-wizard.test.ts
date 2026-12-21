import test from 'node:test';
import assert from 'node:assert/strict';
import { CALIBRATION_VIEWS, calibrationCommand, validBoardSettings } from '../src/input/calibrationWizard.ts';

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
