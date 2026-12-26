import assert from 'node:assert/strict';
import test from 'node:test';
import { bindReplaySeekControl } from '../src/game/replaySeekControl.ts';

function pointer(type: string, pointerId: number, button = 0) {
  return Object.assign(new Event(type), { pointerId, button, isPrimary: true });
}

test('replay dragging ends after release outside the slider or a canceled touch', () => {
  const input = Object.assign(new EventTarget(), { value: '0' });
  const windowTarget = new EventTarget();
  const control = bindReplaySeekControl(input as unknown as HTMLInputElement, () => {}, windowTarget);
  input.dispatchEvent(pointer('pointerdown', 4));
  assert.equal(control.isSeeking(), true);
  windowTarget.dispatchEvent(pointer('pointerup', 5));
  assert.equal(control.isSeeking(), true);
  windowTarget.dispatchEvent(pointer('pointerup', 4));
  assert.equal(control.isSeeking(), false);
  input.dispatchEvent(pointer('pointerdown', 6));
  windowTarget.dispatchEvent(pointer('pointercancel', 6));
  assert.equal(control.isSeeking(), false);
  input.dispatchEvent(pointer('pointerdown', 7));
  windowTarget.dispatchEvent(new Event('blur'));
  assert.equal(control.isSeeking(), false);
  control.dispose();
});

test('input and change seek once, while keyboard and standalone changes still work', () => {
  const input = Object.assign(new EventTarget(), { value: '2.5' });
  const windowTarget = new EventTarget();
  const seeks: number[] = [];
  const control = bindReplaySeekControl(input as unknown as HTMLInputElement, seconds => seeks.push(seconds), windowTarget);
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('change'));
  input.value = '3';
  input.dispatchEvent(new Event('change'));
  input.value = '4';
  input.dispatchEvent(new Event('input'));
  assert.deepEqual(seeks, [2.5, 3, 4]);
  control.dispose();
  input.dispatchEvent(new Event('input'));
  assert.deepEqual(seeks, [2.5, 3, 4]);
});
