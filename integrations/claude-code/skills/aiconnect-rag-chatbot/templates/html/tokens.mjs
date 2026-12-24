// Reads a page's HTML once, left to right, as a browser's tokenizer reads it: text, start tags with their
// attributes, end tags, comments and the doctype. A tag inside a comment, an attribute value or a script is not a
// tag, and a `>` inside them ends nothing. Each search starts where the last one stopped, so the time grows with the
// length of the page whatever it holds.

const MARKUP = /<(?:[a-z!?]|\/[^])/gi;
const TAG_NAME = /[^\t\n\f\r />]+/y;
const BEFORE_ATTRIBUTE = /[\t\n\f\r /]*/y;
const ATTRIBUTE_NAME = /[^\t\n\f\r />][^\t\n\f\r />=]*/y;
const SPACES = /[\t\n\f\r ]*/y;
const UNQUOTED_VALUE = /[^\t\n\f\r >]*/y;
const COMMENT_END = /--!?>/g;
const SCRIPT_MARK = /<!--|-->|<\/?script(?=[\t\n\f\r />])/gi;

// The named references that are decoded: ASCII punctuation, since `display&colon;none` hides an element, the
// letters and signs of Latin-1, and common typographic signs. Any other name stays as the page writes it.
const LATIN_1 = 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 '
  + 'sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml '
  + 'Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml '
  + 'times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave '
  + 'eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave '
  + 'uacute ucirc uuml yacute thorn yuml';
// Browsers decode these without a semicolon too.
const LEGACY_NAMES = new Map([
  ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['AMP', '&'], ['LT', '<'], ['GT', '>'], ['QUOT', '"'],
  ...LATIN_1.split(' ').map((name, index) => [name, String.fromCharCode(160 + index)]),
]);
const NAMES = new Map([...LEGACY_NAMES, ...Object.entries({
  apos: "'", Tab: '\t', NewLine: '\n', excl: '!', num: '#', dollar: '$', percnt: '%', lpar: '(', rpar: ')', ast: '*',
  plus: '+', comma: ',', period: '.', sol: '/', colon: ':', semi: ';', equals: '=', quest: '?', commat: '@',
  lsqb: '[', lbrack: '[', bsol: '\\', rsqb: ']', rbrack: ']', Hat: '^', lowbar: '_', grave: '`', lcub: '{',
  lbrace: '{', verbar: '|', vert: '|', rcub: '}', rbrace: '}', OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š',
  Yuml: 'Ÿ', euro: '€', trade: '™', hellip: '…', bull: '•', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’',
  sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', lsaquo: '‹', rsaquo: '›',
  lrm: '\u200e', rlm: '\u200f', zwj: '\u200d', zwnj: '\u200c',
})]);

// The characters browsers read for &#128; to &#159;.
const WINDOWS_1252 = '€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ';

function characterOf(code) {
  if (code >= 0x80 && code <= 0x9f) {
    return WINDOWS_1252[code - 0x80];
  }
  const isCharacter = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
  return isCharacter ? String.fromCodePoint(code) : '\ufffd';
}

export function decodeEntities(text) {
  return text.replace(/&(?:#(?:x([0-9a-f]+)|([0-9]+));?|([a-z][a-z0-9]*)(;?))/gi, (whole, hex, decimal, name, end) => {
    if (name === undefined) {
      return characterOf(hex ? parseInt(hex, 16) : Number(decimal));
    }
    return (end ? NAMES : LEGACY_NAMES).get(name) ?? whole;
  });
}

