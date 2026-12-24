// Builds the tree of a page from its tokens with the rules a browser follows, so an element ends where a browser
// ends it: a <li> ends the one before it, a <td> closes its cell, a bold left open goes on in the next paragraph.
// `isHidden` says which elements a visitor does not see, and everything inside one is hidden with it.
//
// Where broken markup leaves a doubt on where an element ends, the rest of the page counts as hidden: a passage lost
// is safer than a hidden one indexed. `doubt` below is called for each such case.

import { BLOCKS, HEADINGS, ISOLATES, OpenElements, words } from './openElements.mjs';
import { decodeEntities, tokenReader } from './tokens.mjs';

const RAW = new Set(words('script style title textarea xmp iframe noembed noframes noscript'));
const VOID = new Set(words('area base basefont bgsound br embed frame hr image img input keygen link meta param source '
  + 'track wbr'));
const HEAD = new Set(words('html head base basefont bgsound link meta title noscript noframes style script template'));
// Void elements and raw ones before which a browser does not open again the formatting left open.
const KEEPS_FORMATTING = new Set(words('base basefont bgsound frame hr link meta param source track script style title '
  + 'textarea iframe noembed noframes noscript'));
const FORMATTING = new Set(words('a b big code em font i nobr s small strike strong tt u'));
const TABLE_PARTS = new Set(words('caption col colgroup tbody td tfoot th thead tr'));
// The HTML tags that end an SVG or a MathML element they are found in.
const BREAKS_OUT = new Set(words('b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 head hr '
  + 'i img li listing menu meta nobr ol p pre ruby s small span strong strike sub sup table tt u ul var'));
// A <font> with one of these ends it too.
const FONT_ATTRIBUTES = ['color', 'face', 'size'];
// What a <select> may hold for browsers old and new to agree on where it ends.
const IN_SELECT = new Set(words('option optgroup hr button div span img b i em strong small legend selectedcontent '
  + 'script template'));

// An element inside SVG or MathML whose content is HTML again.
function holdsHtml({ name, space, attributes }) {
  if (space === 'svg') {
    return ['foreignobject', 'desc', 'title'].includes(name);
  }
  return space === 'math' && (['mi', 'mo', 'mn', 'ms', 'mtext'].includes(name) || (name === 'annotation-xml'
    && /^(?:text\/html|application\/xhtml\+xml)$/i.test(attributes.get('encoding') ?? '')));
}

