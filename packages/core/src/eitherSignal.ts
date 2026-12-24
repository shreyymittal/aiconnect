// One signal for two reasons to stop: the caller's own, such as the visitor's Stop, and one the SDK sets, such as a
// provider that went silent. `AbortSignal.any` joins them, but Safari has it only since 17.4, and a visitor on an
// older browser still has to get an answer, so a controller that follows both takes its place there.

/** A signal that aborts with the first of the two, with its reason, or `own` itself when the caller gave none. */
export function eitherSignal(callers: AbortSignal | undefined, own: AbortSignal): AbortSignal {
  if (!callers) {
    return own;
  }
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([callers, own]);
  }
  const joined = new AbortController();
  for (const signal of [callers, own]) {
    // A signal aborted before this one fires no further `abort` event.
    if (signal.aborted) {
      joined.abort(signal.reason);
      break;
    }
    // The first abort takes both listeners away.
    signal.addEventListener('abort', () => joined.abort(signal.reason), { signal: joined.signal });
  }
  return joined.signal;
}
