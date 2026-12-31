import React, { useCallback, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import Navbar from "./components/Navbar.jsx";
import ImageToTextWorkspace from "./components/ImageToTextWorkspace.jsx";
import TextToTextWorkspace from "./components/TextToTextWorkspace.jsx";
import {
  exportPdfFile,
  exportTextFile,
  formatExportFilename,
  resolveExportText,
} from "./utils/exportDocument.js";

export default function App() {
  const [activeTab, setActiveTab] = useState("image-to-text");
  const [toast, setToast] = useState("");
  const toastTimerRef = useRef(null);

  const [imageDoc, setImageDoc] = useState({
    viewMode: "layout",
    blocks: [],
    shapes: [],
    plainText: "",
    pageAspect: 0.78,
    fileName: "roct-document",
  });

  const [textDoc, setTextDoc] = useState({
    plainText: "",
    alignment: "left",
    fontStyle: "sans",
    fileName: "transformed-document",
  });

  const notify = useCallback((message) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(""), 2600);
  }, []);

  const handleImageDocChange = useCallback((docState) => {
    setImageDoc(docState);
  }, []);

  const handleTextDocChange = useCallback((docState) => {
    setTextDoc(docState);
  }, []);

  const canExportImage =
    imageDoc.blocks.length > 0 ||
    (imageDoc.shapes?.length || 0) > 0 ||
    Boolean(imageDoc.plainText?.trim());
  const canExportText = Boolean(textDoc.plainText?.trim());
  const canExport =
    activeTab === "image-to-text" ? canExportImage : canExportText;

  const handleExportTxt = useCallback(() => {
    if (activeTab === "image-to-text") {
      const text = resolveExportText(imageDoc) || imageDoc.plainText || "";
      if (!text.trim()) return;
      const filename = formatExportFilename(imageDoc.fileName, "txt");
      exportTextFile(text, filename);
      notify(`Saved ${filename}`);
      return;
    }

    if (!textDoc.plainText.trim()) return;
    const filename = formatExportFilename(textDoc.fileName, "txt");
    exportTextFile(textDoc.plainText, filename);
    notify(`Saved ${filename}`);
  }, [activeTab, imageDoc, textDoc, notify]);

  const handleExportPdf = useCallback(() => {
    if (activeTab === "image-to-text") {
      const hasLayoutContent =
        imageDoc.viewMode === "layout" &&
        (imageDoc.blocks.length > 0 || (imageDoc.shapes?.length || 0) > 0);
      const filename = formatExportFilename(imageDoc.fileName, "pdf");
      exportPdfFile(
        {
          blocks: hasLayoutContent ? imageDoc.blocks : null,
          shapes: hasLayoutContent ? imageDoc.shapes : null,
          plainText: resolveExportText(imageDoc) || imageDoc.plainText,
          pageAspect: imageDoc.pageAspect,
          fontStyle: hasLayoutContent ? "sans" : "mono",
          title: imageDoc.fileName,
        },
        filename
      );
      notify(`Saved ${filename}`);
      return;
    }

    if (!textDoc.plainText.trim()) return;
    const filename = formatExportFilename(textDoc.fileName, "pdf");
    exportPdfFile(
      {
        plainText: textDoc.plainText,
        alignment: textDoc.alignment,
        fontStyle: textDoc.fontStyle,
        title: textDoc.fileName,
      },
      filename
    );
    notify(`Saved ${filename}`);
  }, [activeTab, imageDoc, textDoc, notify]);

  return (
    <div id="top" className="studio-shell">
      <Navbar
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        canExport={canExport}
        onExportTxt={handleExportTxt}
        onExportPdf={handleExportPdf}
      />

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          <CheckCircle2 size={15} />
          <span>{toast}</span>
        </div>
      )}

      <main className="studio-main">
        <div className="studio-intro">
          <div>
            <h1 className="studio-h1">
              {activeTab === "image-to-text" ? (
                <>
                  Convert Images &amp; Handwriting with{" "}
                  <span className="studio-h1-accent">Original Layout</span>
                </>
              ) : (
                <>
                  Clean, Format &amp; Refine{" "}
                  <span className="studio-h1-accent">Handwritten or Digital</span> Text
                </>
              )}
            </h1>
            <p className="studio-subtitle">
              {activeTab === "image-to-text"
                ? "Upload printed documents, handwritten notes, or sketches. Edit text and vector shapes right in position, then export to TXT or PDF."
                : "Fix transcription typos, restructure handwritten notes, preserve spacing, and export polished documents to TXT or PDF."}
            </p>
          </div>
        </div>

        <div style={{ display: activeTab === "image-to-text" ? "block" : "none" }}>
          <ImageToTextWorkspace
            onDocumentChange={handleImageDocChange}
            onExportTxt={handleExportTxt}
            onExportPdf={handleExportPdf}
            onNotify={notify}
          />
        </div>

        <div style={{ display: activeTab === "text-to-text" ? "block" : "none" }}>
          <TextToTextWorkspace
            onDocumentChange={handleTextDocChange}
            onExportTxt={handleExportTxt}
            onExportPdf={handleExportPdf}
            onNotify={notify}
          />
        </div>
      </main>

      <footer className="studio-footer">
        <div className="studio-footer-inner">
          <span>
            ROCT Studio — Editable layout preservation for handwritten notes &amp; digital documents
          </span>
          <span>Exports clean UTF-8 TXT &amp; vector PDF</span>
        </div>
      </footer>
    </div>
  );
}
