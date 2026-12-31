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

function getBlockLineHeight(block) {
  const lineCount = Math.max(1, String(block?.text || "").split("\n").length);
  const raw = (block?.h || 0.025) / lineCount;
  return Math.max(0.014, Math.min(0.045, raw));
}

export function blocksToAlignedText(blocks, { gridColumns = 92 } = {}) {
  const valid = (blocks || []).filter((b) => String(b?.text || "").trim());
  if (!valid.length) return "";

  const sorted = [...valid].sort((a, b) => (Math.abs(a.y - b.y) > 0.014 ? a.y - b.y : a.x - b.x));

  const rows = [];
  for (const block of sorted) {
    const blockLineH = getBlockLineHeight(block);
    const matchingRow = rows.find((row) => {
      const rowTolerance = Math.max(0.014, Math.min(row.lineH, blockLineH) * 0.65);
      return Math.abs(row.y - block.y) <= rowTolerance;
    });
    if (matchingRow) {
      matchingRow.items.push(block);
    } else {
      rows.push({ y: block.y, h: block.h || 0.03, lineH: blockLineH, items: [block] });
    }
  }

  const lines = [];
  let prevBottom = rows[0].y;

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    if (rowIndex > 0) {
      const gap = row.y - prevBottom;
      const avgLineHeight = Math.max(0.018, row.lineH);
      const blankLines = Math.min(4, Math.max(0, Math.floor(gap / (avgLineHeight * 1.15))));
      for (let k = 0; k < blankLines; k++) {
        lines.push("");
      }
    }

    row.items.sort((a, b) => a.x - b.x);
    const splitItems = row.items.map((block) => ({
      block,
      parts: String(block.text).replace(/\r\n?/g, "\n").split("\n"),
    }));
    const maxLinesInRow = Math.max(...splitItems.map((item) => item.parts.length));

    for (let lineIdx = 0; lineIdx < maxLinesInRow; lineIdx++) {
      let lineText = "";
      for (const { block, parts } of splitItems) {
        if (lineIdx >= parts.length) continue;
        const part = parts[lineIdx] || "";
        if (!part.trim() && splitItems.length === 1) {
          continue;
        }

        const leftCol = Math.round(block.x * gridColumns);
        let targetCol = leftCol;
        if (block.align === "center") {
          const boxCenterCol = Math.round((block.x + block.w / 2) * gridColumns);
          targetCol = Math.max(0, boxCenterCol - Math.floor(part.trim().length / 2));
        } else if (block.align === "right") {
          const boxRightCol = Math.round((block.x + block.w) * gridColumns);
          targetCol = Math.max(0, boxRightCol - part.trim().length);
        }

        const spacesNeeded =
          lineText.length === 0 ? targetCol : Math.max(2, targetCol - lineText.length);
        lineText += " ".repeat(Math.max(0, spacesNeeded)) + part;
      }

      lines.push(lineText.trimEnd());
    }
    prevBottom = Math.max(...row.items.map((item) => item.y + (item.h || 0.03)));
  }

  return lines.join("\n").replace(/\n+$/, "");
}

function isSentenceContinuation(prevText, currText) {
  const prev = String(prevText || "").trim();
  const curr = String(currText || "").trim();
  if (!prev || !curr) return false;
  if (/[a-z,;:-]$/.test(prev) && /^[a-z]/.test(curr)) return true;
  if (!/[.!?]$/.test(prev) && /^[a-z]/.test(curr)) return true;
  return false;
}

function isStandaloneCenterBlock(block, prevBlock, nextBlock) {
  if (block.align !== "center") return false;
  if (block.text.length > 48) return false;
  if (prevBlock && isSentenceContinuation(prevBlock.text, block.text)) return false;
  if (nextBlock && isSentenceContinuation(block.text, nextBlock.text)) return false;
  const biggerThanNext = nextBlock && (block.fontSizePt || 12) >= (nextBlock.fontSizePt || 12) + 2;
  const verticalGapNext = nextBlock ? nextBlock.y - (block.y + (block.h || 0.03)) : 0.1;
  return biggerThanNext || verticalGapNext > Math.max(0.035, (block.h || 0.03) * 0.9);
}

function isStandaloneRightBlock(block, prevBlock, nextBlock) {
  if (block.align !== "right") return false;
  if (block.text.length > 34) return false;
  if (block.x < 0.48) return false;
  if (prevBlock && isSentenceContinuation(prevBlock.text, block.text)) return false;
  if (nextBlock && isSentenceContinuation(block.text, nextBlock.text)) return false;
  return true;
}

