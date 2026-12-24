// escapeOwnedElsewhere against the Escape presses a module's keydown listener hears: on the page, inside the module,
// inside a site's modal <dialog> or open popover, also within a site component's shadow root, inside the module's own
// dialog-like layers, and cancelled by the layer that answered.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeOwnedElsewhere } from './escapeOwner.ts';

// A node of a played page. `state` is the top layer state it is in, if any, as matches() reads it.
function node(state?: 'dialog:modal' | ':popover-open') {
  return { matches: (selectors: string) => state !== undefined && selectors.split(', ').includes(state) };
}

// An Escape whose path runs through `path`, from the target out, as the event's composedPath() lists it.
function press(path: object[], defaultPrevented = false) {
  return { defaultPrevented, composedPath: () => path as EventTarget[] };
}

// The module's layer, holding the nodes listed.
function layer(...held: object[]) {
  return { contains: (other: Node | null) => held.includes(other as object) };
}

test('an Escape on the page or inside the module belongs to the module', () => {
  const field = node();
  assert.equal(escapeOwnedElsewhere(press([node(), node()]), layer(field)), false);
  assert.equal(escapeOwnedElsewhere(press([field, node()]), layer(field)), false);
  assert.equal(escapeOwnedElsewhere(press([]), layer()), false);
});

test('an Escape pressed inside a site\'s modal dialog belongs to the dialog', () => {
  const dialog = node('dialog:modal');
  assert.equal(escapeOwnedElsewhere(press([node(), dialog, node()]), layer()), true);
  // The dialog itself holds the focus when nothing in it does.
  assert.equal(escapeOwnedElsewhere(press([dialog, node()]), null), true);
});

test('a modal dialog inside a site component\'s shadow root takes the Escape too', () => {
  // The path crosses the shadow root, which has no matches(), and goes on through the component's host element.
  const dialog = node('dialog:modal');
  assert.equal(escapeOwnedElsewhere(press([node(), dialog, {}, node(), node()]), layer()), true);
});

test('an Escape pressed inside a site\'s open popover belongs to the popover', () => {
  const menu = node(':popover-open');
  assert.equal(escapeOwnedElsewhere(press([node(), menu, node()]), layer()), true);
});

test('an Escape pressed inside a site\'s manual popover, which Escape does not close, belongs to the module', () => {
  const banner = { ...node(':popover-open'), popover: 'manual' };
  assert.equal(escapeOwnedElsewhere(press([node(), banner, node()]), layer()), false);
});

test('a modal dialog or a popover inside the module leaves the Escape to the module', () => {
  const dialog = node('dialog:modal');
  const menu = node(':popover-open');
  assert.equal(escapeOwnedElsewhere(press([node(), dialog]), layer(dialog)), false);
  assert.equal(escapeOwnedElsewhere(press([node(), menu]), layer(menu)), false);
});

test('an Escape another layer cancelled belongs to that layer', () => {
  assert.equal(escapeOwnedElsewhere(press([node()], true), layer()), true);
});

test('a path of targets that are not elements, such as the document and the window, belongs to the module', () => {
  assert.equal(escapeOwnedElsewhere(press([{}, {}]), layer()), false);
});
