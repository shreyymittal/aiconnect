// The step of issue-claims.yml. On a comment /claim or /unclaim on an issue, it assigns or releases the issue and
// answers with the rule of issueClaims.mjs. On the schedule it releases the claims whose 7 days ended without a pull
// request of their holder, and marks each new pull request that duplicates an earlier one or an issue someone else
// holds. It reads issues, pull requests, timelines and comments through the API and never checks out any code.
// Environment: GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SERVER_URL, DEFAULT_BRANCH, GITHUB_EVENT_NAME, GITHUB_EVENT_PATH.

import { readFileSync } from 'node:fs';
import { gitHubClient, hasCommentWith, isMaintainer } from './gitHub.mjs';
import { ensureLabel } from './peerReviewGitHub.mjs';
import {
  CLAIM_MS, claimDecision, claimExpired, claimReply, commandOf, DUPLICATE_LABEL, DUPLICATE_MARKER, duplicateOf,
  duplicateText, releaseText,
} from './issueClaims.mjs';

const BOT = 'github-actions[bot]';
const DUPLICATE = { name: DUPLICATE_LABEL, color: 'CFD3D7', description: 'This issue or pull request already exists' };

const PULLS_QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: 50, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number createdAt body authorAssociation
        author { login }
        labels(first: 20) { nodes { name } }
        closingIssuesReferences(first: 10) { nodes { number assignees(first: 10) { nodes { login } } } }
      }
    }
  }
}`;

function day(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function say(client, number, body) {
  return client.call('POST', `/issues/${number}/comments`, { body });
}

// The open pull requests, each with the issues it closes, and by issue the open pull requests that answer it.
async function openPulls(client, repository) {
  const [owner, name] = repository.split('/');
  const pulls = [];
  for (let after = null; ;) {
    const { repository: repo } = await client.graphql(PULLS_QUERY, { owner, name, after });
    for (const node of repo.pullRequests.nodes) {
      pulls.push({
        number: node.number,
        createdAt: node.createdAt,
        body: node.body,
        association: node.authorAssociation,
        author: node.author?.login ?? 'ghost',
        labels: node.labels.nodes.map((label) => label.name),
        issues: node.closingIssuesReferences.nodes.map((issue) => ({
          number: issue.number,
          assignees: issue.assignees.nodes.map((person) => person.login),
        })),
      });
    }
    if (!repo.pullRequests.pageInfo.hasNextPage) {
      break;
    }
    after = repo.pullRequests.pageInfo.endCursor;
  }
  const byIssue = new Map();
  for (const pull of pulls) {
    for (const issue of pull.issues) {
      byIssue.set(issue.number, [...(byIssue.get(issue.number) ?? []), pull]);
    }
  }
  return { pulls, byIssue };
}

async function claim(client, { issue, login, env, contributingUrl }) {
  const { byIssue } = await openPulls(client, env.GITHUB_REPOSITORY);
  const held = (await client.all(`/issues?state=open&assignee=${encodeURIComponent(login)}`))
    .filter((item) => !item.pull_request && item.number !== issue.number).length;
  const decision = claimDecision({
    login,
    issue: {
      state: issue.state,
      labels: issue.labels.map((label) => label.name),
      assignees: issue.assignees.map((person) => person.login),
    },
    pulls: byIssue.get(issue.number) ?? [],
    held,
  });
  const until = day(Date.now() + CLAIM_MS);
  if (decision.kind === 'assign') {
    const updated = await client.call('POST', `/issues/${issue.number}/assignees`, { assignees: [login] });
    if (!updated.assignees.some((person) => person.login === login)) {
      throw new Error(`GitHub did not assign #${issue.number} to ${login}`);
    }
  }
  await say(client, issue.number, claimReply(decision, { login, contributingUrl, until }));
  console.log(`#${issue.number}: ${decision.kind} for ${login}.`);
}

async function unclaim(client, { issue, login }) {
  if (!issue.assignees.some((person) => person.login === login)) {
    return;
  }
  await client.call('DELETE', `/issues/${issue.number}/assignees`, { assignees: [login] });
  await say(client, issue.number, `@${login} gave this issue back. Comment /claim to take it.`);
  console.log(`#${issue.number}: released by ${login}.`);
}

async function onComment(client, env, contributingUrl) {
  const { issue, comment } = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const command = commandOf(comment.body);
  if (!command || issue.pull_request || comment.user.type === 'Bot') {
    return;
  }
  const login = comment.user.login;
  if (command === 'claim') {
    await claim(client, { issue, login, env, contributingUrl });
  } else {
    await unclaim(client, { issue, login });
  }
}

// The time the workflow last assigned the issue to this person, or undefined when someone else assigned them.
async function claimedAt(client, number, login) {
  const events = await client.all(`/issues/${number}/timeline`);
  const claims = events.filter((event) => event.event === 'assigned' && event.assignee?.login === login);
  const last = claims.at(-1);
  return last?.actor?.login === BOT ? last.created_at : undefined;
}

async function releaseClaims(client, { byIssue, now, contributingUrl }) {
  const issues = (await client.all('/issues?state=open&assignee=*')).filter((item) => !item.pull_request);
  for (const issue of issues) {
    for (const { login } of issue.assignees) {
      const since = await claimedAt(client, issue.number, login);
      const holderHasPull = (byIssue.get(issue.number) ?? []).some((pull) => pull.author === login);
      if (since && claimExpired({ claimedAt: since, now, holderHasPull })) {
        await client.call('DELETE', `/issues/${issue.number}/assignees`, { assignees: [login] });
        await say(client, issue.number, releaseText({ holder: login, contributingUrl }));
        console.log(`#${issue.number}: claim of ${login} released.`);
      }
    }
  }
}

async function markDuplicates(client, { pulls, byIssue, contributingUrl }) {
  for (const pull of pulls) {
    if (pull.labels.includes(DUPLICATE_LABEL)) {
      continue;
    }
    const found = pull.issues
      .map((issue) => ({ issue: issue.number, duplicate: duplicateOf({
        pull,
        issue: { assignees: issue.assignees, pulls: byIssue.get(issue.number) ?? [] },
      }) }))
      .find((entry) => entry.duplicate);
    if (!found || await isMaintainer(client, { login: pull.author, association: pull.association })) {
      continue;
    }
    if (await hasCommentWith(client, pull.number, DUPLICATE_MARKER)) {
      continue;
    }
    await ensureLabel(client, DUPLICATE);
    await say(client, pull.number, duplicateText({ ...found, contributingUrl }));
    await client.call('POST', `/issues/${pull.number}/labels`, { labels: [DUPLICATE_LABEL] });
    console.log(`#${pull.number}: marked as a duplicate for #${found.issue}.`);
  }
}

const env = process.env;
const client = gitHubClient({ token: env.GITHUB_TOKEN, repository: env.GITHUB_REPOSITORY });
const contributingUrl = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/blob/${env.DEFAULT_BRANCH}/CONTRIBUTING.md`;
if (env.GITHUB_EVENT_NAME === 'issue_comment') {
  await onComment(client, env, contributingUrl);
} else {
  const { pulls, byIssue } = await openPulls(client, env.GITHUB_REPOSITORY);
  await releaseClaims(client, { byIssue, now: Date.now(), contributingUrl });
  await markDuplicates(client, { pulls, byIssue, contributingUrl });
}
