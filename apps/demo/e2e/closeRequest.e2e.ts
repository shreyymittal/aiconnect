// The browser's close request on a layer that covers the screen (closeRequest.ts). Back on an Android phone
// sends it to the CloseWatcher made last, and so does a plain Escape. Chromium on a computer sends one for
// Escape alone, so the tests play Back with requestClose() on the last watcher the page still holds. On a phone
// of 360 pixels, Back closes the panel, the popup and the full page mode, and the conversation stays for the
// next opening. With a question's image open in the lightbox, Back closes the lightbox and the next Back closes
// the module. Escape closes one layer for one press: the lightbox and the dictation bar cancel the Escape they
// answer, so the module's watcher receives no request for it, and the next Escape reaches the module's watcher.
// A site's own <dialog> opened over the module takes the first Escape alone. On a screen 820 pixels wide the
// panel sits beside the page and holds no watcher, so Back stays the browser's, and a site's dialog over the panel
// or the popup still takes the first Escape alone, as do a dialog inside a site component's shadow root and a site's
// popover menu. A site's manual popover, such as a cookie banner, does not close on Escape, so the first Escape
// there closes the module. While the visitor dictates on a phone, Back cancels the dictation first and the next Back
// closes the module. A module that closes in any way while the visitor dictates releases the microphone. The
// dictation hears Chromium's fake microphone and a played speech recognition.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// Chromium's fake microphone, granted to the page, for the dictation.
test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  permissions: ['microphone'],
});

const FORMS = [
  { form: 'panel', opener: '.aic-launcher', layer: '.aic-panel' },
  { form: 'popup', opener: '.aic-fab', layer: '.aic-popup' },
  { form: 'page', opener: '.aic-launcher', layer: '.aic-page' },
];

// A PNG of one pixel, for the question's image.
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64',
);

interface Watcher extends EventTarget {
  requestClose(): void;
  destroy(): void;
}

// What the page keeps for the tests: the watchers it still holds, in the order it made them, and how many
// close requests they received.
interface WatchedWindow {
  CloseWatcher: new () => Watcher;
  heldWatchers: Watcher[];
  closeRequests: number;
}

// Wraps the browser's CloseWatcher before the page's code runs, so the tests reach the watchers the modules make.
async function recordWatchers(page: Page) {
  await page.addInitScript(() => {
    const watched = window as unknown as WatchedWindow;
    const held: Watcher[] = [];
    const drop = (watcher: Watcher) => {
      const index = held.indexOf(watcher);
      if (index !== -1) {
        held.splice(index, 1);
      }
    };
    watched.heldWatchers = held;
    watched.closeRequests = 0;
    watched.CloseWatcher = class extends watched.CloseWatcher {
      constructor() {
        super();
        held.push(this);
        this.addEventListener('close', () => {
          watched.closeRequests += 1;
          drop(this);
        });
      }

      destroy() {
        drop(this);
        super.destroy();
      }
    };
  });
}

function heldWatchers(page: Page) {
  return page.evaluate(() => (window as unknown as WatchedWindow).heldWatchers.length);
}

function closeRequests(page: Page) {
  return page.evaluate(() => (window as unknown as WatchedWindow).closeRequests);
}

// Back on an Android phone: the close request, sent to the watcher made last.
async function back(page: Page) {
  await page.evaluate(() => (window as unknown as WatchedWindow).heldWatchers.at(-1)?.requestClose());
}

// The browser's speech recognition, played: it hears "A calm book" and ends when asked, `endsAfterMs` after Done.
async function playRecognition(page: Page, endsAfterMs = 0) {
  await page.addInitScript((delay) => {
    class PlayedRecognition {
      onresult: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        const results = { length: 1, 0: { isFinal: true, 0: { transcript: 'A calm book' } } };
        setTimeout(() => this.onresult?.({ results }));
      }
      stop() {
        setTimeout(() => this.onend?.(), delay);
      }
      abort() {
        setTimeout(() => this.onend?.());
      }
    }
    Object.assign(window, { SpeechRecognition: PlayedRecognition, webkitSpeechRecognition: PlayedRecognition });
  }, endsAfterMs);
}

