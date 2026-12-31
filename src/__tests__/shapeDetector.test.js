import test from "node:test";
import assert from "node:assert/strict";
import {
  createDefaultShape,
  detectShapesFromImageData,
  formatShapesSummary,
  getShapeBounds,
  sanitizeDiagramShapes,
  scaleShape,
  translateShape,
} from "../utils/shapeDetector.js";
import { buildPdfDocument } from "../utils/exportDocument.js";

function createCanvasBuffer(width, height, bg = [255, 255, 255]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    data[idx] = bg[0];
    data[idx + 1] = bg[1];
    data[idx + 2] = bg[2];
    data[idx + 3] = 255;
  }
  return { width, height, data };
}

function setInkPixel(buf, x, y, rgb = [15, 23, 42]) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= buf.width || iy < 0 || iy >= buf.height) return;
  const idx = (iy * buf.width + ix) * 4;
  buf.data[idx] = rgb[0];
  buf.data[idx + 1] = rgb[1];
  buf.data[idx + 2] = rgb[2];
}

function drawThickSegment(buf, x1, y1, x2, y2, thickness = 3, rgb = [15, 23, 42]) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 2));
  const half = Math.floor(thickness / 2);
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t;
    for (let dy = -half; dy <= half; dy++) {
      for (let dx = -half; dx <= half; dx++) {
        setInkPixel(buf, x + dx, y + dy, rgb);
      }
    }
  }
}

function drawCircleStroke(buf, cx, cy, r, thickness = 3, rgb = [15, 23, 42]) {
  const steps = Math.max(180, Math.round(r * 12));
  const half = Math.floor(thickness / 2);
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const x = cx + r * Math.cos(theta);
    const y = cy + r * Math.sin(theta);
    for (let dy = -half; dy <= half; dy++) {
      for (let dx = -half; dx <= half; dx++) {
        setInkPixel(buf, x + dx, y + dy, rgb);
      }
    }
  }
}

function drawRectStroke(buf, x, y, w, h, thickness = 3) {
  drawThickSegment(buf, x, y, x + w, y, thickness);
  drawThickSegment(buf, x + w, y, x + w, y + h, thickness);
  drawThickSegment(buf, x + w, y + h, x, y + h, thickness);
  drawThickSegment(buf, x, y + h, x, y, thickness);
}

test("detectShapesFromImageData recognizes triangle, circle, rect, arrow, and line while ignoring faint ruled paper lines and masked text", () => {
  const buf = createCanvasBuffer(360, 460, [252, 249, 242]);

  // Draw faint blue notebook ruled lines across paper (should be ignored).
  for (let y = 40; y < 440; y += 28) {
    drawThickSegment(buf, 16, y, 344, y, 1, [215, 226, 239]);
  }

  // 1. Triangle in top-left
  drawThickSegment(buf, 88, 52, 42, 134, 3);
  drawThickSegment(buf, 42, 134, 146, 134, 3);
  drawThickSegment(buf, 146, 134, 88, 52, 3);

  // 2. Circle in top-right (with fake label pixels masked out in the center)
  drawCircleStroke(buf, 260, 95, 42, 3);
  drawThickSegment(buf, 250, 90, 270, 100, 3);

  // 3. Rectangle middle-left
  drawRectStroke(buf, 40, 200, 100, 56, 3);

  // 4. Right-pointing arrow middle-right
  drawThickSegment(buf, 185, 228, 295, 228, 3);
  drawThickSegment(buf, 295, 228, 279, 218, 3);
  drawThickSegment(buf, 295, 228, 279, 238, 3);
  drawThickSegment(buf, 279, 218, 279, 238, 3);

  // 5. Horizontal divider line near bottom
  drawThickSegment(buf, 40, 360, 320, 360, 3);

  const excludeBoxes = [
    // Mask text label inside circle so it does not split or confuse the ring
    { x: 244 / 360, y: 82 / 460, w: 32 / 360, h: 24 / 460 },
  ];

  const shapes = detectShapesFromImageData(buf, {
    excludeBoxes,
    pageAspect: 360 / 460,
  });

  const types = new Set(shapes.map((s) => s.type));
  assert.ok(types.has("triangle"), `Expected triangle, found: ${[...types]}`);
  assert.ok(types.has("circle"), `Expected circle, found: ${[...types]}`);
  assert.ok(types.has("rect"), `Expected rect, found: ${[...types]}`);
  assert.ok(types.has("arrow"), `Expected arrow, found: ${[...types]}`);
  assert.ok(types.has("line"), `Expected line, found: ${[...types]}`);

  const circle = shapes.find((s) => s.type === "circle");
  assert.ok(Math.abs(circle.cx - 260 / 360) < 0.03);
  assert.ok(Math.abs(circle.cy - 95 / 460) < 0.03);
  assert.ok(Math.abs(circle.r - 42 / 360) < 0.03);

  const tri = shapes.find((s) => s.type === "triangle");
  assert.equal(tri.points.length, 3);

  const arrow = shapes.find((s) => s.type === "arrow");
  assert.ok(arrow.x2 > arrow.x1, "Arrow should point right toward flared head");
});

