import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { activateRowOnKeyboard } from '../src/lib/keyboard.ts';

function rowEvent(key: string, target: object = rowTarget) {
  let prevented = false;
  const event = {
    key,
    target,
    currentTarget: rowTarget,
    preventDefault: () => {
      prevented = true;
    },
  };
  return { event, wasPrevented: () => prevented };
}

const rowTarget = {};

test('Enter and Space activate a focused row', () => {
  for (const key of ['Enter', ' ']) {
    const { event, wasPrevented } = rowEvent(key);
    let activations = 0;
    activateRowOnKeyboard(event as never, () => {
      activations += 1;
    });
    assert.equal(activations, 1);
    assert.equal(wasPrevented(), true);
  }
});

test('row shortcuts ignore child controls and unrelated keys', () => {
  for (const [key, target] of [
    ['Enter', {}],
    [' ', {}],
    ['ArrowDown', rowTarget],
  ] as const) {
    const { event, wasPrevented } = rowEvent(key, target);
    let activations = 0;
    activateRowOnKeyboard(event as never, () => {
      activations += 1;
    });
    assert.equal(activations, 0);
    assert.equal(wasPrevented(), false);
  }
});