// What the page keeps of the microphone: each track getUserMedia gave it.
interface MicrophoneWindow {
  microphoneTracks: MediaStreamTrack[];
}

// Records the tracks of the microphone the page opens, so a test can tell whether the microphone still listens.
async function recordMicrophone(page: Page) {
  await page.addInitScript(() => {
    const watched = window as unknown as MicrophoneWindow;
    watched.microphoneTracks = [];
    const devices = navigator.mediaDevices;
    const open = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (constraints) => {
      const stream = await open(constraints);
      watched.microphoneTracks.push(...stream.getTracks());
      return stream;
    };
  });
}

function liveMicrophoneTracks(page: Page) {
  return page.evaluate(() => (window as unknown as MicrophoneWindow).microphoneTracks
    .filter((track) => track.readyState === 'live').length);
}

// The module opened at `opener`, with the dictation listening to the fake microphone.
async function dictateIn(page: Page, form: string, opener: string, endsAfterMs = 0) {
  await playRecognition(page, endsAfterMs);
  await recordMicrophone(page);
  await page.goto(`/?module=${form}&attachments`);
  await page.locator(opener).click();
  await page.getByRole('button', { name: 'Dictate' }).click();
  await expect(page.locator('.aic-dictation-words')).toHaveText('A calm book');
  await expect.poll(() => liveMicrophoneTracks(page)).toBeGreaterThan(0);
}

// A panel that covers the phone's screen, with a question that carries an image and the image open.
async function openLightbox(page: Page) {
  await page.goto('/?module=panel&attachments');
  await page.locator('.aic-launcher').click();
  await page.locator('.aic-composer input[type="file"]').setInputFiles({
    name: 'cover.png', mimeType: 'image/png', buffer: PIXEL,
  });
  await page.locator('.aic-field-input').fill('Which book has this cover?');
  // On a touch screen Return adds a line, and the send button sends.
  await page.getByRole('button', { name: 'Send' }).tap();
  await page.getByRole('button', { name: 'Open the image: cover.png' }).click();
  await expect(page.locator('.aic-lightbox')).toBeVisible();
}

const PHONE = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true };

test.describe('Back on a phone of 360 pixels', () => {
  test.use(PHONE);

  test.beforeEach(async ({ page }) => {
    await recordWatchers(page);
  });

  for (const { form, opener, layer } of FORMS) {
    test(`Back closes the ${form}, and the conversation stays`, async ({ page }) => {
      await page.goto(`/?module=${form}`);
      const module = page.locator(layer);
      await page.locator(opener).click();
      await page.locator('.aic-suggestion').first().click();
      await expect(page.locator('.aic-question')).toContainText('A calm book for tonight');

      await back(page);
      await expect(module).toBeHidden();
      expect(page.url()).toContain(`/?module=${form}`);
      expect(await heldWatchers(page)).toBe(0);

      await page.locator(opener).click();
      await expect(page.locator('.aic-question')).toContainText('A calm book for tonight');
      await back(page);
      await expect(module).toBeHidden();
    });
  }

  for (const { form, opener, layer } of FORMS) {
    test(`Back while dictating cancels the dictation and leaves the ${form} open, and the next Back closes it`,
      async ({ page }) => {
        await dictateIn(page, form, opener);

        await back(page);
        await expect(page.locator('.aic-dictation')).toHaveCount(0);
        await expect(page.locator(layer)).toBeVisible();
        await expect.poll(() => liveMicrophoneTracks(page)).toBe(0);

        await back(page);
        await expect(page.locator(layer)).toBeHidden();
        expect(await heldWatchers(page)).toBe(0);
      });

    test(`closing the ${form} with its close button while dictating releases the microphone`, async ({ page }) => {
      await dictateIn(page, form, opener);

      await page.locator(`${layer} .aic-head`).getByRole('button', { name: 'Close', exact: true }).click();
      await expect(page.locator(layer)).toBeHidden();
      await expect.poll(() => liveMicrophoneTracks(page)).toBe(0);
      expect(await heldWatchers(page)).toBe(0);

      // The chat opens again on its question box, with no dictation left running.
      await page.locator(opener).click();
      await expect(page.locator('.aic-dictation')).toHaveCount(0);
      await expect(page.locator(`${layer} .aic-field-input`)).toBeVisible();
    });
  }

  test('Back closes the lightbox, and the next Back closes the panel', async ({ page }) => {
    await openLightbox(page);
    await back(page);
    await expect(page.locator('.aic-lightbox')).toHaveCount(0);
    await expect(page.locator('.aic-panel')).toBeVisible();

    await back(page);
    await expect(page.locator('.aic-panel')).toBeHidden();
  });
});

