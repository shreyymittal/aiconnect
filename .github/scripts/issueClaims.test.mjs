// The claim of an issue and the rule against duplicate pull requests: who gets an issue, when a claim ends, and which
// pull request is marked as a duplicate.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLAIM_MS, claimDecision, claimExpired, claimReply, commandOf, duplicateOf, MAX_CLAIMS, RULE_SINCE,
} from './issueClaims.mjs';

const OPEN = { state: 'open', labels: ['help wanted'], assignees: [] };
const AFTER = (hours) => new Date(Date.parse(RULE_SINCE) + hours * 3600 * 1000).toISOString();

function decide(overrides) {
  return claimDecision({ login: 'ada', issue: OPEN, pulls: [], held: 0, ...overrides }).kind;
}

test('only a first line of /claim or /unclaim is a command', () => {
  assert.equal(commandOf(' /claim \nI would like this one'), 'claim');
  assert.equal(commandOf('/Unclaim'), 'unclaim');
  assert.equal(commandOf('Can I /claim this?'), null);
  assert.equal(commandOf(null), null);
});

test('a free open issue is assigned, up to two issues per person', () => {
  assert.equal(decide({}), 'assign');
  assert.equal(decide({ held: MAX_CLAIMS - 1 }), 'assign');
  assert.equal(decide({ held: MAX_CLAIMS }), 'too_many');
});

test('an issue with an open pull request of someone else sends the claimant to build on it', () => {
  const decision = claimDecision({ login: 'ada', issue: OPEN, pulls: [{ number: 9, author: 'bob' }], held: 0 });
  assert.deepEqual(decision, { kind: 'has_pull', pull: 9, author: 'bob' });
  assert.equal(decide({ pulls: [{ number: 9, author: 'ada' }] }), 'assign');
});

test('a held, closed, unaccepted or wallet issue cannot be claimed', () => {
  assert.equal(decide({ issue: { ...OPEN, assignees: ['bob'] } }), 'held');
  assert.equal(decide({ issue: { ...OPEN, assignees: ['ada'] } }), 'yours');
  assert.equal(decide({ issue: { ...OPEN, state: 'closed' } }), 'closed');
  assert.equal(decide({ issue: { ...OPEN, labels: ['enhancement'] } }), 'not_accepted');
  assert.equal(decide({ issue: { ...OPEN, labels: ['enhancement', 'accepted'] } }), 'assign');
  assert.equal(decide({ issue: { ...OPEN, labels: ['wallet'] } }), 'wallet');
});

test('a claim ends after 7 days unless its holder opened a pull request', () => {
  const claimedAt = '2026-12-22T10:00:00Z';
  const end = Date.parse(claimedAt) + CLAIM_MS;
  assert.equal(claimExpired({ claimedAt, now: end - 1, holderHasPull: false }), false);
  assert.equal(claimExpired({ claimedAt, now: end, holderHasPull: false }), true);
  assert.equal(claimExpired({ claimedAt, now: end, holderHasPull: true }), false);
});

test('a later pull request of someone else for the same issue is a duplicate unless it links the earlier one', () => {
  const first = { number: 10, author: 'bob', createdAt: AFTER(1), body: 'Fixes #5' };
  const second = { number: 11, author: 'ada', createdAt: AFTER(2), body: 'Fixes #5' };
  const issue = { assignees: [], pulls: [first, second] };
  assert.deepEqual(duplicateOf({ pull: second, issue }), { kind: 'pull', number: 10 });
  assert.equal(duplicateOf({ pull: first, issue }), null);
  assert.equal(duplicateOf({ pull: { ...second, body: 'Fixes #5. Builds on #10 with the tests it lacked.' }, issue }),
    null);
  assert.deepEqual(duplicateOf({ pull: { ...second, body: 'Fixes #5, unlike #100' }, issue }),
    { kind: 'pull', number: 10 });
  assert.equal(duplicateOf({ pull: { ...second, author: 'bob' }, issue }), null);
});

test('a pull request for an issue someone else holds is marked; its holder\'s is not', () => {
  const pull = { number: 12, author: 'ada', createdAt: AFTER(1), body: 'Fixes #5' };
  assert.deepEqual(duplicateOf({ pull, issue: { assignees: ['bob'], pulls: [pull] } }), { kind: 'held', holder: 'bob' });
  assert.equal(duplicateOf({ pull, issue: { assignees: ['ada'], pulls: [pull] } }), null);
});

test('pull requests opened before the rule are left alone', () => {
  const old = { number: 3, author: 'ada', createdAt: AFTER(-48), body: '' };
  const first = { number: 2, author: 'bob', createdAt: AFTER(-72), body: '' };
  assert.equal(duplicateOf({ pull: old, issue: { assignees: [], pulls: [first, old] } }), null);
});

test('every reply names the person and links the rule', () => {
  const reply = claimReply({ kind: 'has_pull', pull: 9, author: 'bob' },
    { login: 'ada', contributingUrl: 'https://x/CONTRIBUTING.md', until: '2026-12-29' });
  assert.match(reply, /@ada, pull request #9 by @bob/);
  assert.match(reply, /CONTRIBUTING\.md#pick-an-issue/);
});