function fitSkewBaseline(points) {
  if (points.length < 2) {
    return () => (points[0] ? points[0].x : 0.08);
  }
  // Ignore high-x outliers when fitting the true left margin baseline.
  const xs = points.map((p) => p.x);
  const medX = median(xs);
  const marginPoints = points.filter((p) => p.x <= medX + 0.06);
  const sample = marginPoints.length >= 2 ? marginPoints : points;

  const meanY = sample.reduce((s, p) => s + p.y, 0) / sample.length;
  const meanX = sample.reduce((s, p) => s + p.x, 0) / sample.length;
  let num = 0;
  let den = 0;
  for (const p of sample) {
    num += (p.y - meanY) * (p.x - meanX);
    den += (p.y - meanY) ** 2;
  }
  const rawSlope = den > 1e-6 ? num / den : 0;
  const slope = Math.max(-0.28, Math.min(0.28, rawSlope));
  return (y) => meanX + slope * (y - meanY);
}

function flushMergedParagraph(group, startIndex) {
  if (group.length === 1) {
    const single = group[0];
    return {
      ...single,
      id: `block-${startIndex}`,
    };
  }

  const heights = group.map((b) => b.h || 0.03);
  const medH = Math.max(0.02, median(heights));
  const medGlobalX = median(group.map((b) => b.x));
  const baselinePoints = group
    .filter((b) => b.x <= medGlobalX + 0.16)
    .map((b) => ({ x: b.x, y: b.y }));
  const baselineAtY = fitSkewBaseline(baselinePoints.length ? baselinePoints : group);

  const outputLines = [];
  for (let i = 0; i < group.length; i++) {
    const item = group[i];
    if (i > 0) {
      const prev = group[i - 1];
      const gap = item.y - (prev.y + (prev.h || medH));
      if (gap > Math.max(0.032, medH * 1.15)) {
        outputLines.push("");
      }
    }

    const rawText = String(item.text).replace(/\r\n?/g, "\n");
    const existingLeading = rawText.match(/^ +/)?.[0] || "";
    const trimmedContent = rawText.trim();

    let indentSpaces = existingLeading;
    if (!indentSpaces) {
      const refX = baselineAtY(item.y);
      const offset = item.x - refX;
      // Ignore small skew noise (< 0.042); convert genuine indentation into clean 2/4-space tabs.
      if (offset >= 0.042 && offset <= 0.38) {
        const count = Math.min(12, Math.max(2, Math.round(offset / 0.018 / 2) * 2));
        indentSpaces = " ".repeat(count);
      }
    }

    outputLines.push(`${indentSpaces}${trimmedContent}`);
  }

  const styleCounts = {};
  for (const b of group) {
    const st = b.fontStyle || "sans";
    styleCounts[st] = (styleCounts[st] || 0) + 1;
  }
  const dominantStyle = Object.entries(styleCounts).sort((a, b) => b[1] - a[1])[0][0];

  const candidateLeft = Math.max(
    0.05,
    Math.min(0.32, median(baselinePoints.map((p) => p.x)) || group[0].x)
  );
  const firstY = group[0].y;
  const lastBlock = group[group.length - 1];
  const bottom = Math.min(0.96, lastBlock.y + (lastBlock.h || medH) + 0.02);
  const maxRight = Math.max(
    candidateLeft + 0.52,
    ...group.filter((b) => b.x <= medGlobalX + 0.25).map((b) => b.x + (b.w || 0.45))
  );
  const width = Math.max(0.55, Math.min(0.92 - candidateLeft, maxRight - candidateLeft));
  const avgConfidence = Math.round(
    group.reduce((s, b) => s + Number(b.confidence ?? 95), 0) / group.length
  );

  return {
    id: `block-${startIndex}`,
    text: outputLines.join("\n"),
    x: clamp01(candidateLeft, 0.08),
    y: clamp01(firstY, 0.08),
    w: width,
    h: Math.max(0.06, bottom - firstY),
    align: "left",
    fontStyle: dominantStyle,
    fontSizePt: Math.max(10, Math.min(28, Math.round(median(group.map((b) => b.fontSizePt || 12))))),
    confidence: avgConfidence,
  };
}

