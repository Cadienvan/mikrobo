import { test } from "node:test";
import assert from "node:assert/strict";
import { readLines, readSse } from "./stream.js";

// Delivers the text cut at the given sizes, to prove that a line or an event can be split anywhere.
const body = (text: string, size: number): ReadableStream<Uint8Array> => {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
};
const collect = async <T>(source: AsyncIterable<T>): Promise<T[]> => {
  const out: T[] = [];
  for await (const item of source) out.push(item);
  return out;
};

test("readLines joins lines split between chunks, skips blank ones and keeps a last line without newline", async () => {
  for (const size of [1, 3, 100]) {
    assert.deepEqual(await collect(readLines(body('{"a":1}\r\n\n{"b":"é"}\n{"c":3}', size))), ['{"a":1}', '{"b":"é"}', '{"c":3}']);
  }
});

test("readSse yields one event per blank line, with its name, joined data lines and no comments", async () => {
  const text = ": keep-alive\nevent: message_start\ndata: {\"x\":1}\n\ndata: first\ndata: second\n\ndata: [DONE]\n\n";
  for (const size of [1, 7, 1000]) {
    assert.deepEqual(await collect(readSse(body(text, size))), [
      { event: "message_start", data: '{"x":1}' },
      { event: undefined, data: "first\nsecond" },
      { event: undefined, data: "[DONE]" },
    ]);
  }
});

test("readSse delivers a final event that has no closing blank line", async () => {
  assert.deepEqual(await collect(readSse(body("data: last", 4))), [{ event: undefined, data: "last" }]);
});
