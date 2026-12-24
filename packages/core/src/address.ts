// Reading an address that may not be one: the URL it names, or null. `URL.parse` does this in one call, but
// WebKit gained it only in Safari 18, and a visitor on an older browser still has to reach web sign-in, so the
// constructor is asked instead and its refusal read as null.

/** The URL `address` names, resolved against `base` when given, or null when it names none. */
export function parsedAddress(address: string, base?: string): URL | null {
  try {
    return new URL(address, base);
  } catch {
    return null;
  }
}
