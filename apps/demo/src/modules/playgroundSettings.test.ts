// The playground's address: a change of setting rewrites the playground's seven parameters and keeps every other
// parameter of the page, such as the siteKey, devId and freeAnswers that main.tsx reads, so a reload builds the same
// client.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSettings, settingsSearch } from './playgroundSettings.ts';
import type { PlaygroundSettings } from './playgroundSettings.ts';

test('changing theme keeps the client options and every other parameter on reload', () => {
  const search = '?module=inline&siteKey=demo&devId=a%2Bb&freeAnswers=false&utm_source=mail';
  const next = settingsSearch({ ...readSettings(search), theme: 'dark' }, search);
  const params = new URLSearchParams(next);
  assert.equal(params.get('siteKey'), 'demo');
  assert.equal(params.get('devId'), 'a+b');
  assert.equal(params.get('freeAnswers'), 'false');
  assert.equal(params.get('utm_source'), 'mail');
  assert.equal(readSettings(next).theme, 'dark');
});

test('the playground rewrites its own parameters and drops the ones its settings no longer set', () => {
  const search = '?module=popup&lang=xx&attachments=yes&factor=passkey&cosign=30&devId=qa';
  const settings: PlaygroundSettings = { ...readSettings(search), form: 'search', attachments: false, factor: 'none' };
  delete settings.cosignSeconds;
  const next = new URLSearchParams(settingsSearch(settings, search));
  assert.deepEqual([...next], [['module', 'search'], ['lang', 'en'], ['theme', 'light'], ['approval', 'ask'],
    ['devId', 'qa']]);
});

test('a repeated parameter keeps its values in order and an omitted client option stays absent', () => {
  const search = '?module=inline&siteKey=&siteKey=other';
  const next = new URLSearchParams(settingsSearch(readSettings(search), search));
  assert.deepEqual(next.getAll('siteKey'), ['', 'other']);
  assert.equal(next.get('siteKey'), '');
  assert.equal(next.has('freeAnswers'), false);
  assert.equal(next.has('devId'), false);
});
