import assert from 'node:assert/strict';
import test from 'node:test';
import { KeyboardTouchProvider } from '../src/input/keyboardTouchProvider.ts';
import { MoveType } from '../src/types.ts';

test('keyboard controls produce independent movement, guard and edge actions', () => {
  const keyboard = new KeyboardTouchProvider();
  keyboard.setEnabled(false);
  keyboard.setKeyState('KeyJ', true);
  assert.equal(keyboard.poll(0, 0), null);
  keyboard.setEnabled(true);
  for (const code of ['KeyW', 'KeyD', 'KeyL', 'KeyJ', 'KeyJ', 'KeyK', 'KeyV']) keyboard.setKeyState(code, true);
  const frame = keyboard.poll(0, performance.now())!;
  assert.equal(frame.moveX, 1);
  assert.equal(frame.moveZ, 1);
  assert.equal(frame.guardHeld, true);
  assert.deepEqual(frame.actions.map(event => event.action), [MoveType.LEFT_PUNCH, MoveType.RIGHT_PUNCH, MoveType.KICK]);
  assert.equal(keyboard.poll(0, performance.now())!.actions.length, 0);
  keyboard.setKeyState('KeyL', false);
  assert.equal(keyboard.poll(0, performance.now())!.guardHeld, false);
  keyboard.clearKeys();
  const cleared = keyboard.poll(0, performance.now())!;
  assert.equal(cleared.moveX, 0);
  assert.equal(cleared.moveZ, 0);
  keyboard.setKeyState('KeyJ', true);
  keyboard.clearKeys();
  assert.equal(keyboard.poll(0, performance.now())!.actions.length, 0);
});
