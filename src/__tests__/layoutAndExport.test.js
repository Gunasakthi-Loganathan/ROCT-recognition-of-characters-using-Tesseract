import test from "node:test";
import assert from "node:assert/strict";
import {
  blocksFromPlainText,
  blocksToAlignedText,
  combineBlocksIntoSingleBox,
  inferBlockAlignment,
  mergeParagraphBlocks,
  tesseractResultToBlocks,
} from "../utils/layoutExtractor.js";
import { buildPdfDocument, formatExportFilename, toPdfSafeText } from "../utils/exportDocument.js";

test("tesseractResultToBlocks splits wide horizontal column gaps and preserves alignment", () => {
  const fakeTesseractData = {
    lines: [
      {
        text: "COMPANY INVOICE",
        confidence: 95,
        bbox: { x0: 300, y0: 40, x1: 700, y1: 80 },
        words: [
          { text: "COMPANY", confidence: 95, bbox: { x0: 300, y0: 40, x1: 490, y1: 80 } },
          { text: "INVOICE", confidence: 96, bbox: { x0: 510, y0: 40, x1: 700, y1: 80 } },
        ],
      },
      {
        text: "Item A $120.00",
        confidence: 92,
        bbox: { x0: 60, y0: 200, x1: 930, y1: 230 },
        words: [
          { text: "Item", confidence: 92, bbox: { x0: 60, y0: 200, x1: 140, y1: 230 } },
          { text: "A", confidence: 92, bbox: { x0: 155, y0: 200, x1: 185, y1: 230 } },
          { text: "$120.00", confidence: 93, bbox: { x0: 810, y0: 200, x1: 930, y1: 230 } },
        ],
      },
    ],
  };

  const blocks = tesseractResultToBlocks(fakeTesseractData, 1000, 1000, "digital");
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].text, "COMPANY INVOICE");
  assert.equal(blocks[0].align, "center");
  assert.equal(blocks[1].text, "Item A");
  assert.equal(blocks[1].align, "left");
  assert.equal(blocks[2].text, "$120.00");
  assert.equal(blocks[2].align, "right");

  const aligned = blocksToAlignedText(blocks, { gridColumns: 80 });
  const lines = aligned.split("\n").filter(Boolean);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^\s+COMPANY INVOICE$/);
  assert.match(lines[1], /^\s*Item A\s+\$120\.00$/);
});

test("inferBlockAlignment distinguishes left, center, and right blocks", () => {
  assert.equal(inferBlockAlignment(0.06, 0.4), "left");
  assert.equal(inferBlockAlignment(0.3, 0.4), "center");
  assert.equal(inferBlockAlignment(0.75, 0.18), "right");
});

test("blocksFromPlainText converts indented plain text into editable layout blocks", () => {
  const blocks = blocksFromPlainText("Title\n\n    Indented item");
  assert.equal(blocks.length, 2);
  assert.ok(blocks[1].x > blocks[0].x);
});

test("buildPdfDocument produces a valid multi-byte PDF binary for positioned blocks and flow text", () => {
  const positionedPdf = buildPdfDocument({
    blocks: [
      { id: "b1", text: "Centered Heading", x: 0.25, y: 0.08, w: 0.5, h: 0.04, align: "center", fontStyle: "sans", fontSizePt: 18 },
      { id: "b2", text: "Right Total: $99.00", x: 0.65, y: 0.2, w: 0.28, h: 0.03, align: "right", fontStyle: "mono", fontSizePt: 11 },
    ],
    pageAspect: 0.77,
    title: "Positioned Test",
  });
  const positionedBytes = positionedPdf.output("arraybuffer");
  assert.ok(positionedBytes.byteLength > 500);

  const flowPdf = buildPdfDocument({
    plainText: "Line 1 — “quoted”\n\nLine 2",
    alignment: "left",
    fontStyle: "serif",
  });
  const flowBytes = flowPdf.output("arraybuffer");
  assert.ok(flowBytes.byteLength > 500);
  assert.equal(toPdfSafeText("“hello” — • item"), '"hello" - - item');
  assert.equal(formatExportFilename("My Scan.png", "pdf"), "my-scan.pdf");
});

