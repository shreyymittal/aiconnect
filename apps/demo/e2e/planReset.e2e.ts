// A plan check can finish after the visitor has left the offer and started a new chat. The late active
// answer must not resend the cleared question (issue #446).

import { expect, test } from '@playwright/test';
import { CORS, GATEWAY, playGateway, signedIn, SITE_KEY } from './playedGateway.ts';

test('a late plan check cannot resend the question from a cleared chat', async ({ page, context }) => {
  const plan = { active: false };
  await playGateway(context, plan);
  await signedIn(page);
  await page.goto(`/?module=inline&siteKey=${SITE_KEY}`);
  const field = page.getByRole('textbox', { name: 'Ask a question' });
  await field.fill('A calm book');
  await field.press('Enter');
  await expect(page.locator('.aic-plan-price')).toHaveCount(3);

  const path = GATEWAY + '/_plan/web/subscription';
  let started!: () => void;
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    started = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(path, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fallback();
    }
    started();
    await held;
    await route.fulfill({ headers: CORS, json: { status: 'active', plans: [] } });
  });
  let requests = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/v1/chat/completions') && request.method() === 'POST') {
      requests += 1;
    }
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await waiting;
  await page.getByRole('button', { name: 'New chat' }).click();
  await expect(page.locator('.aic-plan-offer')).toHaveCount(0);
  await expect(page.locator('.aic-question')).toHaveCount(0);
  plan.active = true;
  const answered = page.waitForResponse(path);
  release();
  await (await answered).finished();
  // A fresh question is a positive control that the chat is still connected and answering.
  await field.fill('A funny book');
  await field.press('Enter');
  await expect(page.locator('.aic-answer').last()).toHaveText('Try Piranesi.');
  expect(requests).toBe(1);
  await expect(page.locator('.aic-question')).toHaveText([/A funny book$/]);
});
