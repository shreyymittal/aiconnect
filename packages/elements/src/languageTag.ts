// A site names its language the way its own settings do, often with a region: ar-EG, ar-SA, fr_CA. The
// modules ship one copy per language, so a tag the modules do not speak as written is read as its language:
// ar-EG enables the Arabic copy and its right to left layout. Every Chinese tag, zh-TW included, reads as zh, the
// simplified copy, as the wallet does for a browser in Chinese of any script since 12 November 2026.

export function spokenLanguage<T extends string>(tag: string, spoken: Record<T, unknown>): T | undefined {
  const own = (name: string): name is T => Object.hasOwn(spoken, name);
  if (own(tag)) {
    return tag;
  }
  const language = tag.trim().split(/[-_]/, 1)[0].toLowerCase();
  return own(language) ? language : undefined;
}
