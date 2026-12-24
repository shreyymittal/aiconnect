// The elements open at a point of the page and the formatting left open there, kept as a browser keeps them. Each
// element belongs to a few groups, such as the ones an end tag cannot reach across, and the last open member of a
// group is found at once, so a page of any depth takes a time in proportion to its length.

export const words = (text) => text.split(' ');

export const BLOCKS = new Set(words('address article aside blockquote center details dialog dir div dl fieldset '
  + 'figcaption figure footer header hgroup listing main menu nav ol pre search section summary ul'));
export const HEADINGS = new Set(words('h1 h2 h3 h4 h5 h6'));
const ROW_GROUPS = new Set(words('tbody tfoot thead'));
const TABLE_MODE = new Set(['table', 'tr', ...ROW_GROUPS]);
const CELLS = new Set(words('td th caption'));
// An element that keeps the formatting left open inside it from going on after it.
const EMBEDS = new Set(words('applet marquee object'));
export const ISOLATES = new Set([...CELLS, ...EMBEDS, 'template']);
const SCOPES = new Set([...ISOLATES, 'table', 'select']);
const SPECIAL = new Set([...SCOPES, ...BLOCKS, ...HEADINGS, ...ROW_GROUPS, ...words('button dd dt form li p tr')]);
SPECIAL.delete('dialog');
const FOREIGN_SCOPES = new Set(words('mi mo mn ms mtext annotation-xml foreignobject desc title'));
const ENDS_WITH_PARENT = new Set(words('dd dt li optgroup option p rb rp rt rtc'));
// The formatting left open at one point, and the times a page opens it again in new paragraphs. A page past either is
// broken beyond reading, and following it would take far more time and memory than its length.
const MAX_FORMATTING = 100;
const MAX_REOPENED = 100000;
const ROOT_GROUPS = ['html', 'special', 'item scope', 'scope', 'button scope', 'list scope', 'isolate', 'cell mode'];

// The groups an element belongs to. `space` is html, svg or math.
function groupsOf({ name, space }) {
  if (space !== 'html') {
    const isScope = FOREIGN_SCOPES.has(name);
    return [`${space}:${name}`, ...(isScope ? ['special', 'scope', 'button scope', 'list scope', 'item scope'] : [])];
  }
  const groups = ['html', `html:${name}`];
  const add = (isMember, ...names) => isMember && groups.push(...names);
  add(SPECIAL.has(name), 'special');
  add(SPECIAL.has(name) && !['address', 'div', 'p'].includes(name), 'item scope');
  add(SCOPES.has(name), 'scope', 'button scope', 'list scope');
  add(name === 'button', 'button scope');
  add(name === 'ol' || name === 'ul', 'list scope');
  add(HEADINGS.has(name), 'heading');
  add(ISOLATES.has(name), 'isolate');
  add(TABLE_MODE.has(name), 'table mode');
  add(CELLS.has(name) || name === 'template', 'cell mode');
  add(ROW_GROUPS.has(name), 'row group');
  return groups;
}

function sameAttributes(one, other) {
  return one.size === other.size && [...one].every(([name, value]) => other.get(name) === value);
}

export class OpenElements {
  constructor(isHidden) {
    this.isHidden = isHidden;
    this.root = {
      name: '#document',
      space: 'html',
      attributes: new Map(),
      children: [],
      hidden: false,
      groups: ROOT_GROUPS,
      formattingStart: 0,
    };
    // The first element of each name that a visitor sees.
    this.firstShown = new Map();
    // The open elements, outermost first, and for each group the places of its members among them.
    this.open = [];
    this.places = new Map();
    // The formatting elements opened and not closed by their own tag, whether still among the open ones or not.
    this.formatting = [];
    this.reopened = 0;
    this.form = null;
    this.isInDoubt = false;
    this.push(this.root);
  }

  // The rest of the page counts as hidden. Its robots tags are still read.
  doubt() {
    this.isInDoubt = true;
  }

  get current() {
    return this.open.at(-1);
  }

  // The place of the last open element of a group, or -1.
  last(group) {
    return this.places.get(group)?.at(-1) ?? -1;
  }

  isIn(name, scope) {
    const place = this.last(`html:${name}`);
    return place > 0 && place >= this.last(scope);
  }

  get isInTemplate() {
    return this.last('html:template') > 0;
  }

  get isInSelect() {
    return this.last('html:select') > this.last('html:template');
  }

  get isBetweenCells() {
    return this.last('html:table') > this.last('html:template')
      && this.last('table mode') > this.last('cell mode');
  }

  push(node) {
    node.place = this.open.length;
    node.isOpen = true;
    this.open.push(node);
    for (const group of node.groups) {
      if (!this.places.has(group)) {
        this.places.set(group, []);
      }
      this.places.get(group).push(node.place);
    }
  }

  // Closes the open elements from `place` on. `hasEndTag` says that the page closes the one at `place` by name. When an
  // <object> closes with a table around it, or a cell with a <template>, a browser keeps formatting opened inside.
  closeFrom(place, hasEndTag = false) {
    const isTemplate = this.open[place]?.name === 'template';
    while (this.open.length > place) {
      const node = this.open.pop();
      node.isOpen = false;
      node.groups.forEach((group) => this.places.get(group).pop());
      if (node.formattingStart !== undefined) {
        const isNamed = hasEndTag && node.place === place;
        if (!isNamed && (EMBEDS.has(node.name) || isTemplate)) {
          this.doubt();
        }
        this.formatting.length = node.formattingStart;
      }
    }
  }

