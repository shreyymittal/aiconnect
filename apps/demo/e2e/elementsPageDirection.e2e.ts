// The Web Components page takes the direction of the language its address names: right to left in Hebrew and
// Arabic, the modules' two right to left languages, with or without a region such as ar-EG, and left to right in
// English, French and simplified Chinese.

import { expect, test } from '@playwright/test';

const DIRECTIONS = [
  { lang: 'en', dir: 'ltr' },
  { lang: 'fr', dir: 'ltr' },
  { lang: 'he', dir: 'rtl' },
  { lang: 'ar', dir: 'rtl' },
  { lang: 'zh', dir: 'ltr' },
  { lang: 'ar-EG', dir: 'rtl' },
];

for (const { lang, dir } of DIRECTIONS) {
  test(`elements.html?lang=${lang} lays the page out ${dir}`, async ({ page }) => {
    await page.goto(`/elements.html?lang=${lang}`);
    const root = page.locator('html');
    await expect(root).toHaveAttribute('lang', lang);
    await expect(root).toHaveAttribute('dir', dir);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('direction', dir);
  });
}