// A dialog of the site's own, opened on a key of its own, which gives the page the activation a click would.
async function openSiteDialog(page: Page) {
  await page.evaluate(() => {
    const dialog = document.createElement('dialog');
    dialog.id = 'site-dialog';
    dialog.textContent = 'The site\'s own dialog';
    document.body.append(dialog);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'F2') {
        dialog.showModal();
      }
    });
  });
  await page.keyboard.press('F2');
  await expect(page.locator('#site-dialog')).toBeVisible();
}

test.describe('Escape on a phone of 360 pixels', () => {
  test.use(PHONE);

  test.beforeEach(async ({ page }) => {
    await recordWatchers(page);
  });

  test('Escape closes the lightbox alone, then the panel through its watcher', async ({ page }) => {
    await openLightbox(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('.aic-lightbox')).toHaveCount(0);
    await expect(page.locator('.aic-panel')).toBeVisible();
    expect(await closeRequests(page)).toBe(0);

    await page.keyboard.press('Escape');
    await expect(page.locator('.aic-panel')).toBeHidden();
    expect(await closeRequests(page)).toBe(1);
    expect(await heldWatchers(page)).toBe(0);
  });

  test('a site\'s own dialog over the panel takes the first Escape alone, and the panel the next', async ({ page }) => {
    await page.goto('/?module=panel');
    await page.locator('.aic-launcher').click();
    await expect(page.locator('.aic-panel')).toBeVisible();
    await openSiteDialog(page);

    await page.keyboard.press('Escape');
    await expect(page.locator('#site-dialog')).toBeHidden();
    await expect(page.locator('.aic-panel')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator('.aic-panel')).toBeHidden();
  });

  test('Escape in the dictation bar cancels the dictation and leaves the panel open', async ({ page }) => {
    await playRecognition(page);
    await page.goto('/?module=panel&attachments');
    await page.locator('.aic-launcher').click();
    await page.getByRole('button', { name: 'Dictate' }).click();
    await expect(page.locator('.aic-dictation-words')).toHaveText('A calm book');

    await page.getByRole('button', { name: 'Cancel', exact: true }).press('Escape');
    await expect(page.locator('.aic-dictation')).toHaveCount(0);
    await expect(page.locator('.aic-panel')).toBeVisible();
    expect(await closeRequests(page)).toBe(0);
  });
});

test('on a screen 820 pixels wide, the panel beside the page holds no watcher', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 600 });
  await recordWatchers(page);
  await page.goto('/?module=panel');
  await page.locator('.aic-launcher').click();
  await expect(page.locator('.aic-panel')).toBeVisible();
  expect(await heldWatchers(page)).toBe(0);
});

test('on a screen 820 pixels wide, the dictation holds no watcher, and closing the panel releases the microphone',
  async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 600 });
    await recordWatchers(page);
    await dictateIn(page, 'panel', '.aic-launcher');
    expect(await heldWatchers(page)).toBe(0);

    await page.locator('.aic-panel .aic-head').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('.aic-panel')).toBeHidden();
    await expect.poll(() => liveMicrophoneTracks(page)).toBe(0);
    // The dictation bar that left with the panel hands no focus to the hidden question box.
    await expect(page.locator('.aic-launcher')).toBeFocused();
  });

test('on a screen 820 pixels wide, a panel closed after Done, while the words are transcribed, keeps them in the '
  + 'question box', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 600 });
  await dictateIn(page, 'panel', '.aic-launcher', 1_500);

  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.locator('.aic-dictation')).toHaveAttribute('data-status', 'transcribing');
  await expect.poll(() => liveMicrophoneTracks(page)).toBe(0);
  await page.locator('.aic-panel .aic-head').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.aic-panel')).toBeHidden();

  await page.locator('.aic-launcher').click();
  await expect(page.locator('.aic-panel .aic-field-input')).toHaveValue('A calm book');
});

