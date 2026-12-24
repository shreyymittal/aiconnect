import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MISSING_SITE_KEY, warnMissingSiteKey } from './missingSiteKey.ts';

// The module keeps whether the page already warned for the whole test process, so the cases run in this order.
test('a page with a site key writes nothing, and a page without one writes the warning once', () => {
  const written: string[] = [];
  const warn = (message: string) => {
    written.push(message);
  };
  warnMissingSiteKey('tpk_site', warn);
  assert.deepEqual(written, []);

  warnMissingSiteKey(undefined, warn);
  warnMissingSiteKey('', warn);
  warnMissingSiteKey('  ', warn);
  assert.deepEqual(written, [MISSING_SITE_KEY]);
});

test('the warning names the page that gives the key and the option that takes it', () => {
  assert.match(MISSING_SITE_KEY, /https:\/\/tensorpass\.app\/docs\/quickstart\/site-key/);
  assert.match(MISSING_SITE_KEY, /siteKey/);
  assert.match(MISSING_SITE_KEY, /site-key/);
});
