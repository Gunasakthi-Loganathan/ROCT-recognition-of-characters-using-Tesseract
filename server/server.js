import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

function loadEnv() {
  dotenv.config({ quiet: true });
}

loadEnv();

export const PORT = process.env.PORT || 8000;
export const MAX_TEXT_LENGTH = Number(process.env.MAX_CORRECTION_TEXT_LENGTH || 12000);
export const MAX_IMAGE_BYTES = Number(process.env.MAX_IMAGE_BYTES || 10 * 1024 * 1024);
export const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS || 20000);

const extraOrigins = String(process.env.CLIENT_ORIGIN || "")
  .split(",")
  .map((item) => item.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const allowedOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  ...extraOrigins,
];

const PROJECT_VERCEL_ORIGIN_RE =
  /^https:\/\/roct-recognition-of-characters[a-z0-9-]*\.vercel\.app$/i;

export function isAllowedOrigin(origin) {
  if (!origin) return true;
  const normalized = String(origin).trim().replace(/\/+$/, "");
  return allowedOrigins.includes(normalized) || PROJECT_VERCEL_ORIGIN_RE.test(normalized);
}

export const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
];

export const VISION_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
];

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/bmp",
]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout(promise, ms) {
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error("Gemini request timed out")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutId));
}

function isRetryableGeminiError(error) {
  const message = String(error?.message || "").toLowerCase();
  const status = Number(error?.status || 0);
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    message.includes("unavailable") ||
    message.includes("high demand") ||
    message.includes("overloaded") ||
    message.includes("rate limit") ||
    message.includes("timed out")
  );
}

function isFatalAuthError(error) {
  const message = String(error?.message || "").toLowerCase();
  const status = Number(error?.status || 0);
  return (
    status === 401 ||
    message.includes("api key not valid") ||
    message.includes("api_key_invalid") ||
    message.includes("permission_denied") ||
    message.includes("api_key_http_referrer_blocked")
  );
}

function getGeminiClient() {
  if (!process.env.GEMINI_API_KEY) {
    return null;
  }
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
}

async function generateWithRetry(contents, ai = getGeminiClient(), options = {}) {
  if (!ai) {
    const error = new Error(
      "Gemini is not configured. Set GEMINI_API_KEY on the backend to enable AI assistance."
    );
    error.status = 503;
    throw error;
  }

  let lastError = null;
  const models = Array.isArray(options.models) && options.models.length ? options.models : GEMINI_MODELS;
  const config = options.responseMimeType
    ? { responseMimeType: options.responseMimeType }
    : undefined;

  for (const model of models) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({ model, contents, ...(config ? { config } : {}) }),
          GEMINI_TIMEOUT_MS
        );
        const text = response.text?.trim();
        if (text) {
          return { correctedText: text, text, model };
        }
        throw new Error("Gemini returned empty text");
      } catch (error) {
        lastError = error;
        console.error(
          `Gemini request failed for ${model} attempt ${attempt}: ${error?.message || "unknown error"}`
        );
        if (isFatalAuthError(error)) {
          throw error;
        }
        if (!isRetryableGeminiError(error)) {
          // Model-level 404/400/unsupported errors should advance to the next fallback model.
          break;
        }
        if (attempt < 2) {
          await sleep(750 * attempt);
        }
      }
    }
  }
  throw lastError || new Error("All Gemini models failed");
}

function buildCorrectionPrompt(text, { mode = "fix-ocr", sourceStyle = "auto" } = {}) {
  const styleHint =
    sourceStyle === "handwritten"
      ? "The text was transcribed from handwritten notes (watch for joined letters, dropped endings, and cursive ambiguity)."
      : sourceStyle === "digital"
      ? "The text was extracted from printed or digital fonts (watch for 0/O, 1/l/I, rn/m, and broken hyphenation)."
      : "The text may come from either handwritten notes or digital/printed fonts.";

  const modeRules = {
    "fix-ocr": [
      "- Fix spelling mistakes and OCR character confusions (such as 0/O, 1/l/I, rn/m) using surrounding context.",
      "- Fix broken spacing and punctuation while preserving existing line breaks and paragraph layout.",
      "- Never alter real numbers, codes, dates, or proper nouns unless unmistakably corrupted.",
    ],
    clean: [
      "- Clean OCR artifacts, fix spelling/grammar, and organize fragments into clear, readable paragraphs, headings, or bullet lists.",
      "- Keep all facts and original meaning intact without inventing information.",
    ],
    formal: [
      "- Rewrite the text into crisp, grammatically polished, professional document prose.",
      "- Fix spelling, punctuation, and incomplete phrasing while preserving every factual detail.",
    ],
    "preserve-layout": [
      "- Strictly preserve indentation, column alignment spacing, and line breaks.",
      "- Only fix misspelled words and obvious OCR character confusions in place without reflowing lines.",
    ],
  };

  const selectedRules = modeRules[mode] || modeRules["fix-ocr"];

  return `You are a precision document text editor.

Context:
${styleHint}

Rules:
${selectedRules.join("\n")}
- Preserve the original meaning and do not add commentary.
- Return ONLY the resulting text with no markdown fences or explanations.

Input text:
${text}`;
}

