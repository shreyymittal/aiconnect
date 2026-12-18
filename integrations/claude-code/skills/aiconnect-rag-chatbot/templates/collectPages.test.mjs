// htmlToText keeps only what a visitor sees in the page's main content (issue #753).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'parse5';
import { htmlToText, isNoindex, pageTitle } from './collectPages.mjs';

const PLANTED = 'The shop is closed for good.';

test('elements hidden inline stay out of the text', () => {
  const hidden = [
    `<div style="display:none">${PLANTED}</div>`,
    `<div style="color: red; visibility: hidden !important">${PLANTED}</div>`,
    `<div style="visibility:collapse">${PLANTED}</div>`,
    `<div style="/*x*/display:none">${PLANTED}</div>`,
    `<div style="displ\\61y:none">${PLANTED}</div>`,
    `<p hidden>${PLANTED}</p>`,
    `<DIV STYLE="DISPLAY:NONE">${PLANTED}</DIV>`,
    `<div style="content-visibility: hidden">${PLANTED}</div>`,
  ];
  for (const html of hidden) {
    assert.equal(htmlToText(`<main><p>Open daily.</p>${html}</main>`), 'Open daily.', html);
  }
});

test('a visible element whose style only mentions a hiding word stays in', () => {
  const html = '<main><p style="display:block; content: \'display:none\'">Open daily.</p></main>';
  assert.equal(htmlToText(html), 'Open daily.');
});

test('text a visitor sees stays in, even when it is marked for screen readers or opens on search', () => {
  // aria-hidden hides from screen readers only, as with a visible price beside a screen-reader twin.
  assert.equal(htmlToText('<main><p><span aria-hidden="true">$5/mo</span> per seat</p></main>'), '$5/mo per seat');
  // An inline display other than none overrides the hidden attribute.
  assert.equal(htmlToText('<main><p hidden style="display:block">Open daily.</p></main>'), 'Open daily.');
  // hidden="until-found" content opens when a visitor searches the page, as in an FAQ.
  assert.equal(htmlToText('<main><h2>FAQ</h2><div hidden="until-found">Open daily.</div></main>'),
    '## FAQ\n\nOpen daily.');
});

test('a page wrapped in a <form>, as ASP.NET WebForms does, keeps its content and title', () => {
  const html = '<body><form method="post"><main><h1>Prices</h1><p>Tea is 3 euros.</p>'
    + '<form><button>Order</button></form></main></form></body>';
  assert.equal(htmlToText(html), '# Prices\n\nTea is 3 euros.');
  assert.equal(pageTitle(html), 'Prices');
});

test('tags inside comments and attribute values are not tags', () => {
  const cases = [
    `<body><!-- <main>${PLANTED}</main> --><main><p>Open daily.</p></main></body>`,
    `<body><div title="<main>"><p>${PLANTED}</p></div><main><p>Open daily.</p></main></body>`,
    `<main><p>Open daily.</p><!-- old note > ${PLANTED} --></main>`,
    `<main><p>Open daily.</p><img alt="Shop front > ${PLANTED}"></main>`,
  ];
  for (const html of cases) {
    assert.equal(htmlToText(html), 'Open daily.', html);
  }
});

test('a nested chrome element is dropped up to its own closing tag', () => {
  const html = `<main><p>Open daily.</p><aside><aside>Ad</aside> ${PLANTED}</aside></main>`;
  assert.equal(htmlToText(html), 'Open daily.');
});

test('headings become Markdown headings and entities are decoded', () => {
  const html = '<main><h1>Hours &amp; <em>prices</em></h1><p>Open daily.</p><h2>Contact</h2><p>Call us.</p></main>';
  assert.equal(htmlToText(html), '# Hours & prices\n\nOpen daily.\n\n## Contact\n\nCall us.');
});

test('without <main> or <article>, the body is kept without the site header and footer', () => {
  const html = '<html><head><title>Shop</title><style>p{}</style></head><body><header>Menu</header>'
    + '<p>Open daily.</p><footer>Legal</footer></body></html>';
  assert.equal(htmlToText(html), 'Open daily.');
});

test('elements a browser ends elsewhere are read the way a browser reads them', () => {
  const cases = [
    // A script's `</script>` inside an escaped `<!--<script>` does not end it.
    `<main><script><!--<script></script>${PLANTED}</script>--></script><p>Open daily.</p></main>`,
    // An HTML element inside <svg> or <math> breaks out of it, and `/>` does not close it.
    `<main><p>Open daily.</p><svg><div hidden/>${PLANTED}</svg>${PLANTED}</main>`,
    `<main><p>Open daily.</p><math><div hidden/>${PLANTED}</math>${PLANTED}</main>`,
    // Without a doctype, a <table> stays inside an open <p>.
    `<main><p>Open daily.</p><p hidden><table><tr><td>${PLANTED}</td></tr></table></main>`,
  ];
  for (const html of cases) {
    assert.equal(htmlToText(html).replace('-->', '').trim(), 'Open daily.', html);
  }
});

