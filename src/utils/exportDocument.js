import { jsPDF } from "jspdf";
import { blocksToAlignedText } from "./layoutExtractor.js";

const PDF_FONT_MAP = {
  sans: "helvetica",
  serif: "times",
  mono: "courier",
  handwritten: "times",
};

export function toPdfSafeText(text) {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/\u00A0/g, " ");
}

export function formatExportFilename(baseName = "roct-document", extension = "txt") {
  const stem = String(baseName || "roct-document")
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "roct-document";
  const ext = String(extension || "txt").replace(/^\./, "").toLowerCase();
  return `${stem}.${ext}`;
}

export function exportTextFile(content, filename = "roct-document.txt") {
  const blob = new Blob([String(content || "")], {
    type: "text/plain;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildPdfDocument({
  blocks = null,
  plainText = "",
  pageAspect = 612 / 792,
  alignment = "left",
  fontStyle = "sans",
  title = "ROCT Exported Document",
} = {}) {
  const validBlocks = Array.isArray(blocks)
    ? blocks.filter((b) => String(b?.text || "").trim())
    : [];

  if (validBlocks.length > 0) {
    const safeAspect = Math.max(0.35, Math.min(2.2, Number(pageAspect) || 612 / 792));
    const pageWidth = 612;
    const pageHeight = Math.max(420, Math.min(1400, Math.round(pageWidth / safeAspect)));

    const doc = new jsPDF({
      orientation: pageWidth > pageHeight ? "landscape" : "portrait",
      unit: "pt",
      format: [pageWidth, pageHeight],
      compress: true,
    });

    doc.setProperties({ title: toPdfSafeText(title) });

    for (const block of validBlocks) {
      const pdfFont = PDF_FONT_MAP[block.fontStyle] || PDF_FONT_MAP[fontStyle] || "helvetica";
      const pdfStyle = block.fontStyle === "handwritten" ? "italic" : "normal";
      const fontSize = Math.max(8, Math.min(36, Number(block.fontSizePt) || 12));
      doc.setFont(pdfFont, pdfStyle);
      doc.setFontSize(fontSize);
      doc.setTextColor(17, 24, 39);

      const boxX = Math.max(16, Math.min(pageWidth - 40, Number(block.x || 0) * pageWidth));
      const boxY = Math.max(20, Math.min(pageHeight - 20, Number(block.y || 0) * pageHeight + fontSize * 0.9));
      const boxW = Math.max(40, Math.min(pageWidth - boxX - 16, Number(block.w || 0.4) * pageWidth));

      const align = ["left", "center", "right"].includes(block.align) ? block.align : "left";
      const anchorX =
        align === "center"
          ? boxX + boxW / 2
          : align === "right"
          ? boxX + boxW
          : boxX;

      const safeText = toPdfSafeText(block.text);
      const wrappedLines = doc.splitTextToSize(safeText, boxW);
      doc.text(wrappedLines, anchorX, boxY, {
        align,
        lineHeightFactor: 1.24,
      });
    }

    return doc;
  }

  // Flow document export (Text-to-Text or user-edited plain aligned view).
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "letter",
    compress: true,
  });
  doc.setProperties({ title: toPdfSafeText(title) });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;
  const fontSize = fontStyle === "mono" ? 10.5 : 11.5;
  const lineHeight = fontSize * 1.48;
  const pdfFont = PDF_FONT_MAP[fontStyle] || "helvetica";
  const pdfStyle = fontStyle === "handwritten" ? "italic" : "normal";

  doc.setFont(pdfFont, pdfStyle);
  doc.setFontSize(fontSize);
  doc.setTextColor(17, 24, 39);

  const safeContent = toPdfSafeText(plainText || "");
  const paragraphs = safeContent.split("\n");
  const align = ["left", "center", "right"].includes(alignment) ? alignment : "left";
  const anchorX =
    align === "center"
      ? pageWidth / 2
      : align === "right"
      ? pageWidth - margin
      : margin;

  let cursorY = margin + fontSize;
  for (const para of paragraphs) {
    if (!para) {
      cursorY += lineHeight * 0.75;
      if (cursorY > pageHeight - margin) {
        doc.addPage();
        cursorY = margin + fontSize;
      }
      continue;
    }

    const wrapped = doc.splitTextToSize(para, maxWidth);
    for (const line of wrapped) {
      if (cursorY > pageHeight - margin) {
        doc.addPage();
        cursorY = margin + fontSize;
      }
      doc.text(line, anchorX, cursorY, { align });
      cursorY += lineHeight;
    }
  }

  return doc;
}

export function exportPdfFile(options = {}, filename = "roct-document.pdf") {
  const doc = buildPdfDocument(options);
  doc.save(filename);
}

export function resolveExportText({ viewMode = "layout", blocks = [], plainText = "" } = {}) {
  if (viewMode === "plain") {
    return String(plainText || "");
  }
  const aligned = blocksToAlignedText(blocks);
  return aligned || String(plainText || "");
}