function buildVisionLayoutPrompt(writingStyle = "auto") {
  const hint =
    writingStyle === "handwritten"
      ? "This image contains handwritten text (including possibly slanted, tilted, or cursive writing on lined/ruled paper). Carefully trace every handwritten word and letter, ignore background ruled lines, and transcribe every word accurately."
      : writingStyle === "digital"
      ? "Focus on exact printed/digital text, columns, and table cell alignment."
      : "Accurately read both cursive/handwritten notes and digital/printed text across the full document, ignoring notebook grid or ruled lines.";

  return `Extract all visible text from this document image into clean, editable layout blocks preserving visual alignment and reading order.
${hint}

Return strict JSON matching this schema:
{
  "writingStyleDetected": "handwritten" | "digital" | "mixed",
  "blocks": [
    {
      "text": "text content with newlines (\\n) for wrapped lines in a paragraph and leading spaces for indented lines",
      "x": 0.0,
      "y": 0.0,
      "w": 0.4,
      "h": 0.04,
      "align": "left" | "center" | "right",
      "fontStyle": "handwritten" | "sans" | "serif" | "mono"
    }
  ]
}

Rules:
- Coordinates x, y, w, h MUST be normalized decimals between 0.0 and 1.0 relative to total image width and height.
- Group lines belonging to the SAME paragraph, letter body, or list into a SINGLE block using '\\n' between lines (preserve paragraph line breaks and preserve genuine first-line or nested-bullet indentation using leading spaces like "    First line...").
- ONLY emit separate blocks for distinct headings, right-aligned dates/signatures, separate paragraphs separated by large whitespace, or side-by-side columns/table cells.
- If the paper is photographed at a tilt/angle, compensate for the camera skew so lines inside the same paragraph share a clean uniform left x margin rather than staggered x offsets.
- Return ONLY valid JSON.`;
}

function clamp01(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const scaled = num > 1 && num <= 1000 ? num / 1000 : num;
  return Math.max(0, Math.min(1, scaled));
}

