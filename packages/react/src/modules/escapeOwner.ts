// Whether an Escape belongs to a layer other than the module. One press closes one layer: the layer that answers
// the key cancels it, as the lightbox and the dictation bar do, and a site's <dialog> opened with showModal() or its
// open popover takes the key the browser sends inside it. A manual popover, such as a cookie banner, does not close
// on Escape, so it leaves the key to the module. A module that holds the browser's close watcher gets this
// order from the browser (closeRequest.ts). The panel and the popup beside the page on a computer hold none, nor does
// any module in a browser without CloseWatcher, such as Safari: they answer Escape with a keydown listener on the
// document, which reads here whether another layer took the press.

// A layer of the browser's top layer: a <dialog> opened with showModal() or an open popover, also inside a shadow root.
// Only the selectors this browser knows, since matches() throws on an unknown one (Safari 16 has no :popover-open).
const TOP_LAYER = ['dialog:modal', ':popover-open']
  .filter((selector) => typeof CSS === 'undefined' || CSS.supports(`selector(${selector})`)).join(', ');

export interface EscapePress {
  defaultPrevented: boolean;
  composedPath: () => EventTarget[];
}

// The part of a node the check reads, so the tests play the page with plain objects.
interface MatchingNode {
  matches?: (selectors: string) => boolean;
  popover?: string | null;
}

/**
 * True when another layer took the Escape: it cancelled the key, or the key was pressed inside a modal <dialog> or
 * an open popover that is not part of the module (`layer`). The connect window, a modal dialog of the SDK's own, is
 * told apart before this check, while it is open (useOverlay.ts).
 */
export function escapeOwnedElsewhere(press: EscapePress, layer: Pick<Node, 'contains'> | null): boolean {
  if (press.defaultPrevented) {
    return true;
  }
  if (!TOP_LAYER) {
    return false;
  }
  // Called on the event itself: composedPath() read off the event loses its `this` and throws. The path crosses
  // shadow roots, so it also finds a dialog a site's component holds in its own, where the event's target at the
  // document is the component's host element.
  const owner = press.composedPath().find((node) => {
    const element = node as MatchingNode;
    return element.matches?.(TOP_LAYER) && element.popover !== 'manual';
  });
  return owner ? !layer?.contains(owner as Node) : false;
}