// ASCII letters alone: toLowerCase also turns the Kelvin sign into a k, which would make a tag of an unknown name.
function lowerCase(name) {
  return name.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

// Where the `</script` that ends a script starts, or -1. After `<!--`, a `<script>` in the code opens a level that
// takes its own `</script>`, until `-->`.
function scriptEnd(html, from) {
  let state = 'plain';
  SCRIPT_MARK.lastIndex = from;
  for (let mark = SCRIPT_MARK.exec(html); mark; mark = SCRIPT_MARK.exec(html)) {
    const text = mark[0].toLowerCase();
    if (text === '</script' && state !== 'nested') {
      return mark.index;
    }
    if (text === '-->') {
      state = 'plain';
    } else if (text === '</script') {
      state = 'escaped';
    } else if (text === '<script') {
      state = state === 'plain' ? 'plain' : 'nested';
    } else if (state === 'plain') {
      state = 'escaped';
      SCRIPT_MARK.lastIndex = mark.index + 2;
    }
  }
  return -1;
}

export function tokenReader(html) {
  let position = 0;

  function take(pattern) {
    pattern.lastIndex = position;
    const text = pattern.exec(html)?.[0] ?? '';
    position += text.length;
    return text;
  }

  // Moves after the next `mark`, or to the end of the page without one.
  function skipPast(mark, from) {
    const index = html.indexOf(mark, from);
    position = index < 0 ? html.length : index + mark.length;
  }

  function readValue() {
    take(SPACES);
    const quote = html[position];
    if (quote !== '"' && quote !== "'") {
      return take(UNQUOTED_VALUE);
    }
    const start = position + 1;
    skipPast(quote, start);
    return html.slice(start, position - 1);
  }

  // The attributes of a tag up to its `>`, and whether it ends with `/>`. An unquoted value takes the `/` before the
  // `>`, as in <a href=/shop/>, and then closes nothing.
  function readAttributes() {
    const attributes = new Map();
    let gap = take(BEFORE_ATTRIBUTE);
    while (position < html.length && html[position] !== '>') {
      const name = lowerCase(take(ATTRIBUTE_NAME));
      take(SPACES);
      let value = '';
      if (html[position] === '=') {
        position += 1;
        value = decodeEntities(readValue());
      }
      if (!attributes.has(name)) {
        attributes.set(name, value);
      }
      gap = take(BEFORE_ATTRIBUTE);
    }
    return { attributes, selfClosing: gap.endsWith('/') };
  }

  // A tag the page ends in the middle of is no tag, and nothing follows it.
  function readTag(type) {
    position += type === 'end' ? 2 : 1;
    const name = lowerCase(take(TAG_NAME));
    const { attributes, selfClosing } = readAttributes();
    if (position >= html.length) {
      return null;
    }
    position += 1;
    return { type, name, attributes, selfClosing };
  }

  function readComment() {
    const start = position + 4;
    if (html.startsWith('>', start) || html.startsWith('->', start)) {
      skipPast('>', start);
      return;
    }
    COMMENT_END.lastIndex = start;
    position = COMMENT_END.exec(html) ? COMMENT_END.lastIndex : html.length;
  }

  function readDeclaration(inForeign) {
    const start = position;
    if (html.startsWith('<!--', start)) {
      readComment();
    } else if (inForeign && html.startsWith('<![CDATA[', start)) {
      skipPast(']]>', start);
    } else {
      skipPast('>', start);
      if (/^<!doctype/i.test(html.slice(start, start + 9))) {
        return { type: 'doctype', value: html.slice(start + 9, position - 1) };
      }
    }
    return { type: 'comment' };
  }

  // The next token, or null at the end of the page. `inForeign` says that the element being read is an SVG or a
  // MathML one, where a CDATA section is text.
  function next(inForeign) {
    if (position >= html.length) {
      return null;
    }
    MARKUP.lastIndex = position;
    const index = MARKUP.exec(html)?.index ?? html.length;
    if (index > position) {
      const value = decodeEntities(html.slice(position, index));
      position = index;
      return { type: 'text', value };
    }
    if (/[a-z]/i.test(html[position + 1])) {
      return readTag('start');
    }
    if (html[position + 1] === '/' && /[a-z]/i.test(html[position + 2])) {
      return readTag('end');
    }
    return readDeclaration(inForeign);
  }

  // The content of an element whose tags are text, such as <script>, up to its end tag. `closed` is false when the
  // page never closes it and the content is the rest of the page.
  function readRaw(name) {
    const start = position;
    const pattern = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, 'gi');
    pattern.lastIndex = start;
    const end = name === 'script' ? scriptEnd(html, start) : pattern.exec(html)?.index ?? -1;
    position = end < 0 ? html.length : end;
    return { content: html.slice(start, position), closed: end >= 0 };
  }

  return { next, readRaw };
}
