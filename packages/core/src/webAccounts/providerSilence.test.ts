// The silence limit of a web account's chat call on its own: when it starts, what restarts it, what it aborts and
// with which reason, how it fails a watched body, and that it leaves no timer behind once the call ended.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROVIDER_SILENCE_MS, ProviderSilence } from './providerSilence.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// A body the test writes to, which never ends and never follows a signal, as a provider that went quiet.
function quietBody() {
  let write: (text: string) => void = () => undefined;
  const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      write = (text) => controller.enqueue(encoder.encode(text));
    },
  });
  return { body, write: (text: string) => write(text) };
}

// Whether a read settled once the work queued so far ran.
async function settledYet(read: Promise<unknown>): Promise<boolean> {
  let settled = false;
  read.then(() => undefined, () => undefined).finally(() => {
    settled = true;
  });
  await new Promise(setImmediate);
  return settled;
}

test('the limit starts with the call, not with the silence, and ends 5 minutes after the last sign of life',
  (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const silence = new ProviderSilence();
    t.mock.timers.tick(PROVIDER_SILENCE_MS * 2);
    assert.equal(silence.expired, false);

    silence.heard();
    t.mock.timers.tick(PROVIDER_SILENCE_MS - 1);
    silence.heard();
    t.mock.timers.tick(PROVIDER_SILENCE_MS - 1);
    assert.equal(silence.expired, false);
    assert.equal(silence.signal.aborted, false);
    t.mock.timers.tick(1);
    assert.equal(silence.expired, true);
  });

test('an expired limit aborts its signal with a timeout that names the limit, and leaves the caller\'s signal alone',
  (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const visitor = new AbortController();
    const silence = new ProviderSilence(visitor.signal);
    silence.heard();
    t.mock.timers.tick(PROVIDER_SILENCE_MS);
    assert.equal(silence.signal.aborted, true);
    assert.ok(silence.signal.reason instanceof DOMException);
    assert.equal(silence.signal.reason.name, 'TimeoutError');
    assert.equal(silence.signal.reason.message, 'The provider sent no byte for 300 seconds');
    // The visitor's signal runs the whole conversation, so one silent call must not stop it.
    assert.equal(visitor.signal.aborted, false);
  });

test('the caller\'s abort reaches the signal with its own reason and does not count as silence', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const visitor = new AbortController();
  const silence = new ProviderSilence(visitor.signal);
  silence.heard();
  const stop = new DOMException('The visitor stopped the answer', 'AbortError');
  visitor.abort(stop);
  assert.equal(silence.signal.reason, stop);
  assert.equal(silence.expired, false);

  const before = new AbortController();
  before.abort(stop);
  const late = new ProviderSilence(before.signal);
  assert.equal(late.signal.aborted, true);
  assert.equal(late.signal.reason, stop);
  assert.equal(late.expired, false);
});

test('a watched body passes each chunk on unchanged, and each chunk restarts the limit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const silence = new ProviderSilence();
  const provider = quietBody();
  const reader = silence.watch(provider.body).getReader();
  silence.heard();
  const chunks: string[] = [];
  for (const text of ['data: {"a":1}\n\n', ': OPENROUTER PROCESSING\n\n', 'data: [DONE]\n\n']) {
    t.mock.timers.tick(PROVIDER_SILENCE_MS - 1);
    provider.write(text);
    const { value } = await reader.read();
    chunks.push(decoder.decode(value));
  }
  t.mock.timers.tick(PROVIDER_SILENCE_MS - 1);
  assert.equal(silence.expired, false);
  assert.deepEqual(chunks, ['data: {"a":1}\n\n', ': OPENROUTER PROCESSING\n\n', 'data: [DONE]\n\n']);
});

test('an expired limit fails every watched body with its timeout, though the provider\'s stream never ends',
  async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const silence = new ProviderSilence();
    const first = silence.watch(quietBody().body).getReader();
    const second = silence.watch(quietBody().body).getReader();
    const reads = [first.read(), second.read()];
    silence.heard();
    t.mock.timers.tick(PROVIDER_SILENCE_MS - 1);
    assert.equal(await settledYet(reads[0]), false);
    t.mock.timers.tick(1);
    for (const read of reads) {
      await assert.rejects(read, (failure) => failure === silence.signal.reason);
    }
  });

test('an ended call leaves no limit running: its signal and its body outlive the limit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const silence = new ProviderSilence();
  const provider = quietBody();
  const reader = silence.watch(provider.body).getReader();
  silence.heard();
  t.mock.timers.tick(PROVIDER_SILENCE_MS - 1);
  silence.end();
  t.mock.timers.tick(PROVIDER_SILENCE_MS * 2);
  assert.equal(silence.expired, false);
  assert.equal(silence.signal.aborted, false);
  provider.write('data: late\n\n');
  assert.equal(decoder.decode((await reader.read()).value), 'data: late\n\n');
});

test('a sign of life after the limit expired starts no new limit', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const silence = new ProviderSilence();
  silence.heard();
  t.mock.timers.tick(PROVIDER_SILENCE_MS);
  // A fetch that ignores its signal may still bring headers after the limit: no timer should start for them.
  const timers = t.mock.method(globalThis, 'setTimeout');
  silence.heard();
  assert.equal(timers.mock.callCount(), 0);
  assert.equal(silence.expired, true);
});
