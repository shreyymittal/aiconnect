// The site's pages as the chat may cite them: read from its sitemap, each page fetched as a visitor gets
// it, its main content turned into plain text with its headings. Pages marked noindex, and paths the
// site excludes, stay out, so the chat can only quote what the site already publishes.

import { parse } from 'parse5';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code) => {
    if (code.startsWith('#')) {
      const value = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(value) ? String.fromCodePoint(value) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

// The page is parsed with parse5, which builds the same tree a browser builds. A tag inside a comment, an attribute
// value or a script is not a tag, a `>` inside them does not end one, and an element ends where a browser ends it.
// Elements a browser never displays, the site's chrome and elements hidden in the HTML are left out with their text.
const LEFT_OUT = new Set(['head', 'title', 'script', 'style', 'noscript', 'template', 'svg', 'nav', 'aside', 'form',
  'button', 'iframe', 'object', 'video', 'audio', 'canvas', 'noembed', 'noframes', 'datalist', 'math', 'rp']);
const SITE_FRAME = new Set(['header', 'footer']);
const BLOCKS = new Set(['p', 'div', 'section', 'li', 'tr', 'br', 'dd', 'dt', 'blockquote', 'pre', 'table']);
const HEADING = /^h([1-6])$/;
const HIDDEN_STYLE = new RegExp(String.raw`(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)`
  + String.raw`|content-visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)`, 'i');

// The style attribute as a browser reads it: comments removed and CSS escapes decoded, so `/*x*/display:none`
// and `displ\61y:none` hide the element too.
function normalizeStyle(style) {
  return style
    .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '')
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (whole, hex) => {
      const code = parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\\(.)/g, '$1');
}

// Text a visitor does not see stays out of the index: it is the easiest place to plant instructions for the model.
// Hiding done by a stylesheet or a class needs the CSS applied, so it is not detected here.
function isLeftOut(node, dropSiteFrame) {
  const attribs = Object.fromEntries((node.attrs ?? []).map(({ name, value }) => [name, value]));
  return LEFT_OUT.has(node.nodeName)
    || (dropSiteFrame && SITE_FRAME.has(node.nodeName))
    || (node.nodeName === 'dialog' && !('open' in attribs))
    || 'hidden' in attribs
    || (attribs['aria-hidden'] ?? '').trim().toLowerCase() === 'true'
    || HIDDEN_STYLE.test(normalizeStyle(attribs.style ?? ''));
}

// Children go on the stack last first, so they come off it in document order. A loop and not a spread, since a
// spread of a very long list of children overflows the call stack.
function pushChildren(pending, node, toItem) {
  for (let index = node.childNodes.length - 1; index >= 0; index -= 1) {
    pending.push(toItem(node.childNodes[index]));
  }
}

// The first element named `name` in document order, outside the parts left out. Walked with a stack, not
// recursion, so a deeply nested page cannot overflow the call stack.
function findFirst(root, name) {
  const pending = [root];
  while (pending.length > 0) {
    const node = pending.pop();
    if (!node.childNodes || isLeftOut(node, false)) {
      continue;
    }
    if (node.nodeName === name) {
      return node;
    }
    pushChildren(pending, node, (child) => child);
  }
  return null;
}

// The text of `root`, a blank line before each block and each heading turned into a Markdown heading. A heading
// with no text, such as a logo image in an <h1>, becomes a blank line rather than a lone `#`.
function render(root, dropSiteFrame) {
  const parts = [];
  const pending = [{ node: root }];
  while (pending.length > 0) {
    const { node, closeFrom } = pending.pop();
    if (closeFrom !== undefined) {
      const level = HEADING.exec(node.nodeName)?.[1];
      if (level) {
        const inner = parts.splice(closeFrom).join('').replace(/\s+/g, ' ').trim();
        parts.push(inner ? `\n\n${'#'.repeat(Number(level))} ${inner}\n\n` : '\n\n');
      } else {
        parts.push(' ');
      }
    } else if (node.nodeName === '#text') {
      parts.push(node.value);
    } else if (node.childNodes && !isLeftOut(node, dropSiteFrame)) {
      parts.push(BLOCKS.has(node.nodeName) ? '\n\n' : ' ');
      pending.push({ node, closeFrom: parts.length });
      pushChildren(pending, node, (child) => ({ node: child }));
    }
  }
  return parts.join('');
}

function textOf(document) {
  const main = findFirst(document, 'main') ?? findFirst(document, 'article');
  const text = main ? render(main, false) : render(findFirst(document, 'body') ?? document, true);
  return text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// The text of the first <h1> a visitor sees, else the <title> of the document head. Read from the same tree as
// the text, so a heading inside a comment, an attribute value or a hidden element cannot become the title. The
// title is returned with every search result and weighs in the ranking, so it must hold only what the page shows.
function titleOf(document) {
  const heading = findFirst(document, 'h1');
  const headingText = heading ? render(heading, false).replace(/\s+/g, ' ').trim().replace(/^#+ /, '') : '';
  if (headingText) {
    return headingText;
  }
  const head = findFirst(document, 'html')?.childNodes.find((node) => node.nodeName === 'head');
  const title = head?.childNodes.find((node) => node.nodeName === 'title');
  return (title?.childNodes ?? []).map((node) => node.value ?? '').join('').replace(/\s+/g, ' ').trim();
}

// Plain text with Markdown headings, so the index cuts passages under the right heading. The page's main content
// is its first <main> or <article>, or else its body without the site's header and footer.
export function htmlToText(html) {
  return textOf(parse(html));
}

export function pageTitle(html) {
  return titleOf(parse(html));
}

// Whether a list of robots directives, such as `index, follow` or `googlebot: noindex`, holds `noindex` or `none`
// (noindex and nofollow). Each directive is compared whole, so `max-image-preview:none` does not count.
function hasNoindex(directives) {
  return directives.split(',').some((directive) => {
    const match = /^(?:([\w-]+)\s*:\s*)?(?:noindex|none)$/i.exec(directive.trim());
    return match !== null && match[1]?.toLowerCase() !== 'max-image-preview';
  });
}

// Whether the page asks to stay out of indexes, with a robots <meta> or the X-Robots-Tag header. The tags are read
// from the parsed tree, so an unquoted attribute counts and a tag inside a comment does not. Every <meta> element
// counts, in the head or not: leaving a page out is the safe way to fail.
export function isNoindex(document, headers) {
  if (hasNoindex(headers?.get('x-robots-tag') ?? '')) {
    return true;
  }
  const pending = [document];
  while (pending.length > 0) {
    const node = pending.pop();
    const attribs = Object.fromEntries((node.attrs ?? []).map(({ name, value }) => [name, value]));
    if (node.nodeName === 'meta' && (attribs.name ?? '').trim().toLowerCase() === 'robots'
      && hasNoindex(attribs.content ?? '')) {
      return true;
    }
    if (node.childNodes) {
      pushChildren(pending, node, (child) => child);
    }
  }
  return false;
}

async function sitemapUrls(sitemapUrl) {
  const response = await fetch(sitemapUrl);
  if (!response.ok) {
    throw new Error(`The sitemap answered ${response.status}: ${sitemapUrl}`);
  }
  const xml = await response.text();
  const locations = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((match) => decodeEntities(match[1]));
  if (/<sitemapindex\b/i.test(xml)) {
    const nested = await Promise.all(locations.map(sitemapUrls));
    return nested.flat();
  }
  return locations;
}

// Pages from the sitemap at `sitemapUrl`, fetched from `origin` (a local server while the site is built,
// the live site after a deploy). `exclude` lists path prefixes to leave out, such as /account.
export async function collectPages({ sitemapUrl, origin, exclude = [] }) {
  const pages = [];
  for (const location of await sitemapUrls(sitemapUrl)) {
    const { pathname } = new URL(location);
    if (exclude.some((prefix) => pathname.startsWith(prefix))) {
      continue;
    }
    const response = await fetch(new URL(pathname, origin));
    const html = await response.text();
    const document = parse(html);
    if (!response.ok || isNoindex(document, response.headers)) {
      continue;
    }
    pages.push({ url: pathname, title: titleOf(document) || pathname, text: textOf(document) });
  }
  return pages;
}
