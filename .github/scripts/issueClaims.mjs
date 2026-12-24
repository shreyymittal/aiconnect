// The claim of an issue and the rule against duplicate pull requests, as pure functions (CONTRIBUTING.md, section
// "Pick an issue"). A contributor comments /claim on an open issue: it is assigned to them for 7 days, two issues per
// person at most, unless an open pull request already answers it or someone else holds it. A claim with no pull
// request of its holder after 7 days is released. A pull request opened for an issue that an earlier open pull request
// of someone else answers, or that someone else holds, gets one comment that points to the earlier work and the label
// duplicate, unless its description links that earlier pull request, as the template asks to say what it does better.
// From 21 December 2026, when 13,000 applicants to TensorPass's roles were pointed to the roadmap board.

export const CLAIM_MARKER = '<!-- issue-claim -->';
export const DUPLICATE_MARKER = '<!-- duplicate-pull-request -->';
export const RELEASE_MARKER = '<!-- issue-claim-released -->';
export const CLAIM_DAYS = 7;
export const CLAIM_MS = CLAIM_DAYS * 24 * 60 * 60 * 1000;
export const MAX_CLAIMS = 2;
export const DUPLICATE_LABEL = 'duplicate';
// Pull requests opened before the rule are left as they are.
export const RULE_SINCE = '2026-12-22T00:00:00Z';

const PROPOSAL_LABEL = 'enhancement';
const ACCEPTED_LABEL = 'accepted';
const WALLET_LABEL = 'wallet';

// The command a comment gives, from its first line: 'claim', 'unclaim' or null.
export function commandOf(body) {
  const first = (body ?? '').trim().split(/\r?\n/)[0].trim().toLowerCase();
  if (first === '/claim') {
    return 'claim';
  }
  return first === '/unclaim' ? 'unclaim' : null;
}

// What a /claim gets. `pulls` are the open pull requests that answer the issue, `held` the number of open issues the
// commenter already holds.
export function claimDecision({ login, issue, pulls, held }) {
  const labels = new Set(issue.labels);
  if (issue.state !== 'open') {
    return { kind: 'closed' };
  }
  if (labels.has(WALLET_LABEL)) {
    return { kind: 'wallet' };
  }
  if (labels.has(PROPOSAL_LABEL) && !labels.has(ACCEPTED_LABEL)) {
    return { kind: 'not_accepted' };
  }
  const other = pulls.find((pull) => pull.author !== login);
  if (other) {
    return { kind: 'has_pull', pull: other.number, author: other.author };
  }
  if (issue.assignees.includes(login)) {
    return { kind: 'yours' };
  }
  if (issue.assignees.length) {
    return { kind: 'held', holder: issue.assignees[0] };
  }
  return held >= MAX_CLAIMS ? { kind: 'too_many' } : { kind: 'assign' };
}

// Whether a claim made at `claimedAt` is released now: its time is over and its holder has no open pull request for it.
export function claimExpired({ claimedAt, now, holderHasPull }) {
  return !holderHasPull && now - Date.parse(claimedAt) >= CLAIM_MS;
}

function references(body, number) {
  return new RegExp(`(^|[^\\w/])#${number}(?!\\d)|/pull/${number}(?!\\d)`).test(body ?? '');
}

// What a pull request duplicates, or null. `issue` holds the issue's holders and the open pull requests that answer it,
// each with its number, author, creation date and description.
export function duplicateOf({ pull, issue }) {
  if (Date.parse(pull.createdAt) < Date.parse(RULE_SINCE)) {
    return null;
  }
  const earlier = issue.pulls
    .filter((other) => other.number !== pull.number && other.author !== pull.author)
    .filter((other) => Date.parse(other.createdAt) < Date.parse(pull.createdAt))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0];
  if (earlier) {
    return references(pull.body, earlier.number) ? null : { kind: 'pull', number: earlier.number };
  }
  const holder = issue.assignees.find((login) => login !== pull.author);
  return holder && !issue.assignees.includes(pull.author) ? { kind: 'held', holder } : null;
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// The reply to a /claim, by decision.
export function claimReply(decision, { login, contributingUrl, until }) {
  const rule = `The rule is in CONTRIBUTING.md: ${contributingUrl}#pick-an-issue`;
  const texts = {
    assign: `@${login}, this issue is yours until ${until}. Open a pull request that links it with "Fixes #number"`
      + ' before then; a draft pull request counts. With no pull request by then, the claim is released for the'
      + ' next person. Comment /unclaim to give it back sooner.',
    yours: `@${login}, you already hold this issue, until ${until}.`,
    held: `@${login}, @${decision.holder} holds this issue. It is released after ${plural(CLAIM_DAYS, 'day')} without a`
      + ' pull request, and you can claim it then.',
    has_pull: `@${login}, pull request #${decision.pull} by @${decision.author} already answers this issue, so build on`
      + ` it rather than opening another one: review it, suggest changes in your review, or open a pull request to its`
      + ' branch. A second pull request for the same issue gets the label duplicate and is closed unless it says what it'
      + ' does better.',
    too_many: `@${login}, you already hold ${plural(MAX_CLAIMS, 'issue')}, the most one person can hold at once. Open`
      + ' a pull request for one of them or comment /unclaim on it, then claim this one.',
    not_accepted: `@${login}, this feature request waits for a maintainer's decision. It can be claimed once it carries`
      + ' the label accepted.',
    wallet: `@${login}, this issue is about AI Wallet, whose code is not public, so it cannot be claimed.`,
    closed: `@${login}, this issue is closed.`,
  };
  return [CLAIM_MARKER, texts[decision.kind], '', rule].join('\n');
}

export function releaseText({ holder, contributingUrl }) {
  return [
    RELEASE_MARKER,
    `The claim of @${holder} ended after ${plural(CLAIM_DAYS, 'day')} without a pull request, so this issue is free.`
      + ' Comment /claim to take it.',
    '',
    `The rule is in CONTRIBUTING.md: ${contributingUrl}#pick-an-issue`,
  ].join('\n');
}

export function duplicateText({ issue, duplicate, contributingUrl }) {
  const before = duplicate.kind === 'pull'
    ? `Pull request #${duplicate.number} already answers #${issue}. Build on it rather than opening another one: review`
      + ' it, suggest changes in your review, or open a pull request to its branch. If this pull request does something'
      + ` better, say what in its description and link #${duplicate.number}.`
    : `@${duplicate.holder} holds #${issue}. A claim lasts ${plural(CLAIM_DAYS, 'day')}; comment /claim on the issue`
      + ' once it is released.';
  return [
    DUPLICATE_MARKER,
    `${before} Until then this pull request carries the label duplicate and is closed unless it says what it does`
      + ' better.',
    '',
    `The rule is in CONTRIBUTING.md: ${contributingUrl}#pick-an-issue`,
  ].join('\n');
}