export function sanitizeLayoutBlocks(rawBlocks) {
  if (!Array.isArray(rawBlocks)) return [];
  return rawBlocks
    .map((item, idx) => {
      const text = String(item?.text || "").trim();
      if (!text) return null;
      const x = clamp01(item?.x, 0.05);
      const y = clamp01(item?.y, Math.min(0.95, idx * 0.05));
      const w = Math.max(0.06, Math.min(1 - x, clamp01(item?.w, 0.4)));
      const h = Math.max(0.025, Math.min(1 - y, clamp01(item?.h, 0.04)));
      const align = ["left", "center", "right"].includes(item?.align) ? item.align : "left";
      const fontStyle = ["handwritten", "sans", "serif", "mono"].includes(item?.fontStyle)
        ? item.fontStyle
        : "sans";
      const fontSizePt = Math.max(9, Math.min(34, Math.round(h * 792 * 0.65)));
      return {
        id: `block-${idx + 1}`,
        text,
        x,
        y,
        w,
        h,
        align,
        fontStyle,
        fontSizePt,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (Math.abs(a.y - b.y) > 0.015 ? a.y - b.y : a.x - b.x));
}

export function parseVisionJsonResponse(rawText) {
  const cleaned = String(rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  const parsed = JSON.parse(cleaned);
  const blocks = sanitizeLayoutBlocks(parsed?.blocks);
  const writingStyleDetected = ["handwritten", "digital", "mixed"].includes(
    parsed?.writingStyleDetected
  )
    ? parsed.writingStyleDetected
    : "mixed";
  return { blocks, writingStyleDetected };
}

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin(origin, callback) {
        if (isAllowedOrigin(origin)) {
          return callback(null, true);
        }
        return callback(new Error("Not allowed by CORS"));
      },
    })
  );

  app.use(express.json({ limit: "15mb" }));

  const sendHealth = (req, res) => {
    res.json({
      status: "ok",
      message: "ROCT document & text backend is running",
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      capabilities: ["image-to-text", "text-to-text"],
    });
  };

  app.get("/", sendHealth);
  app.get("/api/health", sendHealth);

  app.post("/api/correct", async (req, res) => {
    try {
      const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
      const mode = typeof req.body?.mode === "string" ? req.body.mode : "fix-ocr";
      const sourceStyle =
        typeof req.body?.sourceStyle === "string" ? req.body.sourceStyle : "auto";

      if (!text) {
        return res.status(400).json({ error: "No text provided" });
      }
      if (text.length > MAX_TEXT_LENGTH) {
        return res.status(413).json({
          error: `Text is too large. Maximum length is ${MAX_TEXT_LENGTH} characters.`,
        });
      }

      const result = await generateWithRetry(
        buildCorrectionPrompt(text, { mode, sourceStyle })
      );
      return res.json({
        correctedText: result.correctedText,
        model: result.model,
        engine: "gemini",
      });
    } catch (error) {
      const status = Number(error?.status || 500);
      const safeStatus = status >= 400 && status < 600 ? status : 500;
      console.error(`Text correction error: ${error?.message || "unknown error"}`);
      return res.status(safeStatus).json({
        error: "Gemini correction failed",
        message: error?.message || "AI service is unavailable. Please try again later.",
      });
    }
  });

  app.post("/api/image-to-text", async (req, res) => {
    try {
      const rawBase64 = typeof req.body?.imageBase64 === "string" ? req.body.imageBase64.trim() : "";
      const mimeType = typeof req.body?.mimeType === "string" ? req.body.mimeType.trim().toLowerCase() : "";
      const writingStyle =
        typeof req.body?.writingStyle === "string" ? req.body.writingStyle : "auto";

      if (!rawBase64) {
        return res.status(400).json({ error: "No image data provided" });
      }
      if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
        return res.status(415).json({ error: "Unsupported image MIME type" });
      }

      const base64Data = rawBase64.includes(",") ? rawBase64.split(",", 2)[1] : rawBase64;
      const approxBytes = Math.ceil((base64Data.length * 3) / 4);
      if (approxBytes > MAX_IMAGE_BYTES) {
        return res.status(413).json({ error: "Uploaded image exceeds size limit" });
      }

      const prompt = buildVisionLayoutPrompt(writingStyle);
      const result = await generateWithRetry(
        [
          { inlineData: { mimeType: mimeType === "image/jpg" ? "image/jpeg" : mimeType, data: base64Data } },
          { text: prompt },
        ],
        undefined,
        { responseMimeType: "application/json", models: VISION_MODELS }
      );

      const { blocks, writingStyleDetected } = parseVisionJsonResponse(result.text);
      if (!blocks.length) {
        return res.status(422).json({ error: "No readable text regions detected in image" });
      }

      return res.json({
        blocks,
        text: blocks.map((b) => b.text).join("\n"),
        writingStyleDetected,
        engine: "vision-ai",
        model: result.model,
      });
    } catch (error) {
      const status = Number(error?.status || 500);
      const safeStatus = status >= 400 && status < 600 ? status : 500;
      console.error(`Image-to-text error: ${error?.message || "unknown error"}`);
      return res.status(safeStatus).json({
        error: "Image recognition failed",
        message: error?.message || "Vision recognition is unavailable.",
      });
    }
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    console.error(`Request rejected: ${err?.message || "unknown error"}`);
    return res.status(403).json({ error: "Request is not allowed by server policy" });
  });

  return app;
}

export function startServer(port = PORT) {
  const app = createApp();
  return app.listen(port, () => {
    if (!process.env.GEMINI_API_KEY) {
      console.warn(
        "Warning: GEMINI_API_KEY is missing. Browser OCR and local cleanup still work, while AI Vision and AI polish are disabled."
      );
    }
    console.log(`ROCT backend running at http://localhost:${port}`);
  });
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], "file:").href) {
  startServer();
}

export {
  buildCorrectionPrompt,
  buildVisionLayoutPrompt,
  generateWithRetry,
  isFatalAuthError,
  isRetryableGeminiError,
};
