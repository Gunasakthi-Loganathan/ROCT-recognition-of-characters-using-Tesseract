import test from "node:test";
import assert from "node:assert/strict";
import {
  createApp,
  generateWithRetry,
  isAllowedOrigin,
  parseVisionJsonResponse,
  sanitizeLayoutBlocks,
} from "./server.js";

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve(server));
  });
}

async function request(server, path, options = {}) {
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}${path}`, options);
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

test("health endpoint reports missing Gemini configuration without crashing", async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  const server = await listen(createApp());
  try {
    for (const endpoint of ["/", "/api/health"]) {
      const response = await request(server, endpoint);
      assert.equal(response.status, 200);
      assert.equal(response.body.geminiConfigured, false);
      assert.deepEqual(response.body.capabilities, ["image-to-text", "text-to-text"]);
    }
  } finally {
    server.close();
    if (originalKey) process.env.GEMINI_API_KEY = originalKey;
  }
});

test("correction endpoint validates empty text", async () => {
  const server = await listen(createApp());
  try {
    const response = await request(server, "/api/correct", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "   " }),
    });
    assert.equal(response.status, 400);
  } finally {
    server.close();
  }
});

test("correction endpoint returns explicit 503 when Gemini key is missing", async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  const server = await listen(createApp());
  try {
    const response = await request(server, "/api/correct", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "hello", mode: "clean", sourceStyle: "handwritten" }),
    });
    assert.equal(response.status, 503);
    assert.match(response.body.message, /GEMINI_API_KEY/);
  } finally {
    server.close();
    if (originalKey) process.env.GEMINI_API_KEY = originalKey;
  }
});

test("image-to-text endpoint rejects missing image or missing API key cleanly", async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  const server = await listen(createApp());
  try {
    const missing = await request(server, "/api/image-to-text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(missing.status, 400);

    const unsupported = await request(server, "/api/image-to-text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64: "AAAA", mimeType: "application/pdf" }),
    });
    assert.equal(unsupported.status, 415);

    const noKey = await request(server, "/api/image-to-text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64: "AAAA", mimeType: "image/png" }),
    });
    assert.equal(noKey.status, 503);
  } finally {
    server.close();
    if (originalKey) process.env.GEMINI_API_KEY = originalKey;
  }
});

test("generateWithRetry falls back to next model when previous model returns 404", async () => {
  const tried = [];
  const fakeClient = {
    models: {
      async generateContent({ model }) {
        tried.push(model);
        if (tried.length === 1) {
          const err = new Error("Model not found");
          err.status = 404;
          throw err;
        }
        return { text: "Corrected text" };
      },
    },
  };

  const result = await generateWithRetry("test prompt", fakeClient);
  assert.equal(tried.length, 2);
  assert.equal(result.correctedText, "Corrected text");
});

test("sanitizeLayoutBlocks clamps coordinates and sorts reading order", () => {
  const blocks = sanitizeLayoutBlocks([
    { text: "Footer note", x: 0.2, y: 0.9, w: 0.6, h: 0.04, align: "center", fontStyle: "serif" },
    { text: "   " },
    { text: "Header Right", x: 0.65, y: 0.05, w: 0.5, h: 0.05, align: "right", fontStyle: "handwritten" },
    { text: "Header Left", x: -0.1, y: 0.052, w: 0.3, h: 0.05, align: "left", fontStyle: "sans" },
  ]);

  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].text, "Header Left");
  assert.equal(blocks[0].x, 0);
  assert.equal(blocks[1].text, "Header Right");
  assert.ok(blocks[1].w <= 0.35);
  assert.equal(blocks[2].align, "center");
});

test("parseVisionJsonResponse parses markdown-fenced JSON cleanly", () => {
  const parsed = parseVisionJsonResponse(
    '```json\n{"writingStyleDetected":"handwritten","blocks":[{"text":"Meeting notes","x":0.1,"y":0.1,"w":0.5,"h":0.05,"align":"left","fontStyle":"handwritten"}]}\n```'
  );
  assert.equal(parsed.writingStyleDetected, "handwritten");
  assert.equal(parsed.blocks.length, 1);
  assert.equal(parsed.blocks[0].text, "Meeting notes");
});

test("sanitizeLayoutBlocks normalizes 0..1000 box coordinates cleanly", () => {
  const [block] = sanitizeLayoutBlocks([
    { text: "Believe in yourself", x: 150, y: 220, w: 600, h: 45 },
  ]);
  assert.equal(block.x, 0.15);
  assert.equal(block.y, 0.22);
  assert.equal(block.w, 0.6);
  assert.equal(block.h, 0.045);
});

test("isAllowedOrigin permits project vercel domains and blocks arbitrary external origins", () => {
  assert.equal(isAllowedOrigin("https://roct-recognition-of-characters-usin.vercel.app"), true);
  assert.equal(isAllowedOrigin("https://roct-recognition-of-characters-usin.vercel.app/"), true);
  assert.equal(isAllowedOrigin("http://localhost:5173"), true);
  assert.equal(isAllowedOrigin("https://unrelated-site.example.com"), false);
});

