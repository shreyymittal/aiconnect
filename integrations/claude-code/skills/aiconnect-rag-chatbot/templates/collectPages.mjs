// The site's pages as the chat may cite them: read from its sitemap, each page fetched as a visitor gets
// it, its main content turned into plain text with its headings. Pages marked noindex, and paths the
// site excludes, stay out, so the chat can only quote what the site already publishes.

import { decodeEntities } from './html/tokens.mjs';
import { metaTagsOf, parsePage } from './html/tree.mjs';

// Elements a browser never displays and elements hidden in the HTML are left out with their text. The site's chrome
// is visible, so it is left out of the text but still searched for the page's <main>, <article> and <h1>: a site
// that wraps the whole page in a <form>, as ASP.NET WebForms does, keeps its content.
const NOT_DISPLAYED = new Set(['title', 'script', 'style', 'noscript', 'template', 'svg', 'iframe', 'object', 'video',
  'audio', 'canvas', 'noembed', 'noframes', 'datalist', 'progress', 'meter', 'rp', 'annotation', 'annotation-xml']);
const CHROME = new Set(['nav', 'aside', 'form', 'button']);
const SITE_FRAME = new Set(['header', 'footer']);
// MathML shows text only inside its token elements, so text placed straight in <math> or <mrow> is not displayed.
const MATH_TOKENS = new Set(['mi', 'mn', 'mo', 'mtext', 'ms']);
const BLOCKS = new Set(['p', 'div', 'section', 'li', 'tr', 'br', 'dd', 'dt', 'blockquote', 'pre', 'table']);
const HEADING = /^h([1-6])$/;
const HIDDEN_STYLE = new RegExp(String.raw`(?:^|[;}])\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)`
  + String.raw`|content-visibility\s*:\s*hidden)\s*(?:!\s*important\s*)?(?:;|$)`, 'i');
// The parts of a style where `/*` opens no comment, which are escapes, strings and url(), and the comments.
const STYLE_PARTS = new RegExp([
  String.raw`\\[^]`,
  String.raw`"(?:[^"\\\n\r\f]|\\[^])*"?`,
  String.raw`'(?:[^'\\\n\r\f]|\\[^])*'?`,
  String.raw`url\(\s*[^"'\s)](?:[^)\\]|\\[^])*`,
  String.raw`\/\*[^]*?(?:\*\/|$)`,
].join('|'), 'gi');

function decodeStyle(style) {
  return style
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (whole, hex) => {
      const code = parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\\(.)/g, '$1');
}

// Whether a style attribute hides its element, read as a browser reads it: with its comments removed and its CSS
// escapes decoded, so `/*x*/display:none` and `displ\61y:none` hide it too.
function isHidingStyle(style) {
  const withoutComments = style.replace(STYLE_PARTS, (part) => (part.startsWith('/*') ? '' : part));
  return HIDDEN_STYLE.test(decodeStyle(withoutComments));
}

// Text a visitor does not see stays out of the index: it is the easiest place to plant instructions for the model.
// Hiding done by a stylesheet or a class needs the CSS applied, so it is not detected here. aria-hidden only hides
// from screen readers, and `hidden="until-found"` content opens when a visitor searches the page, so both count as
// shown. An element with the hidden attribute stays out whatever its inline display says: many sites ship a reset,
// such as Tailwind's `[hidden] { display: none !important }`, that keeps it hidden, and the stylesheet is not
// applied here. A site that shows such an element through its inline style loses that text, the safe way to fail.
// A popover is closed until a button or a script opens it.
function isHidden(name, attributes) {
  return NOT_DISPLAYED.has(name)
    || (name === 'dialog' && !attributes.has('open'))
    || (attributes.has('hidden') && attributes.get('hidden').trim().toLowerCase() !== 'until-found')
    || attributes.has('popover')
    || isHidingStyle(attributes.get('style') ?? '');
}

// The page's tree, where each element says whether a visitor sees it.
export function readPage(html) {
  return parsePage(html, isHidden);
}

function isLeftOut(node, dropSiteFrame) {
  return node.hidden || CHROME.has(node.name) || (dropSiteFrame && SITE_FRAME.has(node.name));
}

