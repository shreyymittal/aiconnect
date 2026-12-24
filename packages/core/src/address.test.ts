// An address is read without `URL.parse`, which WebKit before Safari 18 does not have: a page address, a
// relative one against its base, and words that name no address at all.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsedAddress } from './address.ts';

test('an address reads whole, a relative one against its base, and words that name none read as null', () => {
  const descriptor = Object.getOwnPropertyDescriptor(URL, 'parse');
  Reflect.deleteProperty(URL, 'parse');
  try {
    assert.equal(parsedAddress('https://shop.example/books#draft')?.hash, '#draft');
    assert.equal(parsedAddress('/card.json', 'https://shop.example/books')?.href, 'https://shop.example/card.json');
    assert.equal(parsedAddress('not an address'), null);
    assert.equal(parsedAddress('/card.json'), null);
  } finally {
    if (descriptor) {
      Object.defineProperty(URL, 'parse', descriptor);
    }
  }
});
