// The end of a web account's chat. A stop from the visitor rejects with the visitor's own reason, before the
// provider's headers and while the answer streams. The provider's headers restart the limit of 5 minutes without a
// byte, and a call that ended leaves no limit running. The other tests of the session are in
// openAiCompatibleSession.test.ts, which these tests would take past 600 lines.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { webSession } from './openAiCompatibleSession.ts';
import type { HttpFetch, WebSessionConfig } from './openAiCompatibleSession.ts';
import { PROVIDER_SILENCE_MS } from './providerSilence.ts';

const TEXT_ANSWER = [
  { model: 'vendor/model-a', choices: [{ delta: { content: 'Read ' } }] },
  { choices: [{ delta: { content: 'Piranesi.' }, finish_reason: 'stop' }] },
  { choices: [], usage: { prompt_tokens: 12, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 2 } } },
];

function eventsOf(events: unknown[]): string {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
}

function stream(events: unknown[]): Response {
  return new Response(eventsOf(events) + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

function config(fetch: HttpFetch): WebSessionConfig {
  return {
    providerId: 'openrouter',
    providerName: 'OpenRouter',
    model: 'openrouter/auto',
    endpoint: 'https://openrouter.test/v1/chat/completions',
    credential: async () => ({ account: 'openrouter', key: 'key-1' }),
    renew: async () => null,
    onRefused: () => undefined,
    fetch,
  };
}

// Whether a promise settled once the work queued so far ran.
async function settledYet(answer: Promise<unknown>): Promise<boolean> {
  let settled = false;
  answer.then(() => undefined, () => undefined).finally(() => {
    settled = true;
  });
  await new Promise(setImmediate);
  return settled;
}

// A provider the test answers by hand that follows its signal as a browser's fetch does: aborted while the call
// waits for its headers, the fetch rejects with the signal's reason, and aborted after them, the body fails with it.
function stoppableProvider() {
  const encoder = new TextEncoder();
  let respond: () => void = () => undefined;
  let write: (text: string) => void = () => undefined;
  let called: () => void = () => undefined;
  let signal: AbortSignal | null | undefined;
  const reached = new Promise<void>((resolve) => {
    called = resolve;
  });
  const fetch: HttpFetch = (_, init) => new Promise((resolve, reject) => {
    signal = init.signal;
    called();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        write = (text) => controller.enqueue(encoder.encode(text));
        signal?.addEventListener('abort', () => controller.error(signal?.reason), { once: true });
      },
    });
    signal?.addEventListener('abort', () => reject(signal?.reason), { once: true });
    respond = () => resolve(new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
  });
  return {
    fetch, reached, respond: () => respond(), write: (text: string) => write(text), signal: () => signal,
  };
}

const STOP = new DOMException('The visitor stopped the answer', 'AbortError');

test('a stop while the call waits for its headers rejects with the stop itself, not as a silent provider',
  async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const provider = stoppableProvider();
    const visitor = new AbortController();
    const answer = webSession(config(provider.fetch)).chat({ messages: [], signal: visitor.signal });
    await provider.reached;
    t.mock.timers.tick(PROVIDER_SILENCE_MS - 1);
    visitor.abort(STOP);
    await assert.rejects(answer, (failure) => failure === STOP);
    assert.equal(provider.signal()?.reason, STOP);
  });

test('a stop while the answer streams rejects with the stop itself, and its text was streamed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const provider = stoppableProvider();
  const visitor = new AbortController();
  const streamed: string[] = [];
  let texted = () => undefined as void;
  const first = new Promise<void>((resolve) => {
    texted = resolve;
  });
  const answer = webSession(config(provider.fetch)).chat({
    messages: [], signal: visitor.signal, onText: (delta) => {
      streamed.push(delta);
      texted();
    },
  });
  await provider.reached;
  provider.respond();
  provider.write(eventsOf([TEXT_ANSWER[0]]));
  await first;
  visitor.abort(STOP);
  await assert.rejects(answer, (failure) => failure === STOP);
  assert.deepEqual(streamed, ['Read ']);
});

test('the provider\'s headers restart the limit, so a slow first byte and a slow first chunk keep the call',
  async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const provider = stoppableProvider();
    const answer = webSession(config(provider.fetch)).chat({ messages: [] });
    await provider.reached;
    t.mock.timers.tick(PROVIDER_SILENCE_MS - 1);
    provider.respond();
    await new Promise(setImmediate);
    t.mock.timers.tick(PROVIDER_SILENCE_MS - 1);
    assert.equal(await settledYet(answer), false);
    provider.write(eventsOf(TEXT_ANSWER) + 'data: [DONE]\n\n');
    assert.equal((await answer).message.content, 'Read Piranesi.');
  });

test('a call that ended, answered or refused, leaves no limit running after it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signals: (AbortSignal | null | undefined)[] = [];
  const replies = [stream(TEXT_ANSWER), new Response(JSON.stringify({ error: { message: 'Bad request' } }), {
    status: 400,
  })];
  const fetch: HttpFetch = async (_, init) => {
    signals.push(init.signal);
    return replies.shift()!;
  };
  const session = webSession(config(fetch));
  assert.equal((await session.chat({ messages: [] })).message.content, 'Read Piranesi.');
  await assert.rejects(session.chat({ messages: [] }), { status: 400 });
  t.mock.timers.tick(PROVIDER_SILENCE_MS * 2);
  assert.deepEqual(signals.map((signal) => signal?.aborted), [false, false]);
});
