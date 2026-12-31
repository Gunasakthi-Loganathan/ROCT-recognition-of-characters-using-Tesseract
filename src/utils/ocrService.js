import { createWorker, PSM } from "tesseract.js";
import { extractImageLayoutViaBackend } from "../geminiCorrector.js";
import {
  blocksToAlignedText,
  mergeParagraphBlocks,
  tesseractResultToBlocks,
} from "./layoutExtractor.js";
import {
  detectShapesFromImageElement,
  formatShapesSummary,
  getShapeBounds,
  sanitizeDiagramShapes,
} from "./shapeDetector.js";

let workerPromise = null;
let activeProgressCallback = null;

async function getTesseractWorker() {
  if (!workerPromise) {
    workerPromise = createWorker("eng", 1, {
      logger: (message) => {
        if (
          message?.status === "recognizing text" &&
          typeof activeProgressCallback === "function"
        ) {
          activeProgressCallback(Math.round((message.progress || 0) * 100));
        }
      },
    }).catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read uploaded image."));
    };
    img.src = url;
  });
}

function encodeVisionImagePayload(image, maxDim = 1600) {
  const width = image.width || 1000;
  const height = image.height || 1000;
  const scale = Math.min(1, maxDim / Math.max(width, height));
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(image, 0, 0, targetW, targetH);

  return {
    dataUrl: canvas.toDataURL("image/jpeg", 0.9),
    mimeType: "image/jpeg",
  };
}

function computeOtsuThreshold(histogram, totalPixels) {
  let sumTotal = 0;
  for (let i = 0; i < 256; i++) sumTotal += i * histogram[i];

  let sumBg = 0;
  let weightBg = 0;
  let maxVar = -1;
  let threshold = 127;

  for (let t = 0; t < 256; t++) {
    weightBg += histogram[t];
    if (weightBg === 0) continue;
    const weightFg = totalPixels - weightBg;
    if (weightFg === 0) break;

    sumBg += t * histogram[t];
    const meanBg = sumBg / weightBg;
    const meanFg = (sumTotal - sumBg) / weightFg;
    const betweenVar = weightBg * weightFg * (meanBg - meanFg) ** 2;
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

export async function preprocessImageCanvas(file, profile = "crisp") {
  const image = await loadImageElement(file);
  const scale = Math.max(1, Math.min(2.4, 1900 / Math.max(1, image.width)));
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const histogram = new Array(256).fill(0);
  let minVal = 255;
  let maxVal = 0;
  let borderSum = 0;
  let borderCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const gray = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
      data[idx] = gray;
      data[idx + 1] = gray;
      data[idx + 2] = gray;
      histogram[gray]++;
      if (gray < minVal) minVal = gray;
      if (gray > maxVal) maxVal = gray;
      if (y === 0 || y === height - 1 || x === 0 || x === width - 1) {
        borderSum += gray;
        borderCount++;
      }
    }
  }

  const darkBackground = borderCount > 0 && borderSum / borderCount < 110;
  if (darkBackground) {
    histogram.fill(0);
    minVal = 255;
    maxVal = 0;
    for (let i = 0; i < data.length; i += 4) {
      const inv = 255 - data[i];
      data[i] = inv;
      data[i + 1] = inv;
      data[i + 2] = inv;
      histogram[inv]++;
      if (inv < minVal) minVal = inv;
      if (inv > maxVal) maxVal = inv;
    }
  }

  const range = Math.max(1, maxVal - minVal);
  if (profile === "soft") {
    const contrast = 1.28;
    for (let i = 0; i < data.length; i += 4) {
      let val = ((data[i] - minVal) / range) * 255;
      val = (val - 128) * contrast + 128;
      val = Math.max(0, Math.min(255, Math.round(val)));
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
      data[i + 3] = 255;
    }
  } else {
    const threshold = computeOtsuThreshold(histogram, width * height);
    for (let i = 0; i < data.length; i += 4) {
      const stretched = ((data[i] - minVal) / range) * 255;
      const val = stretched > threshold ? 255 : 0;
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed to encode image"))),
      "image/png",
      1
    );
  });

  return {
    blob,
    width,
    height,
    naturalWidth: image.width,
    naturalHeight: image.height,
  };
}

