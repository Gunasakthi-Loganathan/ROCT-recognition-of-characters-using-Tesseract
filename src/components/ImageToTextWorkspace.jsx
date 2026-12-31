import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowRight,
  Circle,
  Copy,
  Crop,
  Download,
  Eye,
  FileText,
  Grid,
  Loader2,
  Minus,
  Move,
  Plus,
  Shapes,
  Sparkles,
  Square,
  Trash2,
  Triangle,
} from "lucide-react";
import CropOverlay from "./CropOverlay.jsx";
import ScannerLogo from "./ScannerLogo.jsx";
import { geminiAutoCorrectText } from "../geminiCorrector.js";
import { autoCorrectText } from "../ocrTextUtils.js";
import {
  blocksFromPlainText,
  blocksToAlignedText,
  clamp01,
  combineBlocksIntoSingleBox,
} from "../utils/layoutExtractor.js";
import { extractDocumentFromImage } from "../utils/ocrService.js";
import { createSampleDocumentFile } from "../utils/sampleDocuments.js";
import {
  createDefaultShape,
  formatShapesSummary,
  getShapeBounds,
  scaleShape,
  translateShape,
} from "../utils/shapeDetector.js";

const WRITING_STYLES = [
  { id: "auto", label: "Auto" },
  { id: "handwritten", label: "Handwritten" },
  { id: "digital", label: "Digital Fonts" },
];

const FONT_STYLE_OPTIONS = [
  { id: "sans", label: "Sans" },
  { id: "serif", label: "Serif" },
  { id: "mono", label: "Mono" },
  { id: "handwritten", label: "Script" },
];

const ACCEPTED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/bmp",
]);

function cropImageFile(file, rectRatio) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      try {
        URL.revokeObjectURL(url);
        const sx = Math.max(0, Math.round(rectRatio.x * image.width));
        const sy = Math.max(0, Math.round(rectRatio.y * image.height));
        const sw = Math.max(1, Math.round(rectRatio.w * image.width));
        const sh = Math.max(1, Math.round(rectRatio.h * image.height));
        const canvas = document.createElement("canvas");
        canvas.width = sw;
        canvas.height = sh;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
        canvas.toBlob(
          (blob) => {
            if (!blob) return reject(new Error("Failed to crop image"));
            resolve(
              new File([blob], (file.name || "document") + "-cropped.png", {
                type: "image/png",
              })
            );
          },
          "image/png",
          1
        );
      } catch (err) {
        reject(err);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load image for cropping"));
    };
    image.src = url;
  });
}

