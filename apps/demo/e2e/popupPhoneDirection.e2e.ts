// The popup on a phone covers the screen edge to edge in every direction: in a Hebrew or Arabic module it starts at
// the screen's left edge, as an English one does, and no part of it sits past the right edge. On a computer a
// right-to-left popup keeps its place 20px from the left edge, the mirror of a left-to-right one. A site's own class
// on the popup keeps the height and corners it sets on a phone, in both directions.

import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';

const PHONE = { width: 360, height: 740 };

// Read once the opening animation, which scales the popup up from its corner, has ended.
const edges = (popup: Locator) => popup.evaluate(async (box) => {
  await Promise.all(box.getAnimations().map((animation) => animation.finished));
  const { left, right } = box.getBoundingClientRect();
  return { left: Math.round(left), right: Math.round(right), screen: window.innerWidth };
});

for (const lang of ['en', 'he', 'ar']) {
  test(`on a phone the ${lang} popup covers the screen from edge to edge`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto(`/?module=popup&lang=${lang}`);
    await page.locator('.aic-fab').click();

    const popup = page.locator('.aic-popup');
    await expect(popup).toBeVisible();
    expect(await edges(popup)).toEqual({ left: 0, right: PHONE.width, screen: PHONE.width });
  });
}

test('on a phone the Hebrew popup of the Web Components covers the screen from edge to edge', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/elements.html?lang=he');
  const chat = page.locator('aiconnect-chat[variant="popup"]');
  await chat.locator('.aic-fab').click();

  const popup = chat.locator('.aic-popup');
  await expect(popup).toBeVisible();
  expect(await edges(popup)).toEqual({ left: 0, right: PHONE.width, screen: PHONE.width });
});

// A site styles its popup with its own class, which the module's className prop adds to the popup, and a rule of one
// class loaded after the SDK's stylesheet. On a phone the site's height and corners stay in both directions, so the
// popup ends at 70% of the 740px screen with its 16px corners.
for (const lang of ['en', 'he']) {
  test(`on a phone the site's own class keeps the height and corners of the ${lang} popup`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto(`/?module=popup&lang=${lang}`);
    await page.addStyleTag({ content: '.site-popup { height: 70%; border-radius: 16px; }' });
    await page.locator('.aic-fab').click();

    const popup = page.locator('.aic-popup');
    await expect(popup).toBeVisible();
    await popup.evaluate((box) => box.classList.add('site-popup'));
    const sides = await edges(popup);
    const bottom = await popup.evaluate((box) => Math.round(box.getBoundingClientRect().bottom));
    expect({ ...sides, bottom }).toEqual({ left: 0, right: PHONE.width, screen: PHONE.width, bottom: 518 });
    await expect(popup).toHaveCSS('border-top-left-radius', '16px');
  });
}

test('on a computer the Hebrew popup keeps its place 20px from the left edge', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?module=popup&lang=he');
  await page.locator('.aic-fab').click();

  const popup = page.locator('.aic-popup');
  await expect(popup).toBeVisible();
  expect((await edges(popup)).left).toBe(20);
});