test("mergeParagraphBlocks combines tilted cursive paragraph lines into one block with first-line indentation", () => {
  const tiltedLines = [
    { id: "b1", text: "Believe in yourself and your", x: 0.25, y: 0.12, w: 0.52, h: 0.035, align: "left", fontStyle: "handwritten", fontSizePt: 15, confidence: 97 },
    { id: "b2", text: "dreams. Embrace challenges as", x: 0.17, y: 0.18, w: 0.56, h: 0.035, align: "left", fontStyle: "handwritten", fontSizePt: 15, confidence: 97 },
    { id: "b3", text: "opportunities to grow. Step out of your", x: 0.16, y: 0.24, w: 0.60, h: 0.035, align: "left", fontStyle: "handwritten", fontSizePt: 15, confidence: 96 },
    { id: "b4", text: "comfort zone and learn something", x: 0.15, y: 0.30, w: 0.58, h: 0.035, align: "left", fontStyle: "handwritten", fontSizePt: 15, confidence: 97 },
    { id: "b5", text: "new every day. Surround yourself", x: 0.14, y: 0.36, w: 0.57, h: 0.035, align: "left", fontStyle: "handwritten", fontSizePt: 15, confidence: 97 },
    { id: "b6", text: "close with positive people who lift you", x: 0.13, y: 0.42, w: 0.65, h: 0.035, align: "right", fontStyle: "handwritten", fontSizePt: 15, confidence: 96 },
    { id: "b7", text: "higher and push you forward.", x: 0.12, y: 0.48, w: 0.54, h: 0.035, align: "left", fontStyle: "handwritten", fontSizePt: 15, confidence: 97 },
    { id: "b8", text: "Stay patient, work hard, and", x: 0.11, y: 0.54, w: 0.52, h: 0.035, align: "left", fontStyle: "handwritten", fontSizePt: 15, confidence: 98 },
    { id: "b9", text: "never stop moving forward.", x: 0.10, y: 0.60, w: 0.50, h: 0.035, align: "left", fontStyle: "handwritten", fontSizePt: 15, confidence: 97 },
  ];

  const merged = mergeParagraphBlocks(tiltedLines);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].fontStyle, "handwritten");
  const lines = merged[0].text.split("\n");
  assert.equal(lines.length, 9);
  assert.equal(lines[0], "    Believe in yourself and your");
  assert.equal(lines[1], "dreams. Embrace challenges as");
  assert.equal(lines[5], "close with positive people who lift you");
  assert.equal(lines[8], "never stop moving forward.");
});

test("mergeParagraphBlocks keeps 2-column rows, centered heading, and short right-aligned date separate", () => {
  const blocks = [
    { id: "b1", text: "COMPANY INVOICE", x: 0.30, y: 0.06, w: 0.40, h: 0.04, align: "center", fontStyle: "sans", fontSizePt: 20 },
    { id: "b2", text: "Design Services", x: 0.08, y: 0.14, w: 0.35, h: 0.03, align: "left", fontStyle: "sans", fontSizePt: 12 },
    { id: "b3", text: "$450.00", x: 0.76, y: 0.14, w: 0.16, h: 0.03, align: "right", fontStyle: "sans", fontSizePt: 12 },
    { id: "b4", text: "Thank you for your business.", x: 0.08, y: 0.24, w: 0.42, h: 0.03, align: "left", fontStyle: "sans", fontSizePt: 12 },
    { id: "b5", text: "Dec 31, 2026", x: 0.72, y: 0.34, w: 0.20, h: 0.03, align: "right", fontStyle: "sans", fontSizePt: 12 },
  ];

  const merged = mergeParagraphBlocks(blocks);
  assert.equal(merged.length, 5);
  assert.equal(merged[0].text, "COMPANY INVOICE");
  assert.equal(merged[0].align, "center");
  assert.equal(merged[1].text, "Design Services");
  assert.equal(merged[2].text, "$450.00");
  assert.equal(merged[3].text, "Thank you for your business.");
  assert.equal(merged[4].text, "Dec 31, 2026");
  assert.equal(merged[4].align, "right");
});