  close(name, scope) {
    if (this.isIn(name, scope)) {
      this.closeFrom(this.last(`html:${name}`), true);
    }
  }

  closeParagraph() {
    this.close('p', 'button scope');
  }

  // Closes the elements that end with their parent, such as <li> and <p>, at the end of the open ones.
  closeImplied(kept) {
    while (this.current.space === 'html' && ENDS_WITH_PARENT.has(this.current.name) && this.current.name !== kept) {
      this.closeFrom(this.current.place);
    }
  }

  closeOptions(names) {
    for (const name of names) {
      if (this.current.name === name) {
        this.closeFrom(this.current.place);
      }
    }
  }

  // Adds an element with no content.
  add({ name, attributes }, space = 'html') {
    const parent = this.current;
    const hidesItself = this.isHidden(name, attributes);
    const hidden = hidesItself || parent.hidden || this.isInDoubt;
    const node = { name, space, attributes, children: [], hidesItself, hidden };
    node.groups = groupsOf(node);
    parent.children.push(node);
    if (!node.hidden && !this.firstShown.has(name)) {
      this.firstShown.set(name, node);
    }
    return node;
  }

  // Adds an element and opens it.
  insert(token, space) {
    const node = this.add(token, space);
    if (node.groups.includes('isolate')) {
      node.formattingStart = this.formatting.length;
    }
    this.push(node);
    return node;
  }

  addText(text) {
    if (!this.isInDoubt) {
      this.current.children.push({ name: '#text', text });
    }
  }

  get formattingStart() {
    return this.open[this.last('isolate')].formattingStart;
  }

  // Opens again the formatting that an ending parent closed: a bold left open in a paragraph goes on in the next one,
  // and so does a hidden one.
  reopenFormatting() {
    let index = this.formatting.length;
    while (index > this.formattingStart && !this.formatting[index - 1].isOpen) {
      index -= 1;
    }
    this.reopened += this.formatting.length - index;
    if (this.reopened > MAX_REOPENED) {
      this.doubt();
      return;
    }
    for (; index < this.formatting.length; index += 1) {
      this.formatting[index] = this.insert(this.formatting[index]);
    }
  }

  // A browser keeps three of the same formatting tag at most.
  openFormatting(token) {
    const isSame = (node) => node.name === token.name && sameAttributes(node.attributes, token.attributes);
    const same = this.formatting.slice(this.formattingStart).filter(isSame);
    if (same.length >= 3) {
      this.formatting.splice(this.formatting.indexOf(same[0]), 1);
    }
    if (this.formatting.length >= MAX_FORMATTING) {
      this.doubt();
      return;
    }
    this.formatting.push(this.insert(token));
  }

  lastFormatting(name) {
    return this.formatting.slice(this.formattingStart).findLast((node) => node.name === name);
  }

  closeFormatting(name) {
    if (this.current.space === 'html' && this.current.name === name && !this.formatting.includes(this.current)) {
      this.closeFrom(this.current.place);
      return;
    }
    const node = this.lastFormatting(name);
    if (!node) {
      this.closeOther(name);
    } else if (!node.isOpen) {
      this.formatting.splice(this.formatting.indexOf(node), 1);
    } else if (node.place > this.last('scope')) {
      this.formatting.splice(this.formatting.indexOf(node), 1);
      if (node.place > this.last('special')) {
        this.closeFrom(node.place);
      } else {
        this.closeAroundBlocks(node);
      }
    }
  }

  // </b> with blocks open inside the <b>: the blocks stay open, outside of it, with the formatting between them, and
  // the other elements close. A browser does it for 7 blocks, and keeps the 3 formatting tags nearest to each block.
  closeAroundBlocks(node) {
    const kept = [];
    const dropped = [node];
    let blocks = 0;
    let between = [];
    for (const inner of this.open.slice(node.place + 1)) {
      if (inner.groups.includes('special')) {
        const isLost = between.slice(0, -3).some((element) => this.formatting.includes(element));
        blocks += 1;
        if (isLost || blocks > 7) {
          this.doubt();
          return;
        }
        for (const element of between) {
          (this.formatting.includes(element) ? kept : dropped).push(element);
        }
        kept.push(inner);
        between = [];
      } else {
        between.push(inner);
      }
    }
    this.closeFrom(node.place);
    const wasHiding = dropped.some((element) => element.hidesItself);
    kept.forEach((element) => (wasHiding ? this.replace(element) : this.push(element)));
  }

  // Opens a copy of an element that closed, for what follows it.
  replace(element) {
    const copy = this.insert(element);
    const index = this.formatting.indexOf(element);
    if (index >= 0) {
      this.formatting[index] = copy;
    }
    if (this.form === element) {
      this.form = copy;
    }
  }

  // An end tag with no rule of its own ends the last element of its name, unless a block opened since.
  closeOther(name) {
    this.close(name, 'special');
  }
}