export function mergeParagraphBlocks(blocks) {
  const valid = (blocks || []).filter((b) => String(b?.text || "").trim());
  if (valid.length <= 1) return valid;

  const sorted = [...valid].sort((a, b) => (Math.abs(a.y - b.y) > 0.014 ? a.y - b.y : a.x - b.x));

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

  const merged = [];
  let pendingGroup = [];

  const flushPending = () => {
    if (!pendingGroup.length) return;
    merged.push(flushMergedParagraph(pendingGroup, merged.length + 1));
    pendingGroup = [];
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.items.length >= 2) {
      flushPending();
      row.items
        .sort((a, b) => a.x - b.x)
        .forEach((colBlock) => {
          merged.push({ ...colBlock, id: `block-${merged.length + 1}` });
        });
      continue;
    }

    const curr = row.items[0];
    const prevRowBlock = i > 0 && rows[i - 1].items.length === 1 ? rows[i - 1].items[0] : null;
    const nextRowBlock = i + 1 < rows.length && rows[i + 1].items.length === 1 ? rows[i + 1].items[0] : null;

    if (
      isStandaloneCenterBlock(curr, prevRowBlock, nextRowBlock) ||
      isStandaloneRightBlock(curr, prevRowBlock, nextRowBlock)
    ) {
      flushPending();
      merged.push({ ...curr, id: `block-${merged.length + 1}` });
      continue;
    }

    if (pendingGroup.length > 0) {
      const prev = pendingGroup[pendingGroup.length - 1];
      const gap = curr.y - (prev.y + (prev.h || 0.03));
      const fontJump = Math.abs((curr.fontSizePt || 12) - (prev.fontSizePt || 12)) > 6;
      const hugeGap = gap > Math.max(0.12, (prev.h || 0.03) * 3.4);
      const shortDetachedLabels =
        prev.text.trim().length <= 22 &&
        curr.text.trim().length <= 22 &&
        !isSentenceContinuation(prev.text, curr.text) &&
        (Math.abs(curr.x - prev.x) > 0.055 || gap > Math.max(0.048, (prev.h || 0.03) * 1.8));
      if (fontJump || hugeGap || shortDetachedLabels) {
        flushPending();
      }
    }

    pendingGroup.push(curr);
  }

  flushPending();
  return merged;
}

export function combineBlocksIntoSingleBox(blocks) {
  const valid = (blocks || []).filter((b) => String(b?.text || "").trim());
  if (!valid.length) return [];
  const ordered = [...valid].sort((a, b) => (Math.abs(a.y - b.y) > 0.014 ? a.y - b.y : a.x - b.x));
  const aligned = blocksToAlignedText(ordered, { gridColumns: 84 });
  const lines = aligned.split("\n");
  const nonEmptyIndents = lines
    .filter((line) => line.trim())
    .map((line) => line.match(/^ */)?.[0]?.length || 0);
  const sharedMargin = nonEmptyIndents.length ? Math.min(...nonEmptyIndents) : 0;
  const dedented = lines
    .map((line) => (line.length >= sharedMargin ? line.slice(sharedMargin) : line).trimEnd())
    .join("\n")
    .trimEnd();

  const styleCounts = {};
  for (const b of ordered) {
    const st = b.fontStyle || "sans";
    styleCounts[st] = (styleCounts[st] || 0) + 1;
  }
  const dominantStyle = Object.entries(styleCounts).sort((a, b) => b[1] - a[1])[0][0];
  const hasMultiColumnRow = ordered.some((a, idx) =>
    ordered.some((b, j) => j !== idx && Math.abs(a.y - b.y) <= 0.022)
  );
  const combinedFontStyle =
    dominantStyle === "handwritten" ? "handwritten" : hasMultiColumnRow ? "mono" : dominantStyle;

  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  const top = Math.max(0.05, Math.min(0.15, first.y));
  const bottom = Math.min(0.95, Math.max(top + 0.35, last.y + (last.h || 0.04) + 0.04));

  return [
    {
      id: "block-1",
      text: dedented,
      x: 0.06,
      y: top,
      w: 0.88,
      h: Math.max(0.25, bottom - top),
      align: "left",
      fontStyle: combinedFontStyle,
      fontSizePt: Math.max(10, Math.min(18, Math.round(median(ordered.map((b) => b.fontSizePt || 12))))),
      confidence: Math.round(
        ordered.reduce((s, b) => s + Number(b.confidence ?? 95), 0) / ordered.length
      ),
    },
  ];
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
