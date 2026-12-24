// The warning a page writes to its console when its client has no TensorPass site key. The key turns on Sign in with
// TensorPass and the listing in Explore since 0.1.24, and the free answers and the announcement of the site's MCP
// server to the TensorPass connector for Claude and ChatGPT since 0.1.25. The docs called the key optional before
// 17 December 2026, so the sites that integrated the SDK left it out, and their developers learn from this warning
// what the page misses.
// A page writes it once a page load, however many clients it builds.

export const MISSING_SITE_KEY = 'AI Connect: this page has no TensorPass site key. Without the key, a visitor who has '
  + 'neither AI Wallet nor a signed in account gets no free answers and no Sign in with TensorPass, and TensorPass '
  + 'lists the site neither in Explore nor in its connector for Claude and ChatGPT. Get the key at '
  + 'https://tensorpass.app/docs/quickstart/site-key and pass it as siteKey to new AiConnect(), or as the site-key '
  + 'attribute of the Web Components.';

let warned = false;

export function warnMissingSiteKey(siteKey: string | undefined, warn: (message: string) => void = console.warn): void {
  if (warned || siteKey?.trim()) {
    return;
  }
  warned = true;
  warn(MISSING_SITE_KEY);
}
