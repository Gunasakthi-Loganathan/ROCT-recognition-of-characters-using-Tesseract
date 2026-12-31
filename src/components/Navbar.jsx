import React from "react";
import { Download, Image as ImageIcon, Type } from "lucide-react";
import ScannerLogo from "./ScannerLogo.jsx";

export default function Navbar({
  activeTab,
  onChangeTab,
  canExport,
  onExportTxt,
  onExportPdf,
}) {
  return (
    <header className="studio-header">
      <div className="studio-header-inner">
        <a href="#top" className="brand-mark">
          <span className="brand-badge" aria-hidden="true">
            <ScannerLogo size={20} bracketColor="#F3EEE5" beamColor="#FF6800" className="scanner-logo-svg" />
          </span>
          <span>
            <span className="brand-title" style={{ display: "block" }}>
              ROCT Studio
            </span>
            <span className="brand-sub" style={{ display: "block" }}>
              Optical Scan &amp; Layout Studio
            </span>
          </span>
        </a>

        <nav className="mode-switcher" aria-label="Workspace modes">
          <button
            id="tab-image-to-text"
            type="button"
            onClick={() => onChangeTab("image-to-text")}
            className={`mode-tab ${activeTab === "image-to-text" ? "is-active" : ""}`}
            aria-pressed={activeTab === "image-to-text"}
          >
            <ImageIcon size={16} />
            Image to Text
          </button>
          <button
            id="tab-text-to-text"
            type="button"
            onClick={() => onChangeTab("text-to-text")}
            className={`mode-tab ${activeTab === "text-to-text" ? "is-active" : ""}`}
            aria-pressed={activeTab === "text-to-text"}
          >
            <Type size={16} />
            Text to Text
          </button>
        </nav>

        <div className="header-actions">
          <button
            id="header-export-txt-btn"
            type="button"
            className="btn btn-sm"
            onClick={onExportTxt}
            disabled={!canExport}
            title="Download editable text as .txt"
          >
            <Download size={14} />
            Export TXT
          </button>
          <button
            id="header-export-pdf-btn"
            type="button"
            className="btn btn-sm btn-primary"
            onClick={onExportPdf}
            disabled={!canExport}
            title="Download positioned document as .pdf"
          >
            <Download size={14} />
            Export PDF
          </button>
        </div>
      </div>
    </header>
  );
}
