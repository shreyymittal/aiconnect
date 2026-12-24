// The bookshop's one tool that changes something: it places an order for books of the catalog. Its MCP annotations
// say it writes, so a chat with tool approval shows a card before it runs, and the modules playground turns approval
// on for it. The orders live in the page's memory, numbered from 1, standing in for a real shop's order system.

import type { ToolDefinition } from '@tensorpass/aiconnect';
import { BOOKS } from './bookCatalog.ts';

export const PLACE_ORDER = 'place_order';

// The most copies of one book an order takes.
const MAX_COPIES = 5;

export const ORDER_TOOL: ToolDefinition = {
  name: PLACE_ORDER,
  title: 'Place an order',
  description: 'Order copies of a book of the catalog for the visitor. Call it only when the visitor asks to buy.',
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      title: {
        type: 'string', enum: BOOKS.map((book) => book.title), description: 'The book, as the catalog names it.',
      },
      copies: { type: 'integer', minimum: 1, maximum: MAX_COPIES, description: 'How many copies. 1 when left out.' },
    },
    required: ['title'],
  },
};

export interface BookOrder {
  order: number;
  title: string;
  copies: number;
}

// The order a call places, or the error the model reads for a book the catalog does not hold or a wrong count.
export function readOrder(args: Record<string, unknown>): Omit<BookOrder, 'order'> | { error: string } {
  const book = BOOKS.find((each) => each.title === args.title);
  if (!book) {
    return { error: `The catalog holds no book titled ${JSON.stringify(args.title)}.` };
  }
  // A model may send the count as text, such as "2". A boolean or an array is not a count, although Number() reads
  // true as 1 and [2] as 2.
  const value = args.copies ?? 1;
  const copies = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof copies !== 'number' || !Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES) {
    return { error: `copies must be a whole number from 1 to ${MAX_COPIES}.` };
  }
  return { title: book.title, copies };
}
