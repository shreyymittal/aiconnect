// What the dictation bar says while the browser has not opened the microphone yet, as while its permission prompt
// waits for the visitor: nothing listens, so the bar must not say it does. The test holds getUserMedia until it
// lets it go, then hands the page Chromium's fake microphone.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// Chromium's fake microphone, granted to the page, for the dictation.
test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  permissions: ['microphone'],
});

interface HeldMicrophone {
  asked: number;
  recognitions: number;
  open: () => void;
}

type HeldWindow = Window & { heldMicrophone: HeldMicrophone };

// Holds the page's request for the microphone until `open`, and counts the speech recognitions that start.
async function holdMicrophone(page: Page) {
  await page.addInitScript(() => {
    const held: HeldMicrophone = { asked: 0, recognitions: 0, open: () => undefined };
    const opened = new Promise<void>((resolve) => {
      held.open = resolve;
    });
    const devices = navigator.mediaDevices;
    const getUserMedia = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (constraints) => {
      held.asked += 1;
      await opened;
      return getUserMedia(constraints);
    };
    class PlayedRecognition {
      onend: (() => void) | null = null;
      start() {
        held.recognitions += 1;
      }
      stop() {
        setTimeout(() => this.onend?.());
      }
      abort() {
        setTimeout(() => this.onend?.());
      }
    }
    Object.assign(window, {
      heldMicrophone: held, SpeechRecognition: PlayedRecognition, webkitSpeechRecognition: PlayedRecognition,
    });
  });
}

const microphone = (page: Page) => page.evaluate(() => {
  const { asked, recognitions } = (window as unknown as HeldWindow).heldMicrophone;
  return { asked, recognitions };
});

test('the dictation says it listens only once the browser opened the microphone', async ({ page }) => {
  await holdMicrophone(page);
  await page.goto('/?module=inline&attachments');
  await page.getByRole('button', { name: 'Dictate' }).click();
  const bar = page.locator('.aic-dictation');
  await expect(bar).toBeVisible();
  // The page asked for the microphone and has none, so no recognition hears the visitor.
  await expect.poll(() => microphone(page)).toEqual({ asked: 1, recognitions: 0 });
  const listening = bar.getByText('Listening', { exact: true });
  await expect(listening).toHaveCount(0);
  await expect(bar).toHaveAttribute('data-status', 'opening');

  await page.evaluate(() => (window as unknown as HeldWindow).heldMicrophone.open());
  await expect.poll(() => microphone(page)).toEqual({ asked: 1, recognitions: 1 });
  await expect(listening).toHaveCount(1);
  await expect(bar).toHaveAttribute('data-status', 'listening');
});
