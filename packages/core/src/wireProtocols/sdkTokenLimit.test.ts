// A web account's answer that the token limit cut while it wrote a tool call, read through AiConnect.fetch by the
// OpenAI, Anthropic, Google and Vercel AI SDKs with their own retries on: each asks the account once and reads the
// reason of the limit in its own protocol. A stream the network cut after its first text is still asked again.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { createOpenAI } from '@ai-sdk/openai';
import { GoogleGenAI } from '@google/genai';
import { generateText, jsonSchema, tool } from 'ai';
import OpenAI from 'openai';
import { webSession } from '../webAccounts/openAiCompatibleSession.ts';
import { createWalletFetch } from './walletFetch.ts';

const SEARCH_SCHEMA = { type: 'object', properties: { query: { type: 'string' } } } as const;

function events(chunks: unknown[], end = 'data: [DONE]\n\n'): string {
  return chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + end;
}

const LOOK = { choices: [{ delta: { content: 'Let me look.' } }] };

// The model said a sentence and was writing the arguments of a search when the provider stopped at the token limit.
const UNFINISHED = { index: 0, id: 'call_1', function: { name: 'search', arguments: '{"que' } };
const CUT_CALL = events([
  LOOK,
  { choices: [{ delta: { tool_calls: [UNFINISHED] } }] },
  { choices: [{ delta: {}, finish_reason: 'length' }] },
]);

// A web account on OpenRouter that answers the n-th request with the n-th stream, the last one again after them, and
// counts the answers its provider generated.
function account(...streams: string[]) {
  const generated = { count: 0 };
  const session = webSession({
    providerId: 'openrouter',
    providerName: 'OpenRouter',
    model: 'openrouter/auto',
    endpoint: 'https://openrouter.test/v1/chat/completions',
    credential: async () => ({ account: 'openrouter', key: 'key-1' }),
    renew: async () => null,
    onRefused: () => undefined,
    fetch: async () => {
      const body = streams[Math.min(generated.count, streams.length - 1)];
      generated.count += 1;
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
    },
  });
  const fetch = createWalletFetch(async () => ({ status: 'connected', providerName: 'OpenRouter', session }));
  return { generated, fetch };
}

test('the OpenAI SDK reads a cut tool call as finish_reason length after one answer, on chat and Responses',
  async () => {
    const chat = account(CUT_CALL);
    const client = new OpenAI({ apiKey: 'aiwallet', fetch: chat.fetch });
    const completion = await client.chat.completions.create({
      model: 'x', messages: [{ role: 'user', content: 'Find Dune' }], max_tokens: 64,
      tools: [{ type: 'function', function: { name: 'search', parameters: SEARCH_SCHEMA } }],
    });
    assert.equal(completion.choices[0].finish_reason, 'length');
    assert.equal(completion.choices[0].message.content, 'Let me look.');
    assert.equal(completion.choices[0].message.tool_calls, undefined);
    assert.equal(chat.generated.count, 1);

    const responses = account(CUT_CALL);
    const response = await new OpenAI({ apiKey: 'aiwallet', fetch: responses.fetch }).responses.create({
      model: 'x', input: 'Find Dune', max_output_tokens: 64,
      tools: [{ type: 'function', name: 'search', parameters: SEARCH_SCHEMA, strict: false }],
    });
    assert.equal(response.status, 'incomplete');
    assert.equal(response.incomplete_details?.reason, 'max_output_tokens');
    assert.equal(response.output_text, 'Let me look.');
    assert.equal(responses.generated.count, 1);
  });

test('the Anthropic SDK reads a cut tool call as stop_reason max_tokens after one answer', async () => {
  const { generated, fetch } = account(CUT_CALL);
  const message = await new Anthropic({ apiKey: 'aiwallet', fetch }).messages.create({
    model: 'x', max_tokens: 64, messages: [{ role: 'user', content: 'Find Dune' }],
    tools: [{ name: 'search', input_schema: SEARCH_SCHEMA }],
  });
  assert.equal(message.stop_reason, 'max_tokens');
  assert.deepEqual(message.content.map((block) => block.type), ['text']);
  assert.equal(generated.count, 1);
});

test('Google Gen AI reads a cut tool call as MAX_TOKENS after one answer', async () => {
  const { generated, fetch } = account(CUT_CALL);
  const client = new GoogleGenAI({ apiKey: 'aiwallet', httpOptions: { fetch } });
  const result = await client.models.generateContent({
    model: 'x', contents: 'Find Dune',
    config: { tools: [{ functionDeclarations: [{ name: 'search', parametersJsonSchema: SEARCH_SCHEMA }] }] },
  });
  assert.equal(result.candidates?.[0].finishReason, 'MAX_TOKENS');
  assert.equal(result.functionCalls, undefined);
  assert.equal(generated.count, 1);
});

test('the Vercel AI SDK reads a cut tool call as finishReason length with no call after one answer', async () => {
  const { generated, fetch } = account(CUT_CALL);
  const result = await generateText({
    model: createOpenAI({ apiKey: 'aiwallet', fetch }).chat('x'),
    prompt: 'Find Dune',
    tools: { search: tool({ inputSchema: jsonSchema(SEARCH_SCHEMA) }) },
  });
  assert.equal(result.finishReason, 'length');
  assert.equal(result.text, 'Let me look.');
  assert.deepEqual(result.toolCalls, []);
  assert.equal(generated.count, 1);
});

// A stream that closes after its first text with no finish reason and no [DONE] stays a 502 the SDK asks again.
test('the OpenAI SDK still asks again for an answer the network cut after its first text', async () => {
  const done = events([{ choices: [{ delta: { content: 'Dune costs 12 EUR.' }, finish_reason: 'stop' }] }]);
  const { generated, fetch } = account(events([LOOK], ''), done);
  const completion = await new OpenAI({ apiKey: 'aiwallet', fetch }).chat.completions.create({
    model: 'x', messages: [{ role: 'user', content: 'Price of Dune?' }],
  });
  assert.equal(completion.choices[0].message.content, 'Dune costs 12 EUR.');
  assert.equal(generated.count, 2);
});