// Whether a <table> closes the <p> it is found in: yes in a page with a modern doctype or one of the
// W3C's XHTML 1 and HTML 4.01 ones, no without a doctype, and undefined for any other.
function tableClosesParagraph(doctype) {
  const modern = /^\s*html\s*(?:system\s*["']about:legacy-compat["']\s*)?$/i;
  const w3c = /^\s*html\s+public\s*"-\/\/W3C\/\/DTD (?:XHTML 1\.[01]|HTML 4\.01)[^"]*"\s*"http:\/\/www\.w3\.org\//i;
  return modern.test(doctype) || w3c.test(doctype) || undefined;
}

const isBlank = (text) => /^[\t\n\f\r ]*$/.test(text);

class TreeBuilder extends OpenElements {
  constructor(html, isHidden) {
    super(isHidden);
    this.reader = tokenReader(html);
    this.tableClosesParagraph = false;
    this.isStarted = false;
    this.isInBody = false;
    this.hasTitle = false;
    this.page = {
      root: this.root, firstShown: this.firstShown, title: '', metas: [], noscripts: [], isHidden: false,
    };
  }

  build() {
    for (let token = this.reader.next(false); token; token = this.reader.next(this.current.space !== 'html')) {
      if (token.type === 'start') {
        this.readStart(token);
      } else if (token.type === 'end' && !this.isInDoubt) {
        this.readEnd(token.name);
      } else if (token.type === 'text' && !this.isInDoubt) {
        this.readText(token.value);
      } else if (token.type === 'doctype' && !this.isStarted) {
        this.tableClosesParagraph = tableClosesParagraph(token.value);
      }
      this.isStarted ||= token.type !== 'comment' && !(token.type === 'text' && isBlank(token.value));
    }
    return { ...this.page, isInDoubt: this.isInDoubt };
  }

  readText(text) {
    const { current } = this;
    if (current.space === 'html' || holdsHtml(current)) {
      const blank = isBlank(text);
      this.isInBody ||= !blank && !this.isInTemplate;
      if (this.isInBody && !this.isInSelect && !(blank && this.isBetweenCells)) {
        this.reopenFormatting();
      }
    }
    this.addText(text);
  }

  readStart(token) {
    if (this.isInDoubt) {
      this.readHeadTag(token);
      return;
    }
    const { current } = this;
    const { name, attributes } = token;
    const isForeign = current.space !== 'html' && !(holdsHtml(current) && name !== 'mglyph' && name !== 'malignmark')
      && !(current.name === 'annotation-xml' && name === 'svg');
    if (!isForeign) {
      this.readHtmlStart(token);
    } else if (BREAKS_OUT.has(name) || (name === 'font' && FONT_ATTRIBUTES.some((key) => attributes.has(key)))) {
      this.breakOut();
      this.readHtmlStart(token);
    } else if (token.selfClosing) {
      this.add(token, current.space);
    } else {
      this.insert(token, current.space);
    }
  }

  breakOut() {
    while (this.current.space !== 'html' && !holdsHtml(this.current)) {
      this.closeFrom(this.current.place);
    }
  }

  readHtmlStart(token) {
    const { name } = token;
    this.isInBody ||= !HEAD.has(name) && !this.isInTemplate;
    if (name === 'html' || name === 'body' || name === 'head') {
      this.readHeadTag(token);
    } else if ((this.isInSelect && !IN_SELECT.has(name)) || name === 'frameset' || name === 'plaintext') {
      this.doubt();
    } else if (RAW.has(name) || VOID.has(name)) {
      this.readLeaf(token);
    } else if (this.isInSelect) {
      this.readSelectStart(token);
    } else if (TABLE_PARTS.has(name)) {
      this.readTablePart(token);
    } else if (FORMATTING.has(name)) {
      this.readFormatting(token);
    } else {
      this.readElement(token);
    }
  }

  // A void element, or one whose content is text.
  readLeaf(token) {
    const { name } = token;
    if (name === 'hr' || name === 'xmp') {
      this.closeParagraph();
    }
    if (!KEEPS_FORMATTING.has(name) && !this.isInSelect) {
      this.reopenFormatting();
    }
    if (this.isInSelect && name === 'hr') {
      this.closeOptions(['option', 'optgroup']);
    }
    const node = this.add(token);
    const text = this.readHeadTag(token);
    if (name === 'textarea' || name === 'xmp') {
      node.children.push({ name: '#text', text: name === 'xmp' ? text : decodeEntities(text) });
    } else if (name === 'title' && !this.isInBody && this.current === this.root && !this.hasTitle) {
      this.hasTitle = true;
      this.page.title = decodeEntities(text);
    }
  }

  // Keeps a <meta>, the content of a <noscript> and whether the page hides itself, since a browser gives the page the
  // attributes of every <html> and <body> tag it meets. Returns the text of a raw element, empty when the page never
  // closes it.
  readHeadTag({ name, attributes }) {
    if (name === 'meta') {
      this.page.metas.push(attributes);
    } else if (name === 'html' || name === 'body') {
      this.page.isHidden ||= this.isHidden(name, attributes);
    }
    if (!RAW.has(name)) {
      return '';
    }
    const { content, closed } = this.reader.readRaw(name);
    if (name === 'noscript') {
      this.page.noscripts.push(content);
    }
    return closed ? content : '';
  }

  readFormatting(token) {
    const { name } = token;
    const before = name === 'a' ? this.lastFormatting('a') : null;
    if (before) {
      this.closeFormatting('a');
      if (before.isOpen || this.formatting.includes(before)) {
        this.doubt();
        return;
      }
    }
    this.reopenFormatting();
    if (name === 'nobr' && this.isIn('nobr', 'scope')) {
      this.closeFormatting('nobr');
      this.reopenFormatting();
    }
    this.openFormatting(token);
  }

  readElement(token) {
    const { name } = token;
    if (name === 'table') {
      this.readTable(token);
    } else if (name === 'form') {
      this.readForm(token);
    } else if (BLOCKS.has(name) || HEADINGS.has(name) || name === 'p') {
      this.closeParagraph();
      if (HEADINGS.has(name) && this.current.groups.includes('heading')) {
        this.closeFrom(this.current.place);
      }
      this.insert(token);
    } else if (name === 'li' || name === 'dd' || name === 'dt') {
      const names = name === 'li' ? ['li'] : ['dd', 'dt'];
      names.forEach((sibling) => this.close(sibling, 'item scope'));
      this.closeParagraph();
      this.insert(token);
    } else if (['rb', 'rtc', 'rt', 'rp'].includes(name)) {
      if (this.isIn('ruby', 'scope')) {
        this.closeImplied(name === 'rt' || name === 'rp' ? 'rtc' : undefined);
      }
      this.insert(token);
    } else if (name === 'template') {
      this.insert(token);
    } else {
      this.readInline(token);
    }
  }

  readInline(token) {
    const { name } = token;
    if (name === 'button') {
      this.close('button', 'scope');
    } else if (name === 'option' || name === 'optgroup') {
      this.closeOptions(['option']);
    }
    this.reopenFormatting();
    if (name !== 'svg' && name !== 'math') {
      this.insert(token);
    } else if (token.selfClosing) {
      this.add(token, name);
    } else {
      this.insert(token, name);
    }
  }

  readForm(token) {
    if (this.isInTemplate) {
      this.closeParagraph();
      this.insert(token);
    } else if (!this.form && this.isBetweenCells) {
      this.form = this.add(token);
    } else if (!this.form) {
      this.closeParagraph();
      this.form = this.insert(token);
    }
  }

  readTable(token) {
    if (this.isBetweenCells) {
      this.closeFrom(this.last('html:table'));
    }
    if (this.isIn('p', 'button scope') && this.tableClosesParagraph === undefined) {
      this.doubt();
      return;
    }
    if (this.tableClosesParagraph) {
      this.closeParagraph();
    }
    this.insert(token);
  }

  // A part of a table closes the parts before it, and opens the row and the row group the page leaves out.
  readTablePart(token) {
    const { name } = token;
    const table = this.last('html:table');
    if (table <= this.last('html:template')) {
      this.readPartOutsideTable(token);
      return;
    }
    if (name === 'td' || name === 'th') {
      if (this.last('html:tr') < table) {
        this.readTablePart({ name: 'tr', attributes: new Map() });
      }
      this.closeFrom(this.last('html:tr') + 1);
    } else if (name === 'tr') {
      if (this.last('row group') < table) {
        this.readTablePart({ name: 'tbody', attributes: new Map() });
      }
      this.closeFrom(this.last('row group') + 1);
    } else {
      this.closeFrom(table + 1);
    }
    if (name !== 'col' && name !== 'colgroup') {
      this.insert(token);
    }
  }

  // With no table open the tag is ignored, except in a <template>, where it says how to read what follows.
  readPartOutsideTable(token) {
    if (!this.isInTemplate) {
      return;
    }
    if (token.name === 'col' || token.name === 'colgroup') {
      this.doubt();
    } else {
      this.insert(token);
    }
  }

  // Browsers read what a <select> holds in two ways, since the select a site can style came in 2025. The tags of
  // IN_SELECT closed in order read the same in both.
  readSelectStart(token) {
    const { name } = token;
    const hasButton = this.last('html:button') > this.last('html:select');
    if ((name === 'button' && hasButton) || (name === 'div' && this.last('html:p') > 0)) {
      this.doubt();
      return;
    }
    if (name === 'option') {
      this.closeOptions(['option']);
    } else if (name === 'optgroup') {
      this.closeOptions(['option', 'optgroup']);
    }
    this.insert(token);
  }

  readSelectEnd(name) {
    const select = this.last('html:select');
    const isOption = (node) => node.name === 'option' || node.name === 'optgroup';
    if (name === 'select' && this.open.slice(select + 1).every(isOption)) {
      this.closeFrom(select);
    } else if (this.current.name === name) {
      this.closeFrom(this.current.place);
    } else if (name === 'optgroup' && this.current.name === 'option') {
      this.closeOptions(['option', 'optgroup']);
    } else if (!(isOption({ name }) && this.current.place === select)) {
      this.doubt();
    }
  }

  readEnd(name) {
    if (this.current.space !== 'html') {
      if (name === 'p' || name === 'br') {
        this.breakOut();
      } else {
        const place = Math.max(this.last(`svg:${name}`), this.last(`math:${name}`));
        if (place > this.last('html')) {
          this.closeFrom(place);
          return;
        }
      }
    }
    this.readHtmlEnd(name);
  }

  readHtmlEnd(name) {
    if (name === 'template') {
      if (this.isInTemplate) {
        this.closeFrom(this.last('html:template'), true);
      }
    } else if (this.isInSelect) {
      this.readSelectEnd(name);
    } else if (name === 'table' || TABLE_PARTS.has(name)) {
      const outer = Math.max(this.last('html:template'), name === 'table' ? -1 : this.last('html:table'));
      if (this.last(`html:${name}`) > outer) {
        this.closeFrom(this.last(`html:${name}`));
      }
    } else if (FORMATTING.has(name)) {
      this.closeFormatting(name);
    } else if (HEADINGS.has(name)) {
      if (this.last('heading') > this.last('scope')) {
        this.closeFrom(this.last('heading'));
      }
    } else if (name === 'form') {
      this.closeForm();
    } else if (name === 'br') {
      this.readHtmlStart({ name, attributes: new Map() });
    } else if (name !== 'body' && name !== 'html') {
      this.closeElement(name);
    }
  }

  closeElement(name) {
    if (name === 'p') {
      if (!this.isIn('p', 'button scope')) {
        this.insert({ name, attributes: new Map() });
      }
      this.closeParagraph();
    } else if (name === 'li') {
      this.close(name, 'list scope');
    } else if (BLOCKS.has(name) || ISOLATES.has(name) || ['button', 'dd', 'dt'].includes(name)) {
      this.close(name, 'scope');
    } else {
      this.closeOther(name);
    }
  }

  // </form> takes the form out of the open elements and leaves open what it holds, as on a page whose tags cross.
  closeForm() {
    if (this.isInTemplate) {
      this.close('form', 'scope');
      return;
    }
    const { form } = this;
    this.form = null;
    if (form?.isOpen && form.place > this.last('scope')) {
      this.closeImplied();
      const inner = this.open.slice(form.place + 1);
      this.closeFrom(form.place);
      inner.forEach((node) => this.push(node));
    }
  }
}

// The page as { root, firstShown, title, metas, noscripts, isHidden }: its tree, the first element of each name that
// a visitor sees, the title of its head, the attributes of its <meta> tags, the source of its <noscript> elements, and
// whether its <html> or its <body> is hidden. A node of the tree is { name, space, children, hidden } or
// { name: '#text', text }.
export function parsePage(html, isHidden) {
  return new TreeBuilder(html, isHidden).build();
}

// The attributes of the <meta> tags in the source of a <noscript>.
export function metaTagsOf(html) {
  const reader = tokenReader(html);
  const metas = [];
  for (let token = reader.next(false); token; token = reader.next(false)) {
    if (token.type === 'start' && token.name === 'meta') {
      metas.push(token.attributes);
    } else if (token.type === 'start' && RAW.has(token.name) && token.name !== 'noscript') {
      reader.readRaw(token.name);
    }
  }
  return metas;
}