test('elements a browser does not display stay out', () => {
  for (const tag of ['iframe', 'object', 'video', 'audio', 'canvas', 'noembed', 'noframes', 'dialog']) {
    const html = `<main><p>Open daily.</p><${tag}><p>${PLANTED}</p></${tag}></main>`;
    assert.equal(htmlToText(html), 'Open daily.', tag);
  }
  assert.equal(htmlToText('<main><dialog open><p>Open daily.</p></dialog></main>'), 'Open daily.');
  // MathML shows text only in its token elements, so a formula stays and text placed straight in <math> does not.
  // <rp> is the fallback a browser that shows ruby hides.
  assert.equal(htmlToText(`<main><p>Open daily.</p><math>${PLANTED}<mrow>${PLANTED}</mrow></math></main>`),
    'Open daily.');
  assert.equal(htmlToText('<main><p>Area <math><mi>π</mi><msup><mi>r</mi><mn>2</mn></msup></math></p></main>'),
    'Area π r 2');
  assert.equal(htmlToText(`<main><p>Open <ruby>daily<rp>${PLANTED}</rp><rt>d</rt></ruby>.</p></main>`), 'Open daily d .');
});

test('a hidden <main> is not taken as the main content', () => {
  const html = `<body><main hidden>${PLANTED}</main><article><p>Open daily.</p></article></body>`;
  assert.equal(htmlToText(html), 'Open daily.');
});

test('a very deep or very wide page does not overflow the call stack', () => {
  assert.equal(htmlToText(`<main>${'<div>'.repeat(100000)}Open daily.</main>`), 'Open daily.');
  assert.equal(htmlToText(`<main>${'<b>a</b>'.repeat(300000)}</main>`).length, 600000 - 1);
});

test('the title is the first visible <h1>, never one in a comment, an attribute or a hidden element', () => {
  const cases = [
    `<body><!-- <h1>${PLANTED}</h1> --><main><h1>Opening hours</h1></main></body>`,
    `<body><h1 hidden>${PLANTED}</h1><main><h1>Opening hours</h1></main></body>`,
    `<body><div title="<h1>${PLANTED}</h1>"></div><main><h1>Opening hours</h1></main></body>`,
    `<body><main><h1>Opening <span style="display:none">${PLANTED}</span>hours</h1></main></body>`,
  ];
  for (const html of cases) {
    assert.equal(pageTitle(html), 'Opening hours', html);
  }
});

test('without a visible <h1>, the title comes from the document head', () => {
  const html = `<head><title>Opening &amp; hours</title></head><body><h1 hidden>${PLANTED}</h1>`
    + `<p><title>${PLANTED}</title></p></body>`;
  assert.equal(pageTitle(html), 'Opening & hours');
  assert.equal(pageTitle('<p>No title.</p>'), '');
  // A logo image in the <h1> leaves it with no text, so the head's title is used.
  assert.equal(pageTitle('<head><title>Lotus Lane</title></head><body><h1><img alt="Lotus"></h1></body>'), 'Lotus Lane');
});

test('a heading with no text leaves no lone # in the text', () => {
  assert.equal(htmlToText('<main><h2> </h2><p>Open daily.</p><h3><img alt="x"></h3></main>'), 'Open daily.');
});

test('a robots noindex is read from the parsed page, as a crawler reads it', () => {
  const noindex = [
    '<head><meta name="robots" content="noindex"></head>',
    '<head><meta name=robots content=noindex></head>',
    '<head><meta content="noindex, nofollow" name="ROBOTS"></head>',
    '<head><meta name="robots" content="none"></head>',
    '<body><p>x</p><meta name="robots" content="noindex"></body>',
    '<head><meta name="robots" content="noindex nofollow"></head>',
    '<head><meta name="robots" content="noindex;"></head>',
    '<head><noscript><meta name="robots" content="noindex"></noscript></head>',
  ];
  for (const html of noindex) {
    assert.equal(isNoindex(parse(html)), true, html);
  }
  const indexed = [
    '<head><!-- <meta name="robots" content="noindex"> --></head>',
    '<head><meta name="robots" content="index, follow"></head>',
    '<body><div title=\'<meta name="robots" content="noindex">\'>x</div></body>',
    '<head><meta name="description" content="noindex"></head>',
    '<head><meta name="robots" content="index, follow, max-image-preview:none"></head>',
    '<head><meta name="robots" content="noindexing-is-not-a-directive"></head>',
  ];
  for (const html of indexed) {
    assert.equal(isNoindex(parse(html)), false, html);
  }
  // A Map has the same get() as the Headers of a fetch response.
  assert.equal(isNoindex(parse('<p>x</p>'), new Map([['x-robots-tag', 'none']])), true);
  assert.equal(isNoindex(parse('<p>x</p>'), new Map([['x-robots-tag', 'googlebot: noindex']])), true);
  assert.equal(isNoindex(parse('<p>x</p>'), new Map([['x-robots-tag', 'noarchive']])), false);
  assert.equal(isNoindex(parse('<p>x</p>'), new Map([['x-robots-tag', 'max-image-preview:none']])), false);
  assert.equal(isNoindex(parse('<p>x</p>'), new Map([['x-robots-tag', 'max-image-preview: none, index']])), false);
  assert.equal(isNoindex(parse('<p>x</p>'), new Map([['x-robots-tag', 'noindex nofollow']])), true);
  assert.equal(isNoindex(parse('<p>x</p>'), new Map([['x-robots-tag', 'NOINDEX, nofollow']])), true);
});

test('<main> is preferred over an earlier <article>', () => {
  const html = '<body><article><p>Teaser.</p></article><main><p>Open daily.</p></main></body>';
  assert.equal(htmlToText(html), 'Open daily.');
});
