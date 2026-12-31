import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Copy,
  Crop,
  Download,
  Eye,
  FileText,
  Grid,
  Loader2,
  Move,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import CropOverlay from "./CropOverlay.jsx";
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
  const [viewMode, setViewMode] = useState("layout");
  const [showGuides, setShowGuides] = useState(false);

  const [blocks, setBlocks] = useState([]);
  const [plainText, setPlainText] = useState("");
  const [pageAspect, setPageAspect] = useState(1000 / 1280);
  const [selectedBlockId, setSelectedBlockId] = useState(null);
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
      plainText,
      pageAspect,
      fileName: file?.name || "roct-document",
    });
  }, [viewMode, blocks, plainText, pageAspect, file, onDocumentChange]);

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
    setPlainText("");
    setSelectedBlockId(null);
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
        onProgress: setProgress,
        onStatus: setStatusMessage,
      });

      syncUrls(previewUrlRef.current, result.enhancedPreviewUrl || null);
      setEnhancedPreviewUrl(result.enhancedPreviewUrl || null);
      setPageAspect(result.pageAspect || 0.78);
      setBlocks(result.blocks || []);
      setPlainText(result.alignedText || result.plainText || "");
      setSelectedBlockId(result.blocks?.[0]?.id || null);
      setAverageConfidence(result.averageConfidence ?? null);
      if (result.visionNotice) {
        setCleanupNotice(result.visionNotice);
      }

      if (!result.blocks?.length) {
        setError(
          "No clear text was detected. Try cropping closer around the text or switching Handwritten / Digital Fonts."
        );
      } else {
        onNotify?.(`Extracted ${result.blocks.length} aligned text blocks`);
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

  const handleCombineIntoSingleBox = () => {
    if (blocks.length <= 1) return;
    const combined = combineBlocksIntoSingleBox(blocks);
    if (!combined.length) return;
    setBlocks(combined);
    setPlainText(blocksToAlignedText(combined));
    setSelectedBlockId(combined[0].id);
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

  const handleSwitchView = (nextView) => {
    if (nextView === viewMode) return;
    if (nextView === "plain") {
      if (blocks.length) {
        setPlainText(blocksToAlignedText(blocks));
      }
    } else if (nextView === "layout" && plainText.trim() && !blocks.length) {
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
      viewMode === "plain" ? plainText : blocksToAlignedText(blocks) || plainText;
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
    setPlainText("");
    setSelectedBlockId(null);
    setAverageConfidence(null);
    setError("");
    setCleanupNotice("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const selectedBlock = blocks.find((b) => b.id === selectedBlockId) || null;
  const hasOutput = blocks.length > 0 || Boolean(plainText.trim());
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
            <FileText size={17} />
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
                  <Upload size={24} />
                </span>
                <span className="dropzone-title">
                  Drop document image, browse, or paste (Ctrl+V)
                </span>
                <span className="dropzone-hint">
                  Supports handwritten notes &amp; digital fonts (PNG, JPG, WEBP, BMP · max 10 MB)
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
                if (e.target === paperRef.current) setSelectedBlockId(null);
              }}
            >
              {blocks.length === 0 ? (
                <div className="paper-empty-state">
                  <FileText size={32} strokeWidth={1.6} />
                  <p style={{ marginTop: "0.75rem", fontWeight: 600, color: "var(--ink-secondary)" }}>
                    Your editable layout appears here
                  </p>
                  <p style={{ marginTop: "0.25rem", fontSize: "0.84rem", maxWidth: "42ch" }}>
                    Upload a handwritten note or printed page and click Extract Aligned Text. Every block keeps its position and alignment for editing and PDF export.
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
                        onFocus={() => setSelectedBlockId(block.id)}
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
