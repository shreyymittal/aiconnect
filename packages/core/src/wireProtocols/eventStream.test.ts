// The server sent events writer: string and JSON payloads, named events, completion, error propagation,
// cancellation, and dropping late writes after the stream has closed or been cancelled.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventStream } from './eventStream.ts';

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        return text + decoder.decode();
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

test('writes JSON objects, verbatim strings, named events and UTF-8 text in order', async () => {
  let cancelled = 0;
  const stream = eventStream(async (writer) => {
    writer.send({ delta: 'שלום 🌍' });
    writer.send({ type: 'message_stop' }, 'message_stop');
    writer.send('[DONE]');
  }, () => {
    cancelled += 1;
  });

  const output = await readAll(stream);
  assert.equal(
    output,
    'data: {"delta":"שלום 🌍"}\n\n'
      + 'event: message_stop\ndata: {"type":"message_stop"}\n\n'
      + 'data: [DONE]\n\n',
  );
  assert.equal(cancelled, 0);
});

test('closes cleanly when run resolves without sending any events', async () => {
  let cancelled = 0;
  const stream = eventStream(async () => undefined, () => {
    cancelled += 1;
  });

  assert.equal(await readAll(stream), '');
  assert.equal(cancelled, 0);
});

test('propagates errors from run after any earlier events and does not call onCancel', async () => {
  let cancelled = 0;
  const boom = new Error('wallet failed');
  const stream = eventStream(async (writer) => {
    writer.send({ text: 'partial' });
    throw boom;
  }, () => {
    cancelled += 1;
  });

  const reader = stream.getReader();
  const decoder = new TextDecoder();
  try {
    const first = await reader.read();
    assert.equal(first.done, false);
    assert.equal(decoder.decode(first.value), 'data: {"text":"partial"}\n\n');
    await assert.rejects(reader.read(), (error) => error === boom);
    assert.equal(cancelled, 0);
  } finally {
    reader.releaseLock();
  }
});

test('calls onCancel when the reader cancels and drops late sends and settlement', async () => {
  let cancelled = 0;
  let sendLate: ((data: unknown) => void) | undefined;
  let finishRun: (() => void) | undefined;
  const stream = eventStream((writer) => {
    sendLate = (data) => writer.send(data);
    writer.send({ step: 1 });
    return new Promise<void>((resolve) => {
      finishRun = resolve;
    });
  }, () => {
    cancelled += 1;
  });

  const reader = stream.getReader();
  try {
    const first = await reader.read();
    assert.equal(first.done, false);
    await reader.cancel();
    assert.equal(cancelled, 1);

    // Late sends and late completion after cancellation must not throw ERR_INVALID_STATE.
    assert.doesNotThrow(() => sendLate?.({ step: 2 }));
    finishRun?.();
    await new Promise<void>((resolve) => queueMicrotask(resolve));
  } finally {
    reader.releaseLock();
  }
});

test('ignores a failure of run that comes after cancellation', async () => {
  let cancelled = 0;
  let failRun: ((error: Error) => void) | undefined;
  const stream = eventStream(() => new Promise<void>((_resolve, reject) => {
    failRun = reject;
  }), () => {
    cancelled += 1;
  });

  const reader = stream.getReader();
  try {
    await reader.cancel();
    assert.equal(cancelled, 1);
    assert.doesNotThrow(() => failRun?.(new Error('late failure')));
    // Allow microtasks from the rejected run promise to settle without unhandled rejection.
    await new Promise<void>((resolve) => queueMicrotask(resolve));
  } finally {
    reader.releaseLock();
  }
});

test('drops sends made after run has already completed', async () => {
  let sendAfter: ((data: unknown) => void) | undefined;
  const stream = eventStream(async (writer) => {
    sendAfter = (data) => writer.send(data);
    writer.send({ ok: true });
  }, () => undefined);

  assert.equal(await readAll(stream), 'data: {"ok":true}\n\n');
  assert.doesNotThrow(() => sendAfter?.({ late: true }));
});