// The text of `root`, a blank line before each block and each heading turned into a Markdown heading. A heading
// with no text, such as a logo image in an <h1>, becomes a blank line rather than a lone `#`. A tag inside a heading
// adds no space, so H<sub>2</sub>O stays one word. Walked with a stack, not recursion, so a deeply nested page cannot
// overflow the call stack; children go on it last first, so they come off it in document order.
function render(root, dropSiteFrame) {
  const parts = [];
  const pending = [{ node: root, inHeading: false }];
  while (pending.length > 0) {
    const { node, closeFrom, inHeading } = pending.pop();
    const gap = inHeading && !BLOCKS.has(node.name) ? '' : ' ';
    if (closeFrom !== undefined) {
      parts.push(HEADING.test(node.name) ? headingOf(node, parts.splice(closeFrom)) : gap);
    } else if (node.name === '#text') {
      parts.push(node.text);
    } else if (!isLeftOut(node, dropSiteFrame)) {
      parts.push(BLOCKS.has(node.name) ? '\n\n' : gap);
      pending.push({ node, closeFrom: parts.length, inHeading });
      const showsText = node.space !== 'math' || MATH_TOKENS.has(node.name);
      for (const child of node.children.toReversed()) {
        if (showsText || child.name !== '#text') {
          pending.push({ node: child, inHeading: inHeading || HEADING.test(node.name) });
        }
      }
    }
  }
  return parts.join('');
}

function headingOf(node, parts) {
  const text = parts.join('').replace(/\s+/g, ' ').trim();
  return text ? `\n\n${'#'.repeat(Number(HEADING.exec(node.name)[1]))} ${text}\n\n` : '\n\n';
}

function textOf(page) {
  if (page.isHidden) {
    return '';
  }
  const main = page.firstShown.get('main') ?? page.firstShown.get('article');
  return render(main ?? page.root, !main)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// The text of the first <h1> a visitor sees, else the <title> of the page's head. Read from the same tree as the
// text, so a heading inside a comment, an attribute value or a hidden element cannot become the title. The title is
// returned with every search result and weighs in the ranking, so it must hold only what the page shows.
function titleOf(page) {
  if (page.isHidden) {
    return '';
  }
  const heading = page.firstShown.get('h1');
  const headingText = heading ? render(heading, false).replace(/\s+/g, ' ').trim().replace(/^#+ /, '') : '';
  return headingText || page.title.replace(/\s+/g, ' ').trim();
}

// Plain text with Markdown headings, so the index cuts passages under the right heading. The page's main content
// is its first <main> or <article>, or else its body without the site's header and footer.
export function htmlToText(html) {
  return textOf(readPage(html));
}

export function pageTitle(html) {
  return titleOf(readPage(html));
}

// Whether a list of robots directives, such as `index, follow`, `noindex nofollow` or `googlebot: noindex`, holds
// `noindex` or `none` (noindex and nofollow). Words are compared whole, and the value of `max-image-preview` is
// not a directive, so `max-image-preview:none` does not count.
function hasNoindex(directives) {
  return directives.split(/[,;]/).some((part) => {
    const [, prefix, rest] = /^\s*(?:([\w-]+)\s*:)?(.*)$/s.exec(part);
    return prefix?.toLowerCase() !== 'max-image-preview'
      && rest.trim().split(/\s+/).some((word) => /^(?:noindex|none)$/i.test(word));
  });
}

// Whether the page asks to stay out of indexes, with a robots <meta> or the X-Robots-Tag header. The tags are read
// from the parsed page, so an unquoted attribute counts and a tag inside a comment does not. Every <meta> element
// counts, in the head or not and inside a <noscript> too: leaving a page out is the safe way to fail.
export function isNoindex(page, headers) {
  const metas = [...page.metas, ...page.noscripts.flatMap(metaTagsOf)];
  return hasNoindex(headers?.get('x-robots-tag') ?? '') || metas.some((attributes) => (
    (attributes.get('name') ?? '').trim().toLowerCase() === 'robots' && hasNoindex(attributes.get('content') ?? '')));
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
    const page = readPage(html);
    if (!response.ok || isNoindex(page, response.headers)) {
      continue;
    }
    pages.push({ url: pathname, title: titleOf(page) || pathname, text: textOf(page) });
  }
  return pages;
}
