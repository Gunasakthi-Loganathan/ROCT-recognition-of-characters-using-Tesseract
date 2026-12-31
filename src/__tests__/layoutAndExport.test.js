import test from "node:test";
import assert from "node:assert/strict";
import {
  blocksFromPlainText,
  blocksToAlignedText,
  inferBlockAlignment,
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
