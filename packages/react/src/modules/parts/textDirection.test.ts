// The direction of the answer's lists: that of the text above them, or of their own first letter, and the same
// at every piece of a streaming answer once the list has a letter.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerBlocks } from './answerMarkdown.ts';
import { firstStrongDirection } from './textDirection.ts';

// The direction of the first list of the answer, as the module draws it at each length of the streaming text.
function listDirections(answer: string): ('rtl' | 'ltr' | undefined)[] {
  const directions: ('rtl' | 'ltr' | undefined)[] = [];
  for (let end = 1; end <= answer.length; end += 1) {
    const list = answerBlocks(answer.slice(0, end), true).find((block) => block.kind === 'list');
    if (list?.kind === 'list') {
      directions.push(list.dir);
    }
  }
  return directions;
}

test('a list under Hebrew text is right to left from its first piece, even when its items start in Latin', () => {
  const directions = listDirections('ספרים שקטים:\n\n1. Piranesi\n2. פירנזי\n3. Gilead');
  assert.ok(directions.length > 20);
  assert.deepEqual(new Set(directions), new Set(['rtl']));
});

test('a list under English text in a Hebrew answer stays left to right when a Hebrew item arrives', () => {
  const directions = listDirections('Three calm reads:\n\n1. Piranesi\n2. פירנזי\n3. גלעד');
  assert.deepEqual(new Set(directions), new Set(['ltr']));
});

test('a list with no text above takes its first letter, and keeps it as the next items arrive', () => {
  const directions = listDirections('1. 2024\n2. Piranesi\n3. פירנזי');
  // `1. 2024` has no letter yet, so the module's own direction holds until `P` arrives.
  const first = directions.findIndex((dir) => dir !== undefined);
  assert.deepEqual(new Set(directions.slice(0, first)), new Set([undefined]));
  assert.deepEqual(new Set(directions.slice(first)), new Set(['ltr']));
});

test('a list takes the direction of the list above it, and a quotation reads its own lines', () => {
  const [, second] = answerBlocks('ספרים:\n1. Piranesi\n- Gilead').filter((block) => block.kind === 'list');
  assert.equal(second.kind === 'list' && second.dir, 'rtl');
  const [, quote] = answerBlocks('Notes:\n\n> - פריט\n> - עוד');
  assert.equal(quote.kind === 'quote' && quote.blocks[0].kind === 'list' && quote.blocks[0].dir, 'rtl');
});

test('a right to left script above U+FFFF reads right to left, and a left to right one there stays so', () => {
  // Adlam (Fula), Mende Kikakui, Hanifi Rohingya and Yezidi, each a pair of UTF-16 code units per letter.
  const rightToLeft = ['\u{1E900}\u{1E922}\u{1E924}', '\u{1E800}\u{1E801}', '\u{10D00}\u{10D01}', '\u{10E80}\u{10E81}'];
  for (const text of rightToLeft) {
    assert.equal(firstStrongDirection(`12 ${text}`), 'rtl', text);
  }
  // Gothic, a mathematical bold letter and a CJK ideograph of plane 2.
  for (const text of ['\u{10330}', '\u{1D400}', '\u{20000}']) {
    assert.equal(firstStrongDirection(text), 'ltr', text);
  }
});

test('a list and a table under Adlam text are right to left, as the paragraph above them is', () => {
  const directions = listDirections('\u{1E900}\u{1E922}\u{1E924}:\n\n1. Piranesi\n2. Gilead');
  assert.ok(directions.length > 10);
  assert.deepEqual(new Set(directions), new Set(['rtl']));
  const [table] = answerBlocks('| \u{1E900}\u{1E922} | 12 |\n| --- | --- |\n| Piranesi | 9 |');
  assert.equal(table.kind === 'table' && table.dir, 'rtl');
});
