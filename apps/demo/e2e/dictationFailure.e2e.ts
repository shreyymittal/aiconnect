// A dictation that cannot start, in the question box of the chat and in the search bar: the dictation bar leaves, and
// the module says why in an alert, so a visitor who blocked the microphone learns how to allow it. The next dictation
// takes the message away. The browser's microphone request is played, so each failure is the one a browser reports.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const FAILURES = [
  {
    failure: 'the visitor blocked the microphone',
    name: 'NotAllowedError',
    words: 'Allow the microphone for this site in your browser\'s address bar, then try again.',
  },
  {
    failure: 'the device has no microphone',
    name: 'NotFoundError',
    words: 'The dictation did not go through. Type your question or try again.',
  },
];

// The first microphone request fails as the browser reports it, and the next one waits for the visitor's answer.
async function playMicrophone(page: Page, name: string) {
  await page.addInitScript((errorName) => {
    let requests = 0;
    navigator.mediaDevices.getUserMedia = () => {
      requests += 1;
      return requests === 1 ? Promise.reject(new DOMException('', errorName)) : new Promise(() => undefined);
    };
  }, name);
}

for (const module of ['inline', 'search']) {
  for (const { failure, name, words } of FAILURES) {
    test(`the ${module} says why the dictation stopped when ${failure}`, async ({ page }) => {
      await playMicrophone(page, name);
      await page.goto(`/?module=${module}&attachments`);
      await page.getByRole('button', { name: 'Dictate' }).click();
      await expect(page.getByRole('alert')).toHaveText(words);
      await expect(page.locator('.aic-dictation')).toHaveCount(0);

      await page.getByRole('button', { name: 'Dictate' }).click();
      await expect(page.locator('.aic-dictation')).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
    });
  }
}
