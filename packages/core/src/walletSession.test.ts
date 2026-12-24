// Tests of what the page asks of a connected wallet: a chat carries the site's devId only when the
// site has one, streamed events reach the request's hooks, and dictation is offered only when both
// the wallet and the answering account support it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatResponse, WalletLink } from './types.ts';
import type { ChatEvent, WalletProvider } from './walletProvider.ts';
import { walletDictation, walletSession } from './walletSession.ts';

type Connected = Extract<WalletLink, { connected: true }>;

const answer: ChatResponse = {
  message: { role: 'assistant', content: 'Hello' },
  finishReason: 'stop',
  model: 'test-model',
};

function fakeWallet(events: ChatEvent[] = []) {
  const calls: { method: string; params: unknown; signal?: AbortSignal }[] = [];
  const wallet: WalletProvider = {
    isAIWallet: true,
    request(method, params, onEvent, signal) {
      calls.push({ method, params, signal });
      for (const event of events) {
        onEvent?.(event);
      }
      return Promise.resolve(answer);
    },
    onLink: () => () => {},
  };
  return { wallet, calls };
}

test('a chat carries messages, tools, options, signal and the site devId to the wallet', async () => {
  const { wallet, calls } = fakeWallet([
    { kind: 'start', providerName: 'Test Provider', model: 'test-model' },
    { kind: 'text', delta: 'Hel' },
    { kind: 'text', delta: 'lo' },
  ]);
  const link: Connected = { connected: true, providerName: 'Test Provider', model: 'test-model' };
  const session = walletSession(wallet, link, 'dev-123');
  const controller = new AbortController();
  const starts: unknown[] = [];
  const texts: string[] = [];

  const result = await session.chat({
    messages: [{ role: 'user', content: 'Hi' }],
    signal: controller.signal,
    onStart: (start) => starts.push(start),
    onText: (delta) => texts.push(delta),
  });

  assert.equal(session.providerId, 'aiwallet');
  assert.equal(session.model, 'test-model');
  assert.equal(result, answer);
  assert.deepEqual(calls, [{
    method: 'chat',
    params: { messages: [{ role: 'user', content: 'Hi' }], tools: undefined, options: undefined, devId: 'dev-123' },
    signal: controller.signal,
  }]);
  assert.deepEqual(starts, [{ providerName: 'Test Provider', model: 'test-model' }]);
  assert.deepEqual(texts, ['Hel', 'lo']);
});

test('without a devId or model, neither is invented', async () => {
  const { wallet, calls } = fakeWallet();
  const session = walletSession(wallet, { connected: true, providerName: 'Test Provider' }, undefined);

  await session.chat({ messages: [] });

  assert.equal(session.model, '');
  assert.deepEqual(calls[0]?.params, { messages: [], tools: undefined, options: undefined });
  assert.equal('devId' in (calls[0]?.params as object), false);
});

test('dictation needs both a wallet that dictates and an account that transcribes', () => {
  const { wallet } = fakeWallet();
  const dictate = () => ({ sendFrame: () => {}, finish: () => Promise.resolve('') });
  const withDictation: WalletProvider = { ...wallet, dictate };

  assert.equal(walletDictation(wallet, { connected: true, providerName: 'P', dictation: 'live' }), null);
  assert.equal(walletDictation(withDictation, { connected: true, providerName: 'P' }), null);
  assert.equal(walletDictation(withDictation, { connected: true, providerName: 'P', dictation: 'none' }), null);

  const live = walletDictation(withDictation, { connected: true, providerName: 'P', dictation: 'live' });
  assert.equal(live?.mode, 'live');
  assert.equal(typeof live?.start, 'function');
});
