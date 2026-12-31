export function clamp01(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, num));
}

function median(numbers) {
  if (!numbers.length) return 0;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function inferBlockAlignment(x, w, pageWidthRatio = 1) {
  const leftMargin = x;
  const rightMargin = Math.max(0, pageWidthRatio - (x + w));
  const blockCenter = x + w / 2;
  const pageCenter = pageWidthRatio / 2;

  if (
    w < 0.72 &&
    leftMargin > 0.1 &&
    rightMargin > 0.1 &&
    Math.abs(blockCenter - pageCenter) < 0.055
  ) {
    return "center";
  }
  if (w < 0.52 && rightMargin < 0.15 && leftMargin > 0.48) {
    return "right";
  }
  return "left";
}

function detectFontStyleFromWords(words, writingStyle) {
  if (writingStyle === "handwritten") return "handwritten";
  if (!Array.isArray(words) || !words.length) {
    return writingStyle === "digital" ? "sans" : "sans";
  }
  const monoCount = words.filter((w) => w.is_monospace).length;
  const serifCount = words.filter((w) => w.is_serif).length;
  if (monoCount > words.length / 2) return "mono";
  if (serifCount > words.length / 2) return "serif";
  return "sans";
}

export function splitLineWordsIntoColumnSegments(words, imageWidth) {
  const cleanWords = (words || []).filter((w) => String(w?.text || "").trim() && w?.bbox);
  if (!cleanWords.length) return [];

  const sorted = [...cleanWords].sort((a, b) => a.bbox.x0 - b.bbox.x0);
  const charWidths = sorted
    .map((w) => {
      const len = Math.max(1, String(w.text).trim().length);
      return Math.max(1, w.bbox.x1 - w.bbox.x0) / len;
    })
    .filter((v) => v > 0);
  const medCharWidth = median(charWidths) || imageWidth * 0.012;
  const columnGapThreshold = Math.max(medCharWidth * 3.4, imageWidth * 0.045);

  const segments = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const gap = curr.bbox.x0 - prev.bbox.x1;
    if (gap > columnGapThreshold) {
      segments.push([curr]);
    } else {
      segments[segments.length - 1].push(curr);
    }
  }
  return segments;
}

function extractLinesFromData(data) {
  if (Array.isArray(data?.lines) && data.lines.length) {
    return data.lines;
  }
  const lines = [];
  if (Array.isArray(data?.blocks)) {
    for (const block of data.blocks) {
      for (const para of block?.paragraphs || []) {
        for (const line of para?.lines || []) {
          lines.push(line);
        }
      }
      if (!block?.paragraphs?.length && Array.isArray(block?.lines)) {
        lines.push(...block.lines);
      }
    }
  }
  return lines;
}

export function tesseractResultToBlocks(
  data,
  imageWidth,
  imageHeight,
  writingStyle = "auto"
) {
  const width = Math.max(1, Number(imageWidth) || 1000);
  const height = Math.max(1, Number(imageHeight) || 1400);
  const lines = extractLinesFromData(data);
  const blocks = [];

  for (const line of lines) {
    const rawText = String(line?.text || "").trim();
    if (!rawText) continue;

    const segments = splitLineWordsIntoColumnSegments(line.words, width);
    if (!segments.length && line.bbox) {
      const x = clamp01(line.bbox.x0 / width);
      const y = clamp01(line.bbox.y0 / height);
      const w = Math.max(0.05, Math.min(1 - x, (line.bbox.x1 - line.bbox.x0) / width));
      const h = Math.max(0.02, Math.min(1 - y, (line.bbox.y1 - line.bbox.y0) / height));
      blocks.push({
        id: `block-${blocks.length + 1}`,
        text: rawText,
        x,
        y,
        w,
        h,
        align: inferBlockAlignment(x, w),
        fontStyle: writingStyle === "handwritten" ? "handwritten" : "sans",
        fontSizePt: Math.max(8, Math.min(34, Math.round(h * 792 * 0.72))),
        confidence: Math.round(Number(line.confidence || 0)),
      });
      continue;
    }

    for (const segWords of segments) {
      const text = segWords
        .map((w) => String(w.text || "").trim())
        .filter(Boolean)
        .join(" ")
        .trim();
      if (!text) continue;

      const x0 = Math.min(...segWords.map((w) => w.bbox.x0));
      const y0 = Math.min(...segWords.map((w) => w.bbox.y0));
      const x1 = Math.max(...segWords.map((w) => w.bbox.x1));
      const y1 = Math.max(...segWords.map((w) => w.bbox.y1));

      const x = clamp01(x0 / width);
      const y = clamp01(y0 / height);
      const w = Math.max(0.04, Math.min(1 - x, (x1 - x0) / width));
      const h = Math.max(0.018, Math.min(1 - y, (y1 - y0) / height));
      const avgConf =
        segWords.reduce((sum, item) => sum + Number(item.confidence || 0), 0) /
        segWords.length;

      blocks.push({
        id: `block-${blocks.length + 1}`,
        text,
        x,
        y,
        w,
        h,
        align: inferBlockAlignment(x, w),
        fontStyle: detectFontStyleFromWords(segWords, writingStyle),
        fontSizePt: Math.max(8, Math.min(34, Math.round(h * 792 * 0.72))),
        confidence: Math.round(avgConf),
      });
    }
  }

  return blocks.sort((a, b) => (Math.abs(a.y - b.y) > 0.012 ? a.y - b.y : a.x - b.x));
}