async function runBrowserOcrPass(processed, writingStyle, psm = PSM.AUTO) {
  const worker = await getTesseractWorker();
  await worker.setParameters({
    tessedit_pageseg_mode: psm,
    preserve_interword_spaces: "1",
  });
  const result = await worker.recognize(processed.blob);
  const data = result?.data || {};
  const words = (data.words || []).filter((w) => String(w?.text || "").trim());
  const avgConfidence = words.length
    ? Math.round(
        words.reduce((sum, w) => sum + Number(w.confidence || 0), 0) / words.length
      )
    : Math.round(Number(data.confidence || 0));

  const blocks = tesseractResultToBlocks(
    data,
    processed.width,
    processed.height,
    writingStyle
  );

  const lowConfidenceWords = words
    .filter((w) => Number(w.confidence || 0) < 72)
    .map((w) => ({
      text: String(w.text).trim(),
      confidence: Math.round(Number(w.confidence || 0)),
    }))
    .slice(0, 14);

  const wordBoxes = words
    .filter((w) => {
      const txt = String(w?.text || "").trim();
      return (
        w?.bbox &&
        /[a-zA-Z0-9]/.test(txt) &&
        (Number(w.confidence || 0) >= 45 || txt.length >= 2)
      );
    })
    .map((w) => ({
      x: Math.max(0, w.bbox.x0 / Math.max(1, processed.width)),
      y: Math.max(0, w.bbox.y0 / Math.max(1, processed.height)),
      w: Math.max(0.005, (w.bbox.x1 - w.bbox.x0) / Math.max(1, processed.width)),
      h: Math.max(0.005, (w.bbox.y1 - w.bbox.y0) / Math.max(1, processed.height)),
    }));

  return {
    blocks,
    wordBoxes,
    avgConfidence,
    lowConfidenceWords,
    rawText: String(data.text || "").trim(),
  };
}

