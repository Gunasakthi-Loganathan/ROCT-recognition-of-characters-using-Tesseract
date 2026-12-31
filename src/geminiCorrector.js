const rawConfiguredBaseUrl = import.meta.env?.VITE_API_BASE_URL
  ? String(import.meta.env.VITE_API_BASE_URL).trim().replace(/\/+$/, "")
  : "";

const API_BASE_URL =
  rawConfiguredBaseUrl ||
  (typeof window !== "undefined" &&
  window.location?.origin &&
  (window.location.port === "5173" || window.location.port === "4173")
    ? ""
    : "http://localhost:8000");

const GEMINI_CORRECT_ENDPOINT = `${API_BASE_URL}/api/correct`;
const GEMINI_VISION_ENDPOINT = `${API_BASE_URL}/api/image-to-text`;
const HEALTH_ENDPOINT = `${API_BASE_URL}/api/health`;
const DEFAULT_TIMEOUT_MS = 55000;

export async function checkBackendHealth({ timeoutMs = 1800 } = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(HEALTH_ENDPOINT, { signal: controller.signal });
    if (!response.ok) return { reachable: false, geminiConfigured: false };
    const data = await response.json();
    return {
      reachable: true,
      geminiConfigured: Boolean(data?.geminiConfigured),
    };
  } catch {
    return { reachable: false, geminiConfigured: false };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function geminiAutoCorrectText(
  text,
  { mode = "fix-ocr", sourceStyle = "auto", timeoutMs = DEFAULT_TIMEOUT_MS } = {}
) {
  const cleanText = text.trim();

  if (!cleanText) {
    return {
      correctedText: "",
      model: "gemini-3.5-flash-lite",
      engine: "local-empty-input",
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(GEMINI_CORRECT_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text: cleanText,
        mode,
        sourceStyle,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      let message = `AI correction backend returned HTTP ${response.status}`;

      try {
        const data = await response.json();
        message = data.message || data.error || message;
      } catch {
        // ignore JSON parse error
      }

      throw new Error(message);
    }

    const data = await response.json();

    return {
      correctedText: data.correctedText || cleanText,
      model: data.model || "gemini-3.5-flash-lite",
      engine: data.engine || "gemini",
    };
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("AI correction timed out. Local text cleanup was kept.");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function extractImageLayoutViaBackend(
  imageBase64,
  mimeType,
  { writingStyle = "auto", detectShapes = true, timeoutMs = DEFAULT_TIMEOUT_MS } = {}
) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(GEMINI_VISION_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        imageBase64,
        mimeType,
        writingStyle,
        detectShapes,
      }),
      signal: controller.signal,
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const error = new Error(
        data?.message || data?.error || `Vision OCR backend returned HTTP ${response.status}`
      );
      error.status = response.status;
      throw error;
    }

    return data;
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("Vision OCR request timed out.");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
