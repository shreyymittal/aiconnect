// The direction of the answer's blocks. A text reads the direction HTML's `dir="auto"` reads: that of its first
// letter that has a direction of its own. A table and a quotation name it on their element, since `auto` skips
// every element that holds a `dir` of its own, such as a list item or a cell, and would read nothing from a block
// made only of those. A list takes the direction of the text above it, so its numbers or bullets stay in one
// column whatever its items' words are, and keep their side while it streams.

import type { InlineRun } from './answerInline.ts';
import type { AnswerBlock } from './answerMarkdown.ts';

type Direction = 'rtl' | 'ltr';

const LETTER = /\p{L}/u;
// The scripts written from right to left, the blocks Unicode gives a right to left direction by default: Hebrew,
// Arabic, Syriac, Thaana, N'Ko and their presentation forms, and above U+FFFF the historic and living scripts of
// U+10800 to U+10FFF, such as Hanifi Rohingya and Yezidi, and of U+1E800 to U+1EFFF, such as Adlam and Mende
// Kikakui, which only a pattern with the `u` flag reads as one letter.
const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/** `rtl` or `ltr` from the first letter of the text, or undefined for a text with no letter, such as numbers. */
export function firstStrongDirection(text: string): Direction | undefined {
  const letter = LETTER.exec(text)?.[0];
  if (letter === undefined) {
    return undefined;
  }
  return RIGHT_TO_LEFT.test(letter) ? 'rtl' : 'ltr';
}

/** The text of inline runs, as the reader sees it. */
export function runsText(runs: InlineRun[]): string {
  return runs.map((run) => (run.kind === 'text' || run.kind === 'code' ? run.text : runsText(run.runs))).join('');
}

function blockText(block: AnswerBlock): string {
  switch (block.kind) {
    case 'paragraph':
    case 'heading':
      return runsText(block.runs);
    case 'list':
      return block.items.map(({ runs, blocks }) => [runsText(runs), ...(blocks ?? []).map(blockText)].join(' '))
        .join(' ');
    case 'table':
      return [block.header, ...block.rows].flat().map(runsText).join(' ');
    case 'quote':
      return block.blocks.map(blockText).join(' ');
    default:
      return '';
  }
}

/** The block with the direction of its first letter, named on the block where it has one. */
export function withDirection<Block extends Extract<AnswerBlock, { kind: 'table' | 'quote' }>>(block: Block): Block {
  const dir = firstStrongDirection(blockText(block));
  return dir ? { ...block, dir } : block;
}

function blockDirection(block: AnswerBlock): Direction | undefined {
  return block.kind === 'list' ? block.dir : firstStrongDirection(blockText(block));
}

/**
 * The direction a list opening after `blocks` takes: that of the nearest block above it with a letter, which is
 * the language the answer writes in there, so a Hebrew answer's list of Latin titles keeps its numbers on the
 * right and an English answer in a Hebrew module keeps them on the left. A list written under an item with no
 * such block above it in the item takes the direction of the list around it (`around`). A list with no letter
 * above it takes the direction of its own first letter (`firstItem`, then each item it adds while it has none).
 * Every line above the list has arrived by the time it opens, so its direction never changes as its items stream.
 */
export function listDirection(
  blocks: AnswerBlock[], firstItem: InlineRun[], around?: Direction,
): Direction | undefined {
  for (let at = blocks.length - 1; at >= 0; at -= 1) {
    const dir = blockDirection(blocks[at]);
    if (dir) {
      return dir;
    }
  }
  return around ?? firstStrongDirection(runsText(firstItem));
}