export async function extractDocumentFromImage(
  file,
  { writingStyle = "auto", detectShapes = true, onProgress, onStatus } = {}
) {
  if (!file) throw new Error("Please select an image first.");

  onStatus?.("Analyzing document layout…");
  onProgress?.(10);

  const sourceImage = await loadImageElement(file);
  const imageWidth = sourceImage.width || 1000;
  const imageHeight = sourceImage.height || 1400;
  const pageAspect = imageWidth / Math.max(1, imageHeight);

  let visionNotice = "";

  // Call Vision backend directly (avoid 1.8s health-check gate that prematurely skipped sleeping Render hosts).
  try {
    onStatus?.(detectShapes ? "Recognizing text & diagram shapes…" : "Recognizing handwritten & printed text…");
    onProgress?.(25);
    const { dataUrl, mimeType } = encodeVisionImagePayload(sourceImage);
    const visionResult = await extractImageLayoutViaBackend(dataUrl, mimeType, {
      writingStyle,
      detectShapes,
    });
    const visionBlocks = Array.isArray(visionResult?.blocks) ? visionResult.blocks : [];
    const visionShapes = detectShapes
      ? sanitizeDiagramShapes(visionResult?.shapes, { pageAspect })
      : [];

    if (visionBlocks.length > 0 || visionShapes.length > 0) {
      onProgress?.(100);
      const blocks = mergeParagraphBlocks(visionBlocks);
      const alignedText = blocksToAlignedText(blocks);
      return {
        blocks,
        shapes: visionShapes,
        alignedText,
        plainText:
          blocks.map((b) => b.text).join("\n") || formatShapesSummary(visionShapes),
        averageConfidence: blocks.length ? 97 : 92,
        lowConfidenceWords: [],
        pageAspect,
        imageWidth,
        imageHeight,
        enhancedPreviewUrl: null,
        writingStyleDetected: visionResult.writingStyleDetected || writingStyle,
        sourceSummary: "Enhanced document vision",
        visionNotice: "",
      };
    }
  } catch (visionError) {
    const rawMsg = String(visionError?.message || "");
    if (visionError?.status === 503 || rawMsg.includes("GEMINI_API_KEY")) {
      visionNotice =
        "Cloud AI vision is not configured on backend (.env GEMINI_API_KEY) — using browser scan.";
    } else if (rawMsg === "Failed to fetch" || visionError?.status === 403) {
      visionNotice =
        "Could not reach cloud handwriting AI (check backend URL / CORS or retry once backend wakes up) — showing local browser scan.";
    } else if (rawMsg) {
      visionNotice = `Cloud handwriting AI skipped (${rawMsg}) — showing local browser scan.`;
    }
    console.warn("Falling back to local browser OCR:", rawMsg);
  }

  onStatus?.("Enhancing contrast and normalizing page…");
  onProgress?.(35);

  const initialProfile = writingStyle === "handwritten" ? "soft" : "crisp";
  const primaryProcessed = await preprocessImageCanvas(file, initialProfile);
  let enhancedPreviewUrl = URL.createObjectURL(primaryProcessed.blob);

  onStatus?.("Reading text positions and alignment…");
  activeProgressCallback = (pct) => {
    onProgress?.(40 + Math.round(pct * 0.5));
  };

  let bestPass;
  try {
    bestPass = await runBrowserOcrPass(primaryProcessed, writingStyle, PSM.AUTO);

    if (
      writingStyle === "auto" &&
      (bestPass.avgConfidence < 64 || bestPass.blocks.length === 0)
    ) {
      onStatus?.("Refining recognition for softer strokes…");
      const softProcessed = await preprocessImageCanvas(file, "soft");
      const softPass = await runBrowserOcrPass(softProcessed, "handwritten", PSM.AUTO);
      const softScore = softPass.avgConfidence + (softPass.blocks.length > 0 ? 5 : 0);
      const crispScore = bestPass.avgConfidence + (bestPass.blocks.length > 0 ? 5 : 0);

      if (softScore > crispScore || bestPass.blocks.length === 0) {
        URL.revokeObjectURL(enhancedPreviewUrl);
        enhancedPreviewUrl = URL.createObjectURL(softProcessed.blob);
        bestPass = softPass;
      }
    }

    if (bestPass.blocks.length === 0) {
      const sparsePass = await runBrowserOcrPass(
        primaryProcessed,
        writingStyle,
        PSM.SPARSE_TEXT
      );
      if (sparsePass.blocks.length > 0) {
        bestPass = sparsePass;
      }
    }
  } finally {
    activeProgressCallback = null;
  }

  const shapes = detectShapes
    ? detectShapesFromImageElement(sourceImage, {
        excludeBoxes:
          bestPass.wordBoxes && bestPass.wordBoxes.length
            ? bestPass.wordBoxes
            : bestPass.blocks.filter((b) => /[a-zA-Z0-9]/.test(String(b?.text || ""))),
      })
    : [];

  const cleanedRawBlocks = bestPass.blocks.filter((b) => {
    const txt = String(b?.text || "").trim();
    if (!txt) return false;
    if (/[a-zA-Z0-9]/.test(txt)) return true;
    // Drop non-alphanumeric OCR artifacts (like "—_—") sitting directly on detected shapes.
    return !shapes.some((shape) => {
      const sb = getShapeBounds(shape, pageAspect);
      const pad = 0.02;
      return (
        b.x < sb.x + sb.w + pad &&
        b.x + b.w > sb.x - pad &&
        b.y < sb.y + sb.h + pad &&
        b.y + b.h > sb.y - pad
      );
    });
  });

  onProgress?.(100);
  const blocks = mergeParagraphBlocks(cleanedRawBlocks);
  const alignedText = blocksToAlignedText(blocks);

  return {
    blocks,
    shapes,
    alignedText,
    plainText: bestPass.rawText || alignedText || formatShapesSummary(shapes),
    averageConfidence:
      blocks.length > 0 ? bestPass.avgConfidence : shapes.length > 0 ? 90 : bestPass.avgConfidence,
    lowConfidenceWords: bestPass.lowConfidenceWords,
    pageAspect,
    imageWidth,
    imageHeight,
    enhancedPreviewUrl,
    writingStyleDetected: writingStyle,
    sourceSummary: "Browser OCR engine",
    visionNotice,
  };
}