export function blocksToAlignedText(blocks, { gridColumns = 92 } = {}) {
  const valid = (blocks || []).filter((b) => String(b?.text || "").trim());
  if (!valid.length) return "";

  const sorted = [...valid].sort((a, b) => (Math.abs(a.y - b.y) > 0.014 ? a.y - b.y : a.x - b.x));

  // Cluster blocks that sit on the same horizontal row.
  const rows = [];
  for (const block of sorted) {
    const rowTolerance = Math.max(0.014, (block.h || 0.025) * 0.55);
    const matchingRow = rows.find((row) => Math.abs(row.y - block.y) <= rowTolerance);
    if (matchingRow) {
      matchingRow.items.push(block);
    } else {
      rows.push({ y: block.y, h: block.h || 0.03, items: [block] });
    }
  }

  const lines = [];
  let prevBottom = rows[0].y;

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    if (rowIndex > 0) {
      const gap = row.y - prevBottom;
      const avgHeight = Math.max(0.018, row.h);
      const blankLines = Math.min(4, Math.max(0, Math.floor(gap / (avgHeight * 1.15))));
      for (let k = 0; k < blankLines; k++) {
        lines.push("");
      }
    }

    row.items.sort((a, b) => a.x - b.x);
    let lineText = "";
    for (const block of row.items) {
      const blockLines = String(block.text).replace(/\r\n?/g, "\n").split("\n");
      const firstPart = blockLines[0] || "";

      let targetCol = Math.round(block.x * gridColumns);
      if (block.align === "center") {
        const boxCenterCol = Math.round((block.x + block.w / 2) * gridColumns);
        targetCol = Math.max(0, boxCenterCol - Math.floor(firstPart.length / 2));
      } else if (block.align === "right") {
        const boxRightCol = Math.round((block.x + block.w) * gridColumns);
        targetCol = Math.max(0, boxRightCol - firstPart.length);
      }

      const spacesNeeded = lineText.length === 0 ? targetCol : Math.max(2, targetCol - lineText.length);
      lineText += " ".repeat(Math.max(0, spacesNeeded)) + firstPart;

      // If a single block was edited to hold multiple wrapped lines, append following lines cleanly.
      if (blockLines.length > 1 && row.items.length === 1) {
        lines.push(lineText.trimEnd());
        for (let m = 1; m < blockLines.length; m++) {
          const extraPad = " ".repeat(Math.max(0, targetCol));
          lines.push((extraPad + blockLines[m]).trimEnd());
        }
        lineText = "";
      }
    }

    if (lineText) {
      lines.push(lineText.trimEnd());
    }
    prevBottom = Math.max(...row.items.map((item) => item.y + (item.h || 0.03)));
  }

  return lines.join("\n").replace(/\n+$/, "");
}

export function blocksFromPlainText(text, { fontStyle = "sans" } = {}) {
  const clean = String(text || "").replace(/\r\n?/g, "\n");
  const rawLines = clean.split("\n");
  const totalLines = Math.max(12, rawLines.length + 2);
  const stepY = Math.min(0.052, 0.86 / totalLines);
  const blocks = [];

  rawLines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    const leadingSpaces = rawLine.match(/^\s*/)?.[0]?.length || 0;
    const x = clamp01(0.06 + Math.min(0.55, leadingSpaces * 0.01));
    const y = clamp01(0.06 + index * stepY);
    const w = Math.max(0.2, Math.min(0.92 - x, trimmed.length * 0.012 + 0.08));
    const h = Math.max(0.028, stepY * 0.78);
    blocks.push({
      id: `block-${blocks.length + 1}`,
      text: trimmed,
      x,
      y,
      w,
      h,
      align: "left",
      fontStyle,
      fontSizePt: 12,
      confidence: 100,
    });
  });

  return blocks;
}