test("sanitizeDiagramShapes normalizes 0..1000 values, snaps tiny axis tilt, and drops invalid geometries", () => {
  const clean = sanitizeDiagramShapes(
    [
      { type: "circle", cx: 500, cy: 300, r: 80, strokeWidth: 3 },
      { type: "rectangle", x: 100, y: 400, w: 200, h: 100 },
      { type: "line", x1: 0.1, y1: 0.5, x2: 0.6, y2: 0.503 },
      { type: "triangle", x: 0.2, y: 0.2, w: 0.2, h: 0.15 },
      { type: "unknown-shape", x: 0.1, y: 0.1 },
    ],
    { pageAspect: 0.78 }
  );

  assert.equal(clean.length, 4);
  assert.equal(clean[0].type, "circle");
  assert.equal(clean[0].cx, 0.5);
  assert.equal(clean[0].r, 0.08);
  assert.equal(clean[1].type, "rect");
  assert.equal(clean[1].x, 0.1);
  assert.equal(clean[2].y1, clean[2].y2);
  assert.equal(clean[3].points.length, 3);
});

test("translateShape, scaleShape, getShapeBounds, and PDF export handle all simple shape types cleanly", () => {
  const rect = createDefaultShape("rect", 1);
  const moved = translateShape(rect, 0.12, 0.08, 0.78);
  assert.ok(moved.x > rect.x);
  assert.ok(moved.y > rect.y);

  const circle = createDefaultShape("circle", 1);
  const grown = scaleShape(circle, 1.25);
  assert.ok(grown.r > circle.r);
  const bounds = getShapeBounds(circle, 0.78);
  assert.ok(Math.abs(bounds.h - bounds.w * 0.78) < 1e-6);

  const shapes = [
    createDefaultShape("line", 1),
    { ...createDefaultShape("arrow", 2), dashed: true },
    { ...createDefaultShape("rect", 3), fill: "#eff6ff" },
    createDefaultShape("circle", 4),
    { type: "ellipse", cx: 0.5, cy: 0.5, rx: 0.12, ry: 0.07, strokeWidth: 2, color: "#0f172a", fill: "none" },
    createDefaultShape("triangle", 5),
    { type: "polygon", points: [[0.5, 0.6], [0.6, 0.68], [0.5, 0.76], [0.4, 0.68]], strokeWidth: 2, color: "#0f172a", fill: "none" },
    { type: "polyline", points: [[0.1, 0.85], [0.25, 0.82], [0.4, 0.88]], strokeWidth: 2, color: "#0f172a" },
  ];

  assert.match(formatShapesSummary(shapes), /Diagram shapes:/);

  const doc = buildPdfDocument({
    blocks: [{ id: "b1", text: "Geometry Diagram", x: 0.2, y: 0.05, w: 0.6, h: 0.04, align: "center", fontStyle: "sans", fontSizePt: 16 }],
    shapes,
    pageAspect: 1000 / 1280,
    title: "Diagram PDF Test",
  });
  const bytes = doc.output("arraybuffer");
  assert.ok(bytes.byteLength > 1000);
});
