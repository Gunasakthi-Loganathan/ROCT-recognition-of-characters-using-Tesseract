import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  extractImageLayoutViaBackend,
  geminiAutoCorrectText,
} from "../geminiCorrector.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("geminiAutoCorrectText does not call backend for blank text", async () => {
  let called = false;
  globalThis.fetch = async () => {
    called = true;
  };
  assert.deepEqual(await geminiAutoCorrectText("   "), {
    correctedText: "",
    model: "gemini-3.5-flash-lite",
    engine: "local-empty-input",
  });
  assert.equal(called, false);
});

test("geminiAutoCorrectText returns backend result and forwards mode", async () => {
  let capturedBody = null;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return {
      ok: true,
      json: async () => ({ correctedText: "Hello world", model: "gemini-3.5-flash-lite" }),
    };
  };
  assert.deepEqual(
    await geminiAutoCorrectText(" hello ", { mode: "formal", sourceStyle: "handwritten" }),
    {
      correctedText: "Hello world",
      model: "gemini-3.5-flash-lite",
      engine: "gemini",
    }
  );
  assert.equal(capturedBody.mode, "formal");
  assert.equal(capturedBody.sourceStyle, "handwritten");
});

test("geminiAutoCorrectText throws backend error messages", async () => {
  globalThis.fetch = async () => ({
    ok: false,
    status: 500,
    json: async () => ({ message: "backend failed" }),
  });
  await assert.rejects(() => geminiAutoCorrectText("hello"), /backend failed/);
});

test("extractImageLayoutViaBackend forwards image payload and returns blocks", async () => {
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      blocks: [{ id: "block-1", text: "Invoice #42", x: 0.1, y: 0.1, w: 0.3, h: 0.04 }],
      writingStyleDetected: "digital",
    }),
  });
  const res = await extractImageLayoutViaBackend("data:image/png;base64,AAA", "image/png");
  assert.equal(res.blocks.length, 1);
  assert.equal(res.writingStyleDetected, "digital");
});