test("combineBlocksIntoSingleBox collapses multi-block layouts into one aligned editable text box", () => {
  const blocks = [
    { id: "b1", text: "INVOICE SUMMARY", x: 0.34, y: 0.06, w: 0.32, h: 0.04, align: "center", fontStyle: "sans", fontSizePt: 18, confidence: 96 },
    { id: "b2", text: "Consulting Fee", x: 0.08, y: 0.16, w: 0.30, h: 0.03, align: "left", fontStyle: "sans", fontSizePt: 12, confidence: 94 },
    { id: "b3", text: "$120.00", x: 0.76, y: 0.16, w: 0.14, h: 0.03, align: "right", fontStyle: "sans", fontSizePt: 12, confidence: 95 },
  ];

  const single = combineBlocksIntoSingleBox(blocks);
  assert.equal(single.length, 1);
  assert.equal(single[0].id, "block-1");
  assert.equal(single[0].align, "left");
  assert.equal(single[0].fontStyle, "mono");
  assert.match(single[0].text, /^\s+INVOICE SUMMARY\n+Consulting Fee\s+\$120\.00$/);
});

test("combineBlocksIntoSingleBox keeps all lines of a tall multi-line handwritten block below separate header and date", () => {
  const noteBlocks = [
    { id: "b1", text: "Project Meeting Notes", x: 0.25, y: 0.07, w: 0.50, h: 0.04, align: "center", fontStyle: "handwritten", fontSizePt: 18, confidence: 93 },
    { id: "b2", text: "Dec 30, 2026", x: 0.72, y: 0.13, w: 0.20, h: 0.03, align: "right", fontStyle: "handwritten", fontSizePt: 12, confidence: 91 },
    {
      id: "b3",
      text: "1. Redesign web interface cleanly\n2. Keep text position aligned\n3. Support handwritten notes\n\nAction items for Friday:\n- Review layout export\n- Test text cleanup mode",
      x: 0.08,
      y: 0.23,
      w: 0.55,
      h: 0.40,
      align: "left",
      fontStyle: "handwritten",
      fontSizePt: 13,
      confidence: 91,
    },
    { id: "b4", text: "- Alex Morgan", x: 0.70, y: 0.85, w: 0.22, h: 0.03, align: "right", fontStyle: "handwritten", fontSizePt: 13, confidence: 90 },
  ];

  const single = combineBlocksIntoSingleBox(noteBlocks);
  assert.equal(single.length, 1);
  assert.equal(single[0].fontStyle, "handwritten");
  const text = single[0].text;
  assert.match(text, /Project Meeting Notes/);
  assert.doesNotMatch(text, /1\. Redesign web interface cleanly\s+Project Meeting Notes/);
  assert.ok(text.includes("1. Redesign web interface cleanly"));
  assert.ok(text.includes("2. Keep text position aligned"));
  assert.ok(text.includes("3. Support handwritten notes"));
  assert.ok(text.includes("Action items for Friday:"));
  assert.ok(text.includes("- Review layout export"));
  assert.ok(text.includes("- Test text cleanup mode"));
  assert.ok(text.includes("- Alex Morgan"));
});

test("mergeParagraphBlocks keeps short detached diagram labels separate instead of merging across wide horizontal offsets", () => {
  const labels = [
    { id: "b1", text: "Side A", x: 0.10, y: 0.21, w: 0.08, h: 0.025, align: "left", fontStyle: "sans", fontSizePt: 12 },
    { id: "b2", text: "Base c", x: 0.24, y: 0.33, w: 0.08, h: 0.025, align: "left", fontStyle: "sans", fontSizePt: 12 },
  ];

  const merged = mergeParagraphBlocks(labels);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].text, "Side A");
  assert.equal(merged[0].x, 0.10);
  assert.equal(merged[1].text, "Base c");
  assert.equal(merged[1].x, 0.24);
});



