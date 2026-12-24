// A plan check that reports the plan active after a later check failed still sends the visitor's question once,
// since the visitor just paid. The offer drops only a plan still inactive or a failure of an earlier check (#446).

import { expect, test } from '@playwright/test';
import { CORS, GATEWAY, playGateway, signedIn, SITE_KEY } from './playedGateway.ts';

test('an earlier plan check that answers active sends the question once after a later check failed', async ({
  page, context,
}) => {
  const plan = { active: false };
  await playGateway(context, plan);
  await signedIn(page);
  await page.goto(`/?module=inline&siteKey=${SITE_KEY}`);
  const field = page.getByRole('textbox', { name: 'Ask a question' });
  await field.fill('A calm book');
  await field.press('Enter');
  await expect(page.locator('.aic-plan-price')).toHaveCount(3);

  // The first check waits until the test lets it answer active; the second fails at the network.
  const path = GATEWAY + '/_plan/web/subscription';
  let reads = 0;
  let firstStarted!: () => void;
  let releaseFirst!: () => void;
  const started = new Promise<void>((resolve) => {
    firstStarted = resolve;
  });
  const held = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  await page.route(path, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fallback();
    }
    reads += 1;
    if (reads === 1) {
      firstStarted();
      await held;
      await route.fulfill({ headers: CORS, json: { status: 'active', plans: [] } });
      return;
    }
    await route.abort('failed');
  });
  let requests = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/v1/chat/completions') && request.method() === 'POST') {
      requests += 1;
    }
  });

  plan.active = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await started;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.aic-plan-offer [role="alert"]')).toBeVisible();
  releaseFirst();

  await expect(page.locator('.aic-answer').last()).toHaveText('Try Piranesi.');
  await expect(page.locator('.aic-plan-offer')).toHaveCount(0);
  expect(requests).toBe(1);
});
