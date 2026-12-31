import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Copy,
  Download,
  FileUp,
  Loader2,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { geminiAutoCorrectText } from "../geminiCorrector.js";
import { transformTextLocally } from "../ocrTextUtils.js";
import { TEXT_SAMPLES } from "../utils/sampleDocuments.js";

const SOURCE_TYPES = [
  { id: "auto", label: "Auto" },
  { id: "handwritten", label: "Handwritten Notes" },
  { id: "digital", label: "Digital / Printed" },
];

const TRANSFORM_MODES = [
  { id: "fix-ocr", label: "Fix OCR & Typos" },
  { id: "clean", label: "Clean & Structure" },
  { id: "formal", label: "Polish to Formal" },
  { id: "preserve-layout", label: "Keep Alignment" },
];

const FONT_CHOICES = [
  { id: "sans", label: "Clean Sans" },
  { id: "serif", label: "Document Serif" },
  { id: "mono", label: "Monospace" },
  { id: "handwritten", label: "Handwritten" },
];

export default function TextToTextWorkspace({
  onDocumentChange,
  onExportTxt,
  onExportPdf,
  onNotify,
}) {
  const [sourceText, setSourceText] = useState("");
  const [outputText, setOutputText] = useState("");
  const [sourceStyle, setSourceStyle] = useState("auto");
  const [mode, setMode] = useState("fix-ocr");
  const [alignment, setAlignment] = useState("left");
  const [fontStyle, setFontStyle] = useState("sans");

  const [isProcessing, setIsProcessing] = useState(false);
  const [resultBadge, setResultBadge] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const txtFileRef = useRef(null);

  useEffect(() => {
    onDocumentChange?.({
      plainText: outputText,
      alignment,
      fontStyle,
      fileName: "transformed-document",
    });
  }, [outputText, alignment, fontStyle, onDocumentChange]);

  const handleLoadTxtFile = async (file) => {
    if (!file) return;
    setError("");
    if (file.size > 2 * 1024 * 1024) {
      setError("Text file must be smaller than 2 MB.");
      return;
    }
    const content = await file.text();
    setSourceText(content);
    onNotify?.(`Loaded ${file.name}`);
  };

  const handleTransform = async () => {
    if (!sourceText.trim()) {
      setError("Enter or paste some text to transform.");
      return;
    }

    setError("");
    setNotice("");
    setIsProcessing(true);

    const localCandidate = transformTextLocally(sourceText, { mode });

    try {
      const aiResult = await geminiAutoCorrectText(sourceText, {
        mode,
        sourceStyle,
      });
      setOutputText(aiResult.correctedText);
      setResultBadge("AI Polished");
      if (mode === "preserve-layout") {
        setFontStyle("mono");
      }
      onNotify?.("Text transformed and formatted");
    } catch (aiErr) {
      setOutputText(localCandidate);
      setResultBadge("Local Cleanup");
      const rawMsg = String(aiErr?.message || "");
      const friendlyReason =
        rawMsg === "Failed to fetch"
          ? "Backend server is offline"
          : rawMsg.includes("GEMINI_API_KEY")
          ? "AI key is not configured (.env GEMINI_API_KEY)"
          : rawMsg || "AI enhancement unavailable";
      setNotice(`${friendlyReason} — local cleanup was applied automatically.`);
      if (mode === "preserve-layout") {
        setFontStyle("mono");
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCopy = async () => {
    if (!outputText.trim()) return;
    try {
      await navigator.clipboard.writeText(outputText);
      onNotify?.("Copied output text to clipboard");
    } catch {
      setError("Clipboard permission denied.");
    }
  };

  const handleClear = () => {
    setSourceText("");
    setOutputText("");
    setResultBadge("");
    setNotice("");
    setError("");
    if (txtFileRef.current) txtFileRef.current.value = "";
  };

  const wordCount = outputText.trim() ? outputText.trim().split(/\s+/).length : 0;

  return (
    <section aria-label="Text to Text Studio" className="workspace-grid">
      {/* ---------- LEFT: Raw Source Input ---------- */}
      <div className="panel-card">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-step-badge" aria-hidden="true">01</span>
            <h2 className="panel-title">Raw or Noisy Input Text</h2>
          </div>

          <div className="toolbar-group">
            <label htmlFor="txt-upload-input" className="btn btn-sm" style={{ cursor: "pointer" }}>
              <FileUp size={14} />
              Open .txt
            </label>
            <input
              id="txt-upload-input"
              ref={txtFileRef}
              type="file"
              accept=".txt,text/plain"
              style={{ display: "none" }}
              onChange={(e) => handleLoadTxtFile(e.target.files?.[0])}
            />
            {(sourceText || outputText) && (
              <button type="button" className="btn btn-sm" onClick={handleClear}>
                <Trash2 size={14} />
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="panel-body">
          <textarea
            id="text-source-input"
            className="studio-textarea"
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder="Paste transcribed handwritten notes, rough text, or column-aligned scan output here…"
          />

          <div className="sample-bar">
            <span className="sample-label">Load sample input:</span>
            <div className="sample-buttons">
              <button
                id="text-sample-handwritten-btn"
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setSourceText(TEXT_SAMPLES.handwritten);
                  setSourceStyle("handwritten");
                }}
              >
                Handwritten Notes
              </button>
              <button
                id="text-sample-digital-btn"
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setSourceText(TEXT_SAMPLES.digital);
                  setSourceStyle("digital");
                  setMode("preserve-layout");
                }}
              >
                Aligned Digital Table
              </button>
            </div>
          </div>

          <div className="control-row">
            <div className="field-group">
              <span className="field-label">Source Type</span>
              <div className="segmented" role="group" aria-label="Text source type">
                {SOURCE_TYPES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSourceStyle(item.id)}
                    className={`segmented-item ${
                      sourceStyle === item.id ? "is-active" : ""
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-group">
              <span className="field-label">Transform Goal</span>
              <select
                id="text-transform-mode"
                className="select-input"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                {TRANSFORM_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="action-row">
            <button
              id="transform-text-btn"
              type="button"
              className="btn btn-primary"
              onClick={handleTransform}
              disabled={isProcessing}
            >
              {isProcessing ? (
                <>
                  <Loader2 size={16} className="spin-icon" />
                  Transforming…
                </>
              ) : (
                <>
                  <Wand2 size={16} />
                  Transform &amp; Format Text
                </>
              )}
            </button>
          </div>

          {error && (
            <div className="alert-banner is-error" role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="alert-banner is-info">
              <Sparkles size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
              <span>{notice}</span>
            </div>
          )}
        </div>
      </div>

      {/* ---------- RIGHT: Editable Output Document ---------- */}
      <div className="panel-card">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-step-badge" aria-hidden="true">02</span>
            <h2 className="panel-title">Editable Formatted Output</h2>
            {resultBadge && (
              <span
                className={`status-pill ${
                  resultBadge === "AI Polished" ? "is-success" : "is-info"
                }`}
              >
                {resultBadge}
              </span>
            )}
          </div>

          <span style={{ fontSize: "0.78rem", color: "var(--ink-muted)" }}>
            {wordCount} words · {outputText.length} chars
          </span>
        </div>

        <div className="editor-toolbar">
          <div className="toolbar-group">
            <div className="segmented" aria-label="Document alignment">
              {[
                { id: "left", Icon: AlignLeft, label: "Align left" },
                { id: "center", Icon: AlignCenter, label: "Align center" },
                { id: "right", Icon: AlignRight, label: "Align right" },
              ].map(({ id, Icon, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  className={`segmented-item ${alignment === id ? "is-active" : ""}`}
                  onClick={() => setAlignment(id)}
                >
                  <Icon size={14} />
                </button>
              ))}
            </div>

            <select
              id="text-font-style"
              aria-label="Preview font family"
              className="select-input"
              value={fontStyle}
              onChange={(e) => setFontStyle(e.target.value)}
            >
              {FONT_CHOICES.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          <div className="toolbar-group">
            <button
              id="copy-text-output-btn"
              type="button"
              className="btn btn-sm"
              onClick={handleCopy}
              disabled={!outputText.trim()}
            >
              <Copy size={14} />
              Copy
            </button>
            <button
              id="text-export-txt-btn"
              type="button"
              className="btn btn-sm"
              onClick={onExportTxt}
              disabled={!outputText.trim()}
            >
              <Download size={14} />
              TXT
            </button>
            <button
              id="text-export-pdf-btn"
              type="button"
              className="btn btn-sm btn-primary"
              onClick={onExportPdf}
              disabled={!outputText.trim()}
            >
              <Download size={14} />
              PDF
            </button>
          </div>
        </div>

        <div className="panel-body">
          <textarea
            id="text-output-editor"
            value={outputText}
            onChange={(e) => setOutputText(e.target.value)}
            placeholder="Your transformed, editable document appears here. Switch alignment or font style and export directly to TXT or PDF."
            className={`document-editor-sheet font-${fontStyle}`}
            style={{
              textAlign: alignment,
              whiteSpace: fontStyle === "mono" ? "pre" : "pre-wrap",
              fontSize: fontStyle === "handwritten" ? "1.35rem" : undefined,
            }}
          />
        </div>
      </div>
    </section>
  );
}
