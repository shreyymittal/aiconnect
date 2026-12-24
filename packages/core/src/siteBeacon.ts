// What a site with a site key tells TensorPass for Explore, the TensorPass app's suggestions of sites: `load`
// once the page built its client, and `connect` once a visitor connected an AI account, which ranks the site
// among the others. Each is sent once a page load at most, with `navigator.sendBeacon`, and carries the key and
// the event alone. A beacon the browser refuses to queue, as `sendBeacon` answering `false` says, was not sent:
// it goes again with the page's next event, and on a timer while the page stays (`RETRY_MS`), since a page
// builds one client and may announce nothing more. The page's origin is a header any client can write and the
// key is public, so `load` only asks TensorPass to look: TensorPass lists the site once its domain states the
// key, as the line `tensorpass-key=<key>` of the TXT record `_tensorpass.<domain>` or of
// `/.well-known/tensorpass-site.txt`, and counts visitors only then. It counts a visitor once a day through a hash
// of the key and the address under a salt of the day, which it deletes the next day. A site without a site key
// sends nothing.
//
// `mcp` tells TensorPass where the site's MCP server is, once a tool source of the page connected to it
// (mcpToolSource.ts, mcpAnnouncement.ts), so the TensorPass connector for Claude and ChatGPT reaches the site's
// tools at the address the site's own page uses. It carries the key and that address with no query and no
// fragment, and it is sent for a server on the page's own host alone. The site key is public, so anyone can send
// this message, and TensorPass keeps the address only when a script the site's home page loads holds it as a
// string and it answers an MCP `initialize` on the key's host. The account of a listed site may write another
// address, or none, at https://plan.tensorpass.app/sites.

import { connectedMcpServers, onMcpServerConnected } from './mcpAnnouncement.ts';
import { PLAN_GATEWAY } from './webAccounts/tensorPassAccount.ts';

export type SiteEvent = 'load' | 'connect';

export interface SiteBeaconOptions {
  siteKey?: string;
  planGateway?: string;
}

// The browser's way to send a small body that outlives the page, `navigator.sendBeacon` where it exists.
export type SendBeacon = (address: string, body: string) => boolean;

function browserBeacon(): SendBeacon | null {
  if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') {
    return null;
  }
  return (address, body) => navigator.sendBeacon(address, body);
}

// The events this page load announced, as `<key> <event>`. The module runs once a document, so every client
// the page builds, a client rebuilt when a component mounts again included, shares this record, and a page
// that carries two site keys announces each key once.
const announced = new Set<string>();

// `sendBeacon` answers `false` when the beacon would pass the 64 KiB the Fetch standard lets a page's queued
// beacons and keepalive requests hold together, so the page's analytics can fill it. The browser frees that room
// as it sends what it queued, so a refused event waits here and goes again with the page's next event, and after
// RETRY_MS, up to MAX_RETRIES times on the timer.
export const RETRY_MS = 5_000;
export const MAX_RETRIES = 3;

// The events the browser refused, by the same name as `announced`, each with what sends it and its timed retries.
const waiting = new Map<string, { beacon: () => boolean; retries: number }>();
let retryTimer: ReturnType<typeof setTimeout> | null = null;

// Records the event once the browser queued its beacon, and keeps it waiting otherwise: an event recorded when
// the browser refused it would never reach TensorPass in this page load.
function deliver(once: string, beacon: () => boolean, retries: number): void {
  if (beacon()) {
    announced.add(once);
    waiting.delete(once);
    return;
  }
  waiting.set(once, { beacon, retries });
  if (retryTimer === null && retries < MAX_RETRIES) {
    retryTimer = setTimeout(retryWaiting, RETRY_MS);
  }
}

// Sends each waiting event again, as a timed retry when `timed`, in the order the browser refused them.
function sendWaiting(timed = false): void {
  for (const [once, { beacon, retries }] of [...waiting]) {
    deliver(once, beacon, timed ? retries + 1 : retries);
  }
}

function retryWaiting(): void {
  retryTimer = null;
  sendWaiting(true);
}

// Sends one event unless the page load announced it or it already waits for its turn.
function announceOnce(once: string, send: SendBeacon, address: string, body: object): void {
  if (!announced.has(once) && !waiting.has(once)) {
    deliver(once, () => send(address, JSON.stringify(body)), 0);
  }
}

// The site keys of this page load, each with where and how it announces.
const announcers = new Map<string, { address: string; send: SendBeacon }>();

// Sends `mcp` for each server the page's tool sources connected to and each key that have not met yet: at once
// for a key a client already announced, and with a later key's first event otherwise.
function announceServers(): void {
  for (const [key, { address, send }] of announcers) {
    for (const mcp of connectedMcpServers()) {
      announceOnce(`${key} mcp ${mcp}`, send, address, { key, event: 'mcp', mcp });
    }
  }
}

onMcpServerConnected(() => {
  sendWaiting();
  announceServers();
});

// The function that announces an event of the site's page, once a page load for each key. It does nothing
// without a site key or where the browser cannot send a beacon.
export function siteBeacon(
  options: SiteBeaconOptions, send: SendBeacon | null = browserBeacon(),
): (event: SiteEvent) => void {
  const address = `${options.planGateway ?? PLAN_GATEWAY}/_plan/explore/seen`;
  const { siteKey } = options;
  if (siteKey && send && !announcers.has(siteKey)) {
    announcers.set(siteKey, { address, send });
  }
  return (event) => {
    if (!siteKey || !send) {
      return;
    }
    sendWaiting();
    announceOnce(`${siteKey} ${event}`, send, address, { key: siteKey, event });
    announceServers();
  };
}
