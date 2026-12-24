// The one AiConnect client the elements of a page share, so every element follows the same connection
// to the visitor's AI. The first element on the page creates it, with the site's TensorPass site key, its
// sign in return page and the `devId` of the developer who built the integration: the element's `site-key`,
// `sign-in-callback` and `dev-id` attributes, or the data attributes of the same names on the script tag that
// loads the elements or the loader. Without a key, a visitor without the wallet gets no free answers and is offered
// OpenRouter alone, and the page writes a warning to its console (missingSiteKey.ts of the core). Without a return
// page, the sign ins come back to the page itself. `free-answers="false"` turns TensorPass's free answers off, as an
// admin panel or a back office does.

import { AiConnect } from '@tensorpass/aiconnect';

let client: AiConnect | null = null;

// The element's attribute, or else the data attribute of the same name on a script tag of the page.
function settingOf(element: HTMLElement, attribute: string): string | undefined {
  const fromScript = document.querySelector(`script[data-${attribute}]`)?.getAttribute(`data-${attribute}`);
  return element.getAttribute(attribute) || fromScript || undefined;
}

export function pageClient(element: HTMLElement): AiConnect {
  client ??= new AiConnect({
    siteKey: settingOf(element, 'site-key'),
    signInCallback: settingOf(element, 'sign-in-callback'),
    devId: settingOf(element, 'dev-id'),
    freeAnswers: settingOf(element, 'free-answers') !== 'false',
  });
  return client;
}
