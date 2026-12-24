// The plan offer's subscription reads: an active plan sends the question once whichever read reports it, a plan
// still inactive shows only from the newest read, and no answer counts once the offer left the page, so New chat
// after a focus check does not resend the cleared question.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import type { ConnectionState } from '@tensorpass/aiconnect';

registerHooks({
  load(url, context, nextLoad) {
    if (!url.endsWith('.tsx')) {
      return nextLoad(url, context);
    }
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { code } = transformSync(source, { loader: 'tsx', jsx: 'automatic', format: 'esm' });
    return { format: 'module', source: code, shortCircuit: true };
  },
});

const { offersPlan, takeSubscription } = await import('./PlanOffer.tsx');

const connected = {
  status: 'connected',
  account: 'tensorpass',
  providerName: 'TensorPass',
  model: 'quick',
  reads: { image: false, pdf: false },
} as ConnectionState;

const plans = [{ id: 'pro', name: 'Pro', levels: ['quick'], price: { amount: 2000, currency: 'usd' } }];
const active = { status: 'active', plan: 'pro', levels: ['quick'], plans };
const inactive = { status: 'none', plan: null, levels: [], plans };

test('the offer shows only for a TensorPass account whose plan is inactive', () => {
  assert.equal(offersPlan('plan_inactive', connected), true);
  assert.equal(offersPlan('plan_budget_spent', connected), false);
  assert.equal(offersPlan('plan_inactive', { ...connected, account: 'openrouter' }), false);
  assert.equal(offersPlan('plan_inactive', { ...connected, status: 'disconnected' } as ConnectionState), false);
});

const now = { generation: 2, mount: 0 };

test('a subscription answer of the newest read activates or shows the plans', () => {
  assert.deepEqual(takeSubscription(active, { generation: 2, mount: 0 }, now), { kind: 'active' });
  assert.deepEqual(takeSubscription(inactive, { generation: 2, mount: 0 }, now), { kind: 'ready', plans });
});

test('an active plan from an earlier read still activates, and a plan still inactive from it is dropped', () => {
  assert.deepEqual(takeSubscription(active, { generation: 1, mount: 0 }, now), { kind: 'active' });
  assert.equal(takeSubscription(inactive, { generation: 1, mount: 0 }, now), null);
});

test('no answer counts once the offer left the page', () => {
  assert.equal(takeSubscription(active, { generation: 2, mount: 0 }, { generation: 2, mount: 1 }), null);
  assert.equal(takeSubscription(inactive, { generation: 2, mount: 0 }, { generation: 2, mount: 1 }), null);
});
