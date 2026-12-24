// The reading of a site's language tag by the modules and by the stand in button: a code the modules ship as
// written, else the language before the first - or _. Every Chinese tag gives the simplified copy, as the wallet
// gives it to a browser in Chinese of any script since 12 November 2026, so a later reading by script would fail
// here first.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { builtInModuleMessages } from '@tensorpass/aiconnect-react';
import { builtInLauncherMessages } from '@tensorpass/aiconnect-react/launcher';
import { spokenLanguage } from './languageTag.ts';

test('a Chinese tag of any script or region gives the simplified copy', () => {
  for (const tag of ['zh-TW', 'zh-Hans-CN', 'zh-Hant', 'zh-HK', 'zh_CN']) {
    assert.equal(spokenLanguage(tag, builtInModuleMessages), 'zh', tag);
    assert.equal(spokenLanguage(tag, builtInLauncherMessages), 'zh', tag);
  }
});

test('a tag of a language the modules do not ship gives no language', () => {
  for (const tag of ['xx-YY', 'xx', 'de-AT', '', '__proto__', 'constructor']) {
    assert.equal(spokenLanguage(tag, builtInModuleMessages), undefined, tag);
    assert.equal(spokenLanguage(tag, builtInLauncherMessages), undefined, tag);
  }
});

test('the stand in button reads ar-EG as the Arabic copy, drawn right to left', () => {
  const copy = builtInLauncherMessages[spokenLanguage('ar-EG', builtInLauncherMessages) ?? 'en'];
  assert.equal(copy, builtInLauncherMessages.ar);
  assert.equal(copy.dir, 'rtl');
});
