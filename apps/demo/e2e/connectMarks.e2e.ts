// The button that connects the visitor's wallet carries the marks of ChatGPT, Claude, Gemini, Grok and Muse, as
// the button that adds the wallet does: in the module's connect step and in the connect window. The marks are
// hidden from screen readers, so the buttons keep their names.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const MARKS = 5;

// A wallet in the page that this site has not connected yet.
async function walletNotConnected(page: Page) {
  await page.addInitScript(() => {
    Object.assign(window, {
      aiwallet: {
        isAIWallet: true,
        host: 'extension',
        onLink: () => () => undefined,
        request: async (method: string) => (method === 'status' ? { connected: false } : new Promise(() => undefined)),
      },
    });
  });
}

test('the module\'s Connect your AI button carries the plans\' marks', async ({ page }) => {
  await walletNotConnected(page);
  await page.goto('/?module=inline');
  const connect = page.locator('.aic-note').getByRole('button', { name: 'Connect your AI', exact: true });
  await expect(connect).toBeVisible();
  await expect(connect.locator('.aic-provider-mark img')).toHaveCount(MARKS);
});

test('the connect window\'s Connect AI Wallet button carries the plans\' marks', async ({ page }) => {
  await walletNotConnected(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect your AI' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Connect your AI' });
  const connect = dialog.getByRole('button', { name: 'Connect AI Wallet', exact: true });
  await expect(connect).toBeVisible();
  await expect(connect.locator('.aic-provider-mark img')).toHaveCount(MARKS);
});
