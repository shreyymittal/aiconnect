// The copy both providers read: a code the modules ship gives its words, and any other code a page in JavaScript
// passes, such as a regional tag or a made up one, gives English and one console error, where its copy was
// undefined and the providers threw on its reading direction.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moduleCopyOf } from './ModuleCopyContext.ts';
import { builtInModuleMessages } from './moduleMessages.ts';
import type { Locale } from './pickerMessages.ts';

test('a shipped code gives its own words, and no code gives English', (t) => {
  const error = t.mock.method(console, 'error', () => undefined);
  assert.deepEqual(moduleCopyOf('he'), { locale: 'he', moduleMessages: builtInModuleMessages.he });
  assert.deepEqual(moduleCopyOf(), { locale: 'en', moduleMessages: builtInModuleMessages.en });
  assert.equal(moduleCopyOf('ar', { send: 'أرسل' }).moduleMessages.dir, 'rtl');
  assert.equal(error.mock.callCount(), 0);
});

test('a code the modules do not ship gives English and a console error that names the codes', (t) => {
  const error = t.mock.method(console, 'error', () => undefined);
  const codes = ['ar-EG', 'he-IL', 'zh-TW', 'xx', '', '__proto__', 'constructor'];
  for (const code of codes) {
    const copy = moduleCopyOf(code as Locale, { send: 'Go' });
    assert.equal(copy.locale, 'en', code);
    assert.deepEqual(copy.moduleMessages, { ...builtInModuleMessages.en, send: 'Go' }, code);
  }
  assert.equal(error.mock.callCount(), codes.length);
  assert.equal(error.mock.calls[0].arguments[0], 'AI Connect speaks en, fr, he, ar, zh, not ar-EG.');
});
