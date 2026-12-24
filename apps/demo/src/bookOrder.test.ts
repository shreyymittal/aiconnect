// The demo's book orders: a copy count sent as a number or a numeric string is accepted, and a count of the
// wrong type or outside the allowed range answers an error the model can correct. No count, or null, means one.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readOrder } from './bookOrder.ts';

for (const copies of [true, false, [2], { copies: 2 }]) {
  test(`a copy count of ${JSON.stringify(copies)} is an error`, () => {
    assert.deepEqual(readOrder({ title: 'Piranesi', copies }), {
      error: 'copies must be a whole number from 1 to 5.',
    });
  });
}

test('a missing, null, numeric or numeric string count keeps its meaning and invalid counts are errors', () => {
  const title = 'Piranesi';
  assert.deepEqual(readOrder({ title }), { title, copies: 1 });
  assert.deepEqual(readOrder({ title, copies: null }), { title, copies: 1 });
  for (const copies of [1, 2, 3, 4, 5]) {
    assert.deepEqual(readOrder({ title, copies }), { title, copies });
  }
  assert.deepEqual(readOrder({ title, copies: '3' }), { title, copies: 3 });
  for (const copies of [0, 6, 2.5, Number.NaN, 'abc', '', ' ']) {
    assert.deepEqual(readOrder({ title, copies }), {
      error: 'copies must be a whole number from 1 to 5.',
    });
  }
});