export default function ImageToTextWorkspace({
  onDocumentChange,
  onExportTxt,
  onExportPdf,
  onNotify,
}) {
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [enhancedPreviewUrl, setEnhancedPreviewUrl] = useState(null);
  const [showEnhanced, setShowEnhanced] = useState(false);

  const [writingStyle, setWritingStyle] = useState("auto");
  const [detectShapes, setDetectShapes] = useState(true);
  const [viewMode, setViewMode] = useState("layout");
  const [showGuides, setShowGuides] = useState(false);

  const [blocks, setBlocks] = useState([]);
  const [shapes, setShapes] = useState([]);
  const [plainText, setPlainText] = useState("");
  const [pageAspect, setPageAspect] = useState(1000 / 1280);
  const [selectedBlockId, setSelectedBlockId] = useState(null);
  const [selectedShapeId, setSelectedShapeId] = useState(null);
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [averageConfidence, setAverageConfidence] = useState(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [error, setError] = useState("");
  const [cleanupNotice, setCleanupNotice] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [showCrop, setShowCrop] = useState(false);

  const fileInputRef = useRef(null);
  const paperRef = useRef(null);
  const dragStateRef = useRef(null);
  const shapeDragRef = useRef(null);
  const previewUrlRef = useRef(null);
  const enhancedUrlRef = useRef(null);

  const syncUrls = (nextPreview, nextEnhanced) => {
    if (previewUrlRef.current && previewUrlRef.current !== nextPreview) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    if (enhancedUrlRef.current && enhancedUrlRef.current !== nextEnhanced) {
      URL.revokeObjectURL(enhancedUrlRef.current);
    }
    previewUrlRef.current = nextPreview;
    enhancedUrlRef.current = nextEnhanced;
  };

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      if (enhancedUrlRef.current) URL.revokeObjectURL(enhancedUrlRef.current);
    };
  }, []);

  useEffect(() => {
    onDocumentChange?.({
      viewMode,
      blocks,
      shapes,
      plainText,
      pageAspect,
      fileName: file?.name || "roct-document",
    });
  }, [viewMode, blocks, shapes, plainText, pageAspect, file, onDocumentChange]);

  const loadSelectedFile = (selected) => {
    setError("");
    setCleanupNotice("");
    if (!selected) return;

    if (!ACCEPTED_MIME.has(selected.type)) {
      setError("Please upload a JPG, PNG, WEBP, or BMP image.");
      return;
    }
    if (selected.size > 10 * 1024 * 1024) {
      setError("Image size must be 10 MB or smaller.");
      return;
    }

    const url = URL.createObjectURL(selected);
    syncUrls(url, null);
    setFile(selected);
    setPreviewUrl(url);
    setEnhancedPreviewUrl(null);
    setShowEnhanced(false);
    setBlocks([]);
    setShapes([]);
    setPlainText("");
    setSelectedBlockId(null);
    setSelectedShapeId(null);
    setShapeMenuOpen(false);
    setAverageConfidence(null);
  };

  useEffect(() => {
    const onPaste = (event) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const pasted = item.getAsFile();
          if (pasted) {
            loadSelectedFile(pasted);
            onNotify?.("Image pasted from clipboard");
          }
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const handleLoadSample = async (kind) => {
    try {
      setError("");
      const sampleFile = await createSampleDocumentFile(kind);
      loadSelectedFile(sampleFile);
      onNotify?.(
        kind === "handwritten"
          ? "Loaded handwritten sample note"
          : kind === "diagram"
          ? "Loaded geometry & flow diagram sample"
          : "Loaded printed invoice sample"
      );
    } catch (err) {
      setError(err.message || "Could not generate sample document.");
    }
  };

  const handleExtract = async (targetFile = file) => {
    if (!targetFile) {
      setError("Upload an image or load a sample first.");
      return;
    }
    setError("");
    setCleanupNotice("");
    setIsProcessing(true);
    setProgress(5);
    setStatusMessage("Preparing document…");

    try {
      const result = await extractDocumentFromImage(targetFile, {
        writingStyle,
        detectShapes,
        onProgress: setProgress,
        onStatus: setStatusMessage,
      });

      syncUrls(previewUrlRef.current, result.enhancedPreviewUrl || null);
      setEnhancedPreviewUrl(result.enhancedPreviewUrl || null);
      setPageAspect(result.pageAspect || 0.78);
      setBlocks(result.blocks || []);
      setShapes(result.shapes || []);
      setPlainText(result.alignedText || result.plainText || "");
      setSelectedBlockId(result.blocks?.[0]?.id || null);
      setSelectedShapeId(
        !result.blocks?.length && result.shapes?.length ? result.shapes[0].id : null
      );
      setAverageConfidence(result.averageConfidence ?? null);
      if (result.visionNotice) {
        setCleanupNotice(result.visionNotice);
      }

      const blockCount = result.blocks?.length || 0;
      const shapeCount = result.shapes?.length || 0;
      if (!blockCount && !shapeCount) {
        setError(
          "No clear text or shapes detected. Try cropping closer or toggling Handwritten / Digital Fonts."
        );
      } else if (blockCount && shapeCount) {
        onNotify?.(
          `Extracted ${blockCount} text block${blockCount > 1 ? "s" : ""} and ${shapeCount} diagram shape${shapeCount > 1 ? "s" : ""}`
        );
      } else if (shapeCount) {
        onNotify?.(`Recreated ${shapeCount} diagram shape${shapeCount > 1 ? "s" : ""}`);
      } else {
        onNotify?.(`Extracted ${blockCount} aligned text block${blockCount > 1 ? "s" : ""}`);
      }
    } catch (err) {
      setError(err.message || "Failed to read text from image.");
    } finally {
      setIsProcessing(false);
      setProgress(0);
      setStatusMessage("");
    }
  };

  const handleSmartCleanup = async () => {
    if (!blocks.length && !plainText.trim()) return;
    setError("");
    setCleanupNotice("");
    setIsProcessing(true);
    setStatusMessage("Cleaning text while keeping layout…");
    setProgress(60);

    try {
      if (viewMode === "layout" && blocks.length) {
        // Keep exact block positions and order while sending block lines joined with a clear marker.
        const taggedLines = blocks.map((b) => b.text).join("\n<<<BLOCK_SPLIT>>>\n");
        let updatedTexts = null;
        try {
          const aiRes = await geminiAutoCorrectText(taggedLines, {
            mode: "preserve-layout",
            sourceStyle: writingStyle,
          });
          const parts = aiRes.correctedText.split(/\n?<<<BLOCK_SPLIT>>>\n?/);
          if (parts.length === blocks.length) {
            updatedTexts = parts.map((p) => p.replace(/^\n+|\s+$/g, ""));
            setCleanupNotice("Smart AI cleanup applied while preserving positions.");
          }
        } catch (aiErr) {
          const rawMsg = String(aiErr?.message || "");
          const friendly =
            rawMsg === "Failed to fetch"
              ? "Backend server is offline"
              : rawMsg.includes("GEMINI_API_KEY")
              ? "AI key is not configured (.env GEMINI_API_KEY)"
              : rawMsg || "AI cleanup unavailable";
          setCleanupNotice(`${friendly} — local context cleanup was applied instead.`);
        }

        const nextBlocks = blocks.map((block, index) => ({
          ...block,
          text: updatedTexts
            ? updatedTexts[index] || block.text
            : autoCorrectText(block.text, { preserveLayout: true }),
        }));
        setBlocks(nextBlocks);
        setPlainText(blocksToAlignedText(nextBlocks));
      } else {
        try {
          const aiRes = await geminiAutoCorrectText(plainText, {
            mode: "preserve-layout",
            sourceStyle: writingStyle,
          });
          setPlainText(aiRes.correctedText);
          setCleanupNotice("Smart AI cleanup applied to aligned text.");
        } catch (aiErr) {
          setPlainText(autoCorrectText(plainText, { preserveLayout: true }));
          const rawMsg = String(aiErr?.message || "");
          const friendly =
            rawMsg === "Failed to fetch"
              ? "Backend server is offline"
              : rawMsg.includes("GEMINI_API_KEY")
              ? "AI key is not configured (.env GEMINI_API_KEY)"
              : rawMsg || "AI cleanup unavailable";
          setCleanupNotice(`${friendly} — local context cleanup was applied instead.`);
        }
      }
      onNotify?.("Text cleanup complete");
    } finally {
      setIsProcessing(false);
      setProgress(0);
      setStatusMessage("");
    }
  };

  const updateBlock = (id, patch) => {
    setBlocks((prev) => {
      const next = prev.map((b) => (b.id === id ? { ...b, ...patch } : b));
      setPlainText(blocksToAlignedText(next));
      return next;
    });
  };

  const addBlock = () => {
    const newId = `block-${Date.now()}`;
    const newBlock = {
      id: newId,
      text: "New text block",
      x: 0.08,
      y: 0.12,
      w: 0.36,
      h: 0.045,
      align: "left",
      fontStyle: writingStyle === "handwritten" ? "handwritten" : "sans",
      fontSizePt: 13,
      confidence: 100,
    };
    setBlocks((prev) => {
      const next = [...prev, newBlock];
      setPlainText(blocksToAlignedText(next));
      return next;
    });
    setSelectedBlockId(newId);
    setSelectedShapeId(null);
    setShapeMenuOpen(false);
    setViewMode("layout");
  };

  const deleteSelectedBlock = () => {
    if (!selectedBlockId) return;
    setBlocks((prev) => {
      const next = prev.filter((b) => b.id !== selectedBlockId);
      setPlainText(blocksToAlignedText(next));
      return next;
    });
    setSelectedBlockId(null);
  };

  const addShape = (shapeType) => {
    const nextShape = createDefaultShape(shapeType, shapes.length + 1);
    setShapes((prev) => [...prev, nextShape]);
    setSelectedShapeId(nextShape.id);
    setSelectedBlockId(null);
    setShapeMenuOpen(false);
    setViewMode("layout");
  };

  const updateShape = (id, patchOrUpdater) => {
    setShapes((prev) =>
      prev.map((shape) => {
        if (shape.id !== id) return shape;
        return typeof patchOrUpdater === "function"
          ? patchOrUpdater(shape)
          : { ...shape, ...patchOrUpdater };
      })
    );
  };

  const deleteSelectedShape = () => {
    if (!selectedShapeId) return;
    setShapes((prev) => prev.filter((s) => s.id !== selectedShapeId));
    setSelectedShapeId(null);
  };

  const handleCombineIntoSingleBox = () => {
    if (blocks.length <= 1) return;
    const combined = combineBlocksIntoSingleBox(blocks);
    if (!combined.length) return;
    setBlocks(combined);
    setPlainText(blocksToAlignedText(combined));
    setSelectedBlockId(combined[0].id);
    setSelectedShapeId(null);
    onNotify?.("Combined all lines into a single aligned text box");
  };

  const handleStartDragBlock = (event, block) => {
    event.preventDefault();
    event.stopPropagation();
    if (!paperRef.current) return;
    const rect = paperRef.current.getBoundingClientRect();
    dragStateRef.current = {
      id: block.id,
      startX: event.clientX,
      startY: event.clientY,
      origX: block.x,
      origY: block.y,
      w: block.w,
      h: block.h,
      paperW: Math.max(1, rect.width),
      paperH: Math.max(1, rect.height),
    };
    setSelectedBlockId(block.id);
    setSelectedShapeId(null);
    setShapeMenuOpen(false);

    const onMove = (moveEvent) => {
      const d = dragStateRef.current;
      if (!d) return;
      const dx = (moveEvent.clientX - d.startX) / d.paperW;
      const dy = (moveEvent.clientY - d.startY) / d.paperH;
      const nextX = Math.max(0, Math.min(1 - d.w, d.origX + dx));
      const nextY = Math.max(0, Math.min(1 - d.h, d.origY + dy));
      setBlocks((prev) =>
        prev.map((item) => (item.id === d.id ? { ...item, x: nextX, y: nextY } : item))
      );
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      if (dragStateRef.current) {
        setBlocks((prev) => {
          setPlainText(blocksToAlignedText(prev));
          return prev;
        });
        dragStateRef.current = null;
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleStartDragShape = (event, shape) => {
    event.preventDefault();
    event.stopPropagation();
    if (!paperRef.current) return;
    const rect = paperRef.current.getBoundingClientRect();
    shapeDragRef.current = {
      id: shape.id,
      startX: event.clientX,
      startY: event.clientY,
      origShape: shape,
      paperW: Math.max(1, rect.width),
      paperH: Math.max(1, rect.height),
    };
    setSelectedShapeId(shape.id);
    setSelectedBlockId(null);
    setShapeMenuOpen(false);

    const onMove = (moveEvent) => {
      const d = shapeDragRef.current;
      if (!d) return;
      const dx = (moveEvent.clientX - d.startX) / d.paperW;
      const dy = (moveEvent.clientY - d.startY) / d.paperH;
      const moved = translateShape(d.origShape, dx, dy, pageAspect);
      setShapes((prev) => prev.map((item) => (item.id === d.id ? moved : item)));
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      shapeDragRef.current = null;
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleSwitchView = (nextView) => {
    if (nextView === viewMode) return;
    if (nextView === "plain") {
      if (blocks.length) {
        setPlainText(blocksToAlignedText(blocks));
      } else if (shapes.length) {
        setPlainText((prev) => prev || formatShapesSummary(shapes));
      }
    } else if (nextView === "layout" && plainText.trim() && !blocks.length && !shapes.length) {
      setBlocks(
        blocksFromPlainText(plainText, {
          fontStyle: writingStyle === "handwritten" ? "handwritten" : "sans",
        })
      );
    }
    setViewMode(nextView);
  };

  const handleApplyCrop = async (rectRatio) => {
    if (!file) {
      setShowCrop(false);
      return;
    }
    try {
      const cropped = await cropImageFile(file, rectRatio);
      loadSelectedFile(cropped);
      setShowCrop(false);
      onNotify?.("Region cropped — click Extract Text to scan");
    } catch {
      setError("Could not crop image.");
      setShowCrop(false);
    }
  };

  const handleCopy = async () => {
    const textToCopy =
      viewMode === "plain"
        ? plainText
        : blocksToAlignedText(blocks) || plainText || formatShapesSummary(shapes);
    if (!textToCopy.trim()) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      onNotify?.("Copied aligned text to clipboard");
    } catch {
      setError("Clipboard permission denied in this browser.");
    }
  };

  const handleClear = () => {
    syncUrls(null, null);
    setFile(null);
    setPreviewUrl(null);
    setEnhancedPreviewUrl(null);
    setBlocks([]);
    setShapes([]);
    setPlainText("");
    setSelectedBlockId(null);
    setSelectedShapeId(null);
    setShapeMenuOpen(false);
    setAverageConfidence(null);
    setError("");
    setCleanupNotice("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const selectedBlock = blocks.find((b) => b.id === selectedBlockId) || null;
  const selectedShape = shapes.find((s) => s.id === selectedShapeId) || null;
  const hasOutput = blocks.length > 0 || shapes.length > 0 || Boolean(plainText.trim());
  const activePreview =
    showEnhanced && enhancedPreviewUrl ? enhancedPreviewUrl : previewUrl;

  return (
    <section aria-label="Image to Text Studio" className="workspace-grid">
      {showCrop && previewUrl && (
        <CropOverlay
          imageUrl={previewUrl}
          onCancel={() => setShowCrop(false)}
          onApply={handleApplyCrop}
        />
      )}

      {/* ---------- LEFT: Source Document ---------- */}
      <div className="panel-card">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-step-badge" aria-hidden="true">01</span>
            <h2 className="panel-title">Source Document</h2>
          </div>
          {file && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleClear}
              disabled={isProcessing}
            >
              <Trash2 size={14} />
              Clear
            </button>
          )}
        </div>

        <div className="panel-body">
          {!previewUrl ? (
            <>
              <label
                htmlFor="image-upload-input"
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  loadSelectedFile(e.dataTransfer.files?.[0]);
                }}
                className={`dropzone ${isDragging ? "is-dragging" : ""}`}
              >
                <input
                  id="image-upload-input"
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/jpg,image/png,image/webp,image/bmp"
                  onChange={(e) => loadSelectedFile(e.target.files?.[0])}
                  style={{ display: "none" }}
                />
                <span className="dropzone-icon" aria-hidden="true">
                  <ScannerLogo size={26} bracketColor="#F3EEE5" beamColor="#FF6800" />
                </span>
                <span className="dropzone-title">
                  Drop document image, browse, or paste (Ctrl+V)
                </span>
                <span className="dropzone-hint">
                  Supports handwritten notes, printed docs &amp; diagrams (PNG, JPG, WEBP, BMP · max 10 MB)
                </span>
              </label>

              <div className="sample-bar">
                <span className="sample-label">Try with a built-in sample:</span>
                <div className="sample-buttons">
                  <button
                    id="sample-digital-btn"
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleLoadSample("digital")}
                  >
                    Printed Invoice
                  </button>
                  <button
                    id="sample-handwritten-btn"
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleLoadSample("handwritten")}
                  >
                    Handwritten Note
                  </button>
                  <button
                    id="sample-diagram-btn"
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleLoadSample("diagram")}
                  >
                    Diagram Sketch
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div>
              <div className="source-stage">
                <div className="source-overlay-boxes">
                  <img
                    src={activePreview}
                    alt="Uploaded document"
                    className="source-image"
                  />
                  {!showEnhanced &&
                    shapes.map((shape) => {
                      const sb = getShapeBounds(shape, pageAspect);
                      return (
                        <div
                          key={shape.id}
                          className={`shape-highlight ${
                            shape.id === selectedShapeId ? "is-selected" : ""
                          }`}
                          style={{
                            left: `${sb.x * 100}%`,
                            top: `${sb.y * 100}%`,
                            width: `${sb.w * 100}%`,
                            height: `${sb.h * 100}%`,
                          }}
                        />
                      );
                    })}
                  {!showEnhanced &&
                    blocks.map((block) => (
                      <div
                        key={block.id}
                        className={`bbox-highlight ${
                          block.id === selectedBlockId ? "is-selected" : ""
                        }`}
                        style={{
                          left: `${block.x * 100}%`,
                          top: `${block.y * 100}%`,
                          width: `${block.w * 100}%`,
                          height: `${block.h * 100}%`,
                        }}
                      />
                    ))}
                </div>

                {isProcessing && (
                  <div className="processing-veil">
                    <div className="scan-laser" aria-hidden="true" />
                    <Loader2 size={28} className="spin-icon" color="var(--accent-primary)" />
                    <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                      {statusMessage || "Extracting text…"} {progress > 0 ? `${progress}%` : ""}
                    </div>
                    {progress > 0 && (
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${progress}%` }} />
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="control-row">
                <div className="field-group">
                  <span className="field-label">Document Content</span>
                  <div className="segmented" role="group" aria-label="Document writing style">
                    {WRITING_STYLES.map((style) => (
                      <button
                        key={style.id}
                        type="button"
                        disabled={isProcessing}
                        onClick={() => setWritingStyle(style.id)}
                        className={`segmented-item ${
                          writingStyle === style.id ? "is-active" : ""
                        }`}
                      >
                        {style.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="toolbar-group">
                  <button
                    id="toggle-detect-shapes-btn"
                    type="button"
                    disabled={isProcessing}
                    className={`btn btn-sm ${detectShapes ? "is-selected" : ""}`}
                    onClick={() => setDetectShapes((prev) => !prev)}
                    title="Recognize simple geometric shapes and diagrams alongside text"
                  >
                    <Shapes size={14} />
                    {detectShapes ? "Shapes On" : "Shapes Off"}
                  </button>
                  {enhancedPreviewUrl && (
                    <button
                      type="button"
                      className={`btn btn-sm ${showEnhanced ? "is-selected" : ""}`}
                      onClick={() => setShowEnhanced((prev) => !prev)}
                    >
                      <Eye size={14} />
                      {showEnhanced ? "Original Image" : "Enhanced Contrast"}
                    </button>
                  )}
                </div>
              </div>

              <div className="action-row">
                <button
                  id="extract-text-btn"
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleExtract()}
                  disabled={isProcessing}
                >
                  <Sparkles size={16} />
                  {isProcessing ? "Reading Document…" : "Extract Aligned Text"}
                </button>
                <button
                  id="crop-image-btn"
                  type="button"
                  className="btn"
                  onClick={() => setShowCrop(true)}
                  disabled={isProcessing}
                >
                  <Crop size={15} />
                  Crop
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="alert-banner is-error" role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
              <span>{error}</span>
            </div>
          )}

          {cleanupNotice && (
            <div className="alert-banner is-info">
              <Sparkles size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
              <span>{cleanupNotice}</span>
            </div>
          )}
        </div>
      </div>

      {/* ---------- RIGHT: Editable Layout Output ---------- */}
      <div className="panel-card">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-step-badge" aria-hidden="true">02</span>
            <h2 className="panel-title">Editable Document Output</h2>
            {averageConfidence !== null && (
              <span
                className={`status-pill ${
                  averageConfidence >= 80
                    ? "is-success"
                    : averageConfidence >= 60
                    ? "is-warn"
                    : "is-info"
                }`}
              >
                {averageConfidence}% readability
              </span>
            )}
          </div>

          <div className="toolbar-group">
            <div className="segmented" role="group" aria-label="Output view mode">
              <button
                id="view-layout-btn"
                type="button"
                onClick={() => handleSwitchView("layout")}
                className={`segmented-item ${viewMode === "layout" ? "is-active" : ""}`}
              >
                Layout Canvas
              </button>
              <button
                id="view-plain-btn"
                type="button"
                onClick={() => handleSwitchView("plain")}
                className={`segmented-item ${viewMode === "plain" ? "is-active" : ""}`}
              >
                Aligned Text
              </button>
            </div>
          </div>
        </div>

        <div className="editor-toolbar">
          <div className="toolbar-group">
            {viewMode === "layout" && (
              <>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={addBlock}
                  title="Add editable text block"
                >
                  <Plus size={14} />
                  Add Block
                </button>
                <div className="shape-menu-anchor">
                  <button
                    id="add-shape-btn"
                    type="button"
                    className={`btn btn-sm ${shapeMenuOpen ? "is-selected" : ""}`}
                    onClick={() => setShapeMenuOpen((open) => !open)}
                    title="Add simple geometric shape to canvas"
                  >
                    <Shapes size={14} />
                    Add Shape
                  </button>
                  {shapeMenuOpen && (
                    <div className="shape-menu-popover" role="menu" aria-label="Choose shape to add">
                      {[
                        { id: "rect", label: "Rectangle", Icon: Square },
                        { id: "circle", label: "Circle", Icon: Circle },
                        { id: "triangle", label: "Triangle", Icon: Triangle },
                        { id: "line", label: "Line", Icon: Minus },
                        { id: "arrow", label: "Arrow", Icon: ArrowRight },
                      ].map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          role="menuitem"
                          className="shape-menu-item"
                          onClick={() => addShape(id)}
                        >
                          <Icon size={14} />
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {blocks.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleCombineIntoSingleBox}
                    title="Combine all text boxes into one single aligned text box"
                  >
                    <FileText size={14} />
                    Single Box
                  </button>
                )}
                <button
                  type="button"
                  className={`btn btn-sm ${showGuides ? "is-selected" : ""}`}
                  onClick={() => setShowGuides((g) => !g)}
                  title="Toggle alignment guides"
                >
                  <Grid size={14} />
                  Guides
                </button>
              </>
            )}

            {viewMode === "layout" && selectedBlock && (
              <>
                <div className="segmented" aria-label="Block text alignment">
                  {[
                    { id: "left", Icon: AlignLeft, label: "Align left" },
                    { id: "center", Icon: AlignCenter, label: "Align center" },
                    { id: "right", Icon: AlignRight, label: "Align right" },
                  ].map(({ id, Icon, label }) => (
                    <button
                      key={id}
                      type="button"
                      aria-label={label}
                      className={`segmented-item ${
                        selectedBlock.align === id ? "is-active" : ""
                      }`}
                      onClick={() => updateBlock(selectedBlock.id, { align: id })}
                    >
                      <Icon size={13} />
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Block font style"
                  className="select-input"
                  value={selectedBlock.fontStyle}
                  onChange={(e) =>
                    updateBlock(selectedBlock.id, { fontStyle: e.target.value })
                  }
                >
                  {FONT_STYLE_OPTIONS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    updateBlock(selectedBlock.id, {
                      fontSizePt: Math.max(8, (selectedBlock.fontSizePt || 12) - 1),
                    })
                  }
                  aria-label="Decrease font size"
                >
                  A-
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    updateBlock(selectedBlock.id, {
                      fontSizePt: Math.min(36, (selectedBlock.fontSizePt || 12) + 1),
                    })
                  }
                  aria-label="Increase font size"
                >
                  A+
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={deleteSelectedBlock}
                  aria-label="Remove selected block"
                >
                  <Trash2 size={13} />
                </button>
              </>
            )}

            {viewMode === "layout" && selectedShape && (
              <>
                <span className="status-pill is-info" style={{ textTransform: "capitalize" }}>
                  {selectedShape.type}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => updateShape(selectedShape.id, (s) => scaleShape(s, 0.88))}
                  aria-label="Shrink selected shape"
                  title="Decrease shape size"
                >
                  Size -
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => updateShape(selectedShape.id, (s) => scaleShape(s, 1.14))}
                  aria-label="Grow selected shape"
                  title="Increase shape size"
                >
                  Size +
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    updateShape(selectedShape.id, {
                      strokeWidth: ((selectedShape.strokeWidth || 2) % 4) + 1,
                    })
                  }
                  title="Cycle stroke thickness"
                >
                  {selectedShape.strokeWidth || 2}px
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${selectedShape.dashed ? "is-selected" : ""}`}
                  onClick={() =>
                    updateShape(selectedShape.id, { dashed: !selectedShape.dashed })
                  }
                  title="Toggle dashed outline"
                >
                  Dashed
                </button>
                {["rect", "circle", "ellipse", "triangle", "polygon"].includes(selectedShape.type) && (
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      selectedShape.fill && selectedShape.fill !== "none" ? "is-selected" : ""
                    }`}
                    onClick={() =>
                      updateShape(selectedShape.id, {
                        fill:
                          selectedShape.fill && selectedShape.fill !== "none"
                            ? "none"
                            : "#E8EDE9",
                      })
                    }
                    title="Toggle soft fill tint"
                  >
                    Fill
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={deleteSelectedShape}
                  aria-label="Remove selected shape"
                >
                  <Trash2 size={13} />
                </button>
              </>
            )}
          </div>

          <div className="toolbar-group">
            <button
              id="smart-cleanup-btn"
              type="button"
              className="btn btn-sm"
              onClick={handleSmartCleanup}
              disabled={!hasOutput || isProcessing}
            >
              <Sparkles size={14} />
              Smart Cleanup
            </button>
            <button
              id="copy-image-text-btn"
              type="button"
              className="btn btn-sm"
              onClick={handleCopy}
              disabled={!hasOutput}
            >
              <Copy size={14} />
              Copy
            </button>
            <button
              id="export-txt-btn"
              type="button"
              className="btn btn-sm"
              onClick={onExportTxt}
              disabled={!hasOutput}
            >
              <Download size={14} />
              TXT
            </button>
            <button
              id="export-pdf-btn"
              type="button"
              className="btn btn-sm btn-primary"
              onClick={onExportPdf}
              disabled={!hasOutput}
            >
              <Download size={14} />
              PDF
            </button>
          </div>
        </div>

        {viewMode === "layout" ? (
          <div className="paper-viewport">
            <div
              ref={paperRef}
              className={`paper-sheet ${showGuides ? "show-guides" : ""}`}
              style={{
                aspectRatio: String(pageAspect || 0.78),
              }}
              onClick={(e) => {
                if (e.target === paperRef.current) {
                  setSelectedBlockId(null);
                  setSelectedShapeId(null);
                  setShapeMenuOpen(false);
                }
              }}
            >
              {shapes.length > 0 &&
                (() => {
                  const safeAspect = Math.max(0.35, Math.min(2.2, Number(pageAspect) || 0.78));
                  const svgW = 1000;
                  const svgH = Math.max(100, Math.round(svgW / safeAspect));

                  return (
                    <svg
                      className="diagram-svg-layer"
                      viewBox={`0 0 ${svgW} ${svgH}`}
                      preserveAspectRatio="none"
                      aria-label="Recreated vector diagram shapes"
                    >
                      <defs>
                        <marker
                          id="roct-arrow-default"
                          viewBox="0 0 10 10"
                          refX="8.5"
                          refY="5"
                          markerWidth="6.5"
                          markerHeight="6.5"
                          orient="auto-start-reverse"
                        >
                          <path d="M 0 1.2 L 10 5 L 0 8.8 z" fill="#292B28" />
                        </marker>
                        <marker
                          id="roct-arrow-selected"
                          viewBox="0 0 10 10"
                          refX="8.5"
                          refY="5"
                          markerWidth="6.5"
                          markerHeight="6.5"
                          orient="auto-start-reverse"
                        >
                          <path d="M 0 1.2 L 10 5 L 0 8.8 z" fill="#FF6800" />
                        </marker>
                      </defs>

                      {shapes.map((shape) => {
                        const isSelected = shape.id === selectedShapeId;
                        const stroke = isSelected ? "#FF6800" : shape.color || "#292B28";
                        const strokeWidth = Math.max(1.5, Number(shape.strokeWidth) || 2) * 1.4;
                        const dash = shape.dashed ? "8 5" : undefined;
                        const fill =
                          shape.fill && shape.fill !== "none" ? shape.fill : "transparent";
                        const bounds = getShapeBounds(shape, safeAspect);
                        const hitWidth = Math.max(18, strokeWidth * 6);

                        let geometry = null;
                        let hitTarget = null;

                        if (shape.type === "line" || shape.type === "arrow") {
                          const x1 = shape.x1 * svgW;
                          const y1 = shape.y1 * svgH;
                          const x2 = shape.x2 * svgW;
                          const y2 = shape.y2 * svgH;
                          hitTarget = (
                            <line
                              x1={x1}
                              y1={y1}
                              x2={x2}
                              y2={y2}
                              stroke="transparent"
                              strokeWidth={hitWidth}
                            />
                          );
                          geometry = (
                            <line
                              x1={x1}
                              y1={y1}
                              x2={x2}
                              y2={y2}
                              stroke={stroke}
                              strokeWidth={strokeWidth}
                              strokeLinecap="round"
                              strokeDasharray={dash}
                              markerEnd={
                                shape.type === "arrow"
                                  ? `url(#${isSelected ? "roct-arrow-selected" : "roct-arrow-default"})`
                                  : undefined
                              }
                            />
                          );
                        } else if (shape.type === "rect") {
                          const x = shape.x * svgW;
                          const y = shape.y * svgH;
                          const w = shape.w * svgW;
                          const h = shape.h * svgH;
                          hitTarget = (
                            <rect
                              x={x}
                              y={y}
                              width={w}
                              height={h}
                              fill="transparent"
                              stroke="transparent"
                              strokeWidth={hitWidth}
                            />
                          );
                          geometry = (
                            <rect
                              x={x}
                              y={y}
                              width={w}
                              height={h}
                              rx={2}
                              fill={fill}
                              stroke={stroke}
                              strokeWidth={strokeWidth}
                              strokeDasharray={dash}
                            />
                          );
                        } else if (shape.type === "circle") {
                          const cx = shape.cx * svgW;
                          const cy = shape.cy * svgH;
                          const r = shape.r * svgW;
                          hitTarget = (
                            <circle
                              cx={cx}
                              cy={cy}
                              r={r}
                              fill="transparent"
                              stroke="transparent"
                              strokeWidth={hitWidth}
                            />
                          );
                          geometry = (
                            <circle
                              cx={cx}
                              cy={cy}
                              r={r}
                              fill={fill}
                              stroke={stroke}
                              strokeWidth={strokeWidth}
                              strokeDasharray={dash}
                            />
                          );
                        } else if (shape.type === "ellipse") {
                          const cx = shape.cx * svgW;
                          const cy = shape.cy * svgH;
                          const rx = shape.rx * svgW;
                          const ry = shape.ry * svgH;
                          hitTarget = (
                            <ellipse
                              cx={cx}
                              cy={cy}
                              rx={rx}
                              ry={ry}
                              fill="transparent"
                              stroke="transparent"
                              strokeWidth={hitWidth}
                            />
                          );
                          geometry = (
                            <ellipse
                              cx={cx}
                              cy={cy}
                              rx={rx}
                              ry={ry}
                              fill={fill}
                              stroke={stroke}
                              strokeWidth={strokeWidth}
                              strokeDasharray={dash}
                            />
                          );
                        } else {
                          const ptsAttr = (shape.points || [])
                            .map(([px, py]) => `${(px * svgW).toFixed(1)},${(py * svgH).toFixed(1)}`)
                            .join(" ");
                          if (shape.type === "polyline") {
                            hitTarget = (
                              <polyline
                                points={ptsAttr}
                                fill="none"
                                stroke="transparent"
                                strokeWidth={hitWidth}
                              />
                            );
                            geometry = (
                              <polyline
                                points={ptsAttr}
                                fill="none"
                                stroke={stroke}
                                strokeWidth={strokeWidth}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeDasharray={dash}
                              />
                            );
                          } else {
                            hitTarget = (
                              <polygon
                                points={ptsAttr}
                                fill="transparent"
                                stroke="transparent"
                                strokeWidth={hitWidth}
                              />
                            );
                            geometry = (
                              <polygon
                                points={ptsAttr}
                                fill={fill}
                                stroke={stroke}
                                strokeWidth={strokeWidth}
                                strokeLinejoin="round"
                                strokeDasharray={dash}
                              />
                            );
                          }
                        }

                        return (
                          <g
                            key={shape.id}
                            data-shape-type={shape.type}
                            className="diagram-shape-group"
                            onMouseDown={(e) => handleStartDragShape(e, shape)}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedShapeId(shape.id);
                              setSelectedBlockId(null);
                              setShapeMenuOpen(false);
                            }}
                          >
                            {hitTarget}
                            {geometry}
                            {isSelected && (
                              <rect
                                x={Math.max(0, bounds.x * svgW - 6)}
                                y={Math.max(0, bounds.y * svgH - 6)}
                                width={Math.min(svgW, bounds.w * svgW + 12)}
                                height={Math.min(svgH, bounds.h * svgH + 12)}
                                fill="rgba(255, 104, 0, 0.06)"
                                stroke="#FF6800"
                                strokeWidth={1.6}
                                strokeDasharray="5 4"
                                pointerEvents="none"
                              />
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  );
                })()}

              {blocks.length === 0 && shapes.length === 0 ? (
                <div className="paper-empty-state">
                  <ScannerLogo size={36} bracketColor="#35483C" beamColor="#FF6800" />
                  <p style={{ marginTop: "0.75rem", fontWeight: 600, color: "var(--ink-secondary)" }}>
                    Your editable layout appears here
                  </p>
                  <p style={{ marginTop: "0.25rem", fontSize: "0.84rem", maxWidth: "42ch" }}>
                    Upload a handwritten note, printed page, or diagram and click Extract Aligned Text. Every block and shape keeps its position for editing and PDF export.
                  </p>
                </div>
              ) : (
                blocks.map((block) => {
                  const isSelected = block.id === selectedBlockId;
                  const fontClass = `font-${block.fontStyle || "sans"}`;
                  const isMultiLine = block.text.includes("\n");
                  const sizeFactor = block.fontStyle === "handwritten" ? 1.04 : 0.94;
                  const scaledPx = Math.max(
                    11,
                    Math.min(30, Math.round((block.fontSizePt || 12) * sizeFactor))
                  );
                  const rawLeft = clamp01(block.x) * 100;
                  const rawW = Math.max(8, clamp01(block.w, 0.3) * 100);
                  const slackPct = isMultiLine ? 0 : Math.max(2.5, 14 - rawW);
                  let boxLeft = rawLeft;
                  let boxW = rawW;
                  if (!isMultiLine && slackPct > 0) {
                    if (block.align === "right") {
                      const rightEdge = Math.min(98, rawLeft + rawW);
                      boxLeft = Math.max(1, rightEdge - (rawW + slackPct));
                      boxW = Math.min(98 - boxLeft, rightEdge - boxLeft);
                    } else if (block.align === "center") {
                      const center = rawLeft + rawW / 2;
                      const expandedW = Math.min(96, rawW + slackPct);
                      boxLeft = Math.max(1, Math.min(98 - expandedW, center - expandedW / 2));
                      boxW = expandedW;
                    } else {
                      boxW = Math.min(98 - rawLeft, rawW + slackPct);
                    }
                  }

                  return (
                    <div
                      key={block.id}
                      className={`layout-block ${isSelected ? "is-selected" : ""}`}
                      style={{
                        left: `${boxLeft}%`,
                        top: `${clamp01(block.y) * 100}%`,
                        width: `${boxW}%`,
                        minHeight: `${Math.max(3.6, clamp01(block.h, 0.04) * 100)}%`,
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedBlockId(block.id);
                        setSelectedShapeId(null);
                        setShapeMenuOpen(false);
                      }}
                    >
                      <span
                        className="layout-block-handle"
                        onMouseDown={(e) => handleStartDragBlock(e, block)}
                        title="Drag to adjust position"
                      >
                        <Move size={10} />
                        Move
                      </span>
                      <textarea
                        aria-label={`Editable text block ${block.id}`}
                        value={block.text}
                        onFocus={() => {
                          setSelectedBlockId(block.id);
                          setSelectedShapeId(null);
                          setShapeMenuOpen(false);
                        }}
                        onChange={(e) => updateBlock(block.id, { text: e.target.value })}
                        className={`layout-block-input ${fontClass} ${isMultiLine ? "" : "is-single-line"}`}
                        style={{
                          textAlign: block.align || "left",
                          fontSize: `${scaledPx}px`,
                          lineHeight: 1.42,
                        }}
                        rows={Math.max(1, block.text.split("\n").length)}
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="panel-body">
            <textarea
              id="aligned-plain-textarea"
              className="aligned-textarea"
              value={plainText}
              onChange={(e) => setPlainText(e.target.value)}
              placeholder="Aligned plain text preserving columns and spacing appears here. You can edit freely before exporting to TXT or PDF."
            />
          </div>
        )}
      </div>
    </section>
  );
}