// Beside the page the module answers Escape with its keydown listener, which leaves an Escape a site's dialog took.
for (const { form, opener, layer } of FORMS.slice(0, 2)) {
  test(`on a screen 820 pixels wide, a site's own dialog over the ${form} takes the first Escape alone`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 820, height: 600 });
    await page.goto(`/?module=${form}`);
    await page.locator(opener).click();
    await expect(page.locator(layer)).toBeVisible();
    await openSiteDialog(page);

    await page.keyboard.press('Escape');
    await expect(page.locator('#site-dialog')).toBeHidden();
    await expect(page.locator(layer)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator(layer)).toBeHidden();
  });
}

// A modal <dialog> a site's component holds in its own shadow root, as Material Web's md-dialog renders it, opened on
// a key of the site's own. At the document the key's target is the component's host element.
async function openShadowDialog(page: Page) {
  await page.evaluate(() => {
    const host = document.createElement('site-modal');
    const dialog = document.createElement('dialog');
    dialog.id = 'shadow-dialog';
    dialog.innerHTML = '<button>OK</button>';
    host.attachShadow({ mode: 'open' }).append(dialog);
    document.body.append(host);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'F2') {
        dialog.showModal();
      }
    });
  });
  await page.keyboard.press('F2');
  await expect(page.locator('#shadow-dialog')).toBeVisible();
}

// A popover menu of the site's own, opened on a key of the site's own with the focus on its item.
async function openSitePopover(page: Page) {
  await page.evaluate(() => {
    const menu = document.createElement('div');
    menu.id = 'site-popover';
    menu.popover = 'auto';
    menu.innerHTML = '<button>Menu item</button>';
    document.body.append(menu);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'F2') {
        menu.showPopover();
        menu.querySelector('button')?.focus();
      }
    });
  });
  await page.keyboard.press('F2');
  await expect(page.locator('#site-popover')).toBeVisible();
}

const SITE_LAYERS = [
  { name: 'a dialog inside a site component\'s shadow root', open: openShadowDialog, site: '#shadow-dialog' },
  { name: 'a site\'s popover menu', open: openSitePopover, site: '#site-popover' },
];

for (const { form, opener, layer } of FORMS.slice(0, 2)) {
  for (const { name, open, site } of SITE_LAYERS) {
    test(`on a screen 820 pixels wide, ${name} over the ${form} takes the first Escape alone`, async ({ page }) => {
      await page.setViewportSize({ width: 820, height: 600 });
      await page.goto(`/?module=${form}`);
      await page.locator(opener).click();
      await expect(page.locator(layer)).toBeVisible();
      await open(page);

      await page.keyboard.press('Escape');
      await expect(page.locator(site)).toBeHidden();
      await expect(page.locator(layer)).toBeVisible();

      await page.keyboard.press('Escape');
      await expect(page.locator(layer)).toBeHidden();
    });
  }
}

// A site's cookie banner shown as a manual popover, with the focus on its button. Escape does not close a manual
// popover, so the module takes the first Escape and the banner stays, as the watcher does on a phone.
async function openSiteBanner(page: Page) {
  await page.evaluate(() => {
    const banner = document.createElement('div');
    banner.id = 'site-banner';
    banner.popover = 'manual';
    banner.innerHTML = '<button>Accept cookies</button>';
    document.body.append(banner);
    banner.showPopover();
    banner.querySelector('button')?.focus();
  });
  await expect(page.locator('#site-banner')).toBeVisible();
}

for (const { form, opener, layer } of FORMS.slice(0, 2)) {
  test(`on a screen 820 pixels wide, Escape in a site's manual popover closes the ${form}`, async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 600 });
    await page.goto(`/?module=${form}`);
    await page.locator(opener).click();
    await expect(page.locator(layer)).toBeVisible();
    await openSiteBanner(page);

    await page.keyboard.press('Escape');
    await expect(page.locator(layer)).toBeHidden();
    await expect(page.locator('#site-banner')).toBeVisible();
  });
}
