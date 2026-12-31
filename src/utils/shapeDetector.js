const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const VALID_SHAPE_TYPES = new Set([
  "line",
  "arrow",
  "rect",
  "circle",
  "ellipse",
  "triangle",
  "polygon",
  "polyline",
]);

export function clamp01(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const scaled = num > 1 && num <= 1000 ? num / 1000 : num;
  return Math.max(0, Math.min(1, scaled));
}

function normalizeColor(value, fallback = "#0f172a") {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (trimmed === "none" || trimmed === "transparent") return "none";
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function normalizePoints(rawPoints) {
  if (!Array.isArray(rawPoints)) return [];
  return rawPoints
    .map((pt) => {
      if (Array.isArray(pt) && pt.length >= 2) {
        return [clamp01(pt[0], 0.5), clamp01(pt[1], 0.5)];
      }
      if (pt && typeof pt === "object") {
        return [clamp01(pt.x, 0.5), clamp01(pt.y, 0.5)];
      }
      return null;
    })
    .filter(Boolean);
}

export function sanitizeDiagramShapes(rawShapes, { pageAspect = 1 } = {}) {
  if (!Array.isArray(rawShapes)) return [];
  const safeAspect = Math.max(0.35, Math.min(2.2, Number(pageAspect) || 1));

  return rawShapes
    .map((item, index) => {
      if (!item || typeof item !== "object") return null;
      const rawType = String(item.type || "").trim().toLowerCase();
      const type = rawType === "rectangle" || rawType === "square" ? "rect" : rawType;
      if (!VALID_SHAPE_TYPES.has(type)) return null;

      const id =
        typeof item.id === "string" && item.id.trim()
          ? item.id.trim()
          : `shape-${index + 1}`;
      const strokeWidth = Math.max(1, Math.min(6, Number(item.strokeWidth) || 2));
      const color = normalizeColor(item.color, "#0f172a");
      const fill = normalizeColor(item.fill, "none");
      const dashed = Boolean(item.dashed);

      if (type === "line" || type === "arrow") {
        let x1 = clamp01(item.x1, 0.1);
        let y1 = clamp01(item.y1, 0.1);
        let x2 = clamp01(item.x2, 0.4);
        let y2 = clamp01(item.y2, 0.1);

        const dx = Math.abs(x2 - x1);
        const dy = Math.abs(y2 - y1);
        if (dx < 0.008 && dy < 0.008) return null;
        // Snap nearly axis-aligned hand-drawn connectors without distorting angled lines.
        if (dx > 0.05 && dy < 0.008) {
          y2 = y1;
        } else if (dy > 0.05 && dx < 0.008) {
          x2 = x1;
        }

        return { id, type, x1, y1, x2, y2, strokeWidth, color, dashed };
      }

      if (type === "rect") {
        const x = clamp01(item.x, 0.1);
        const y = clamp01(item.y, 0.1);
        const w = Math.max(0.02, Math.min(1 - x, clamp01(item.w, 0.2)));
        const h = Math.max(0.02, Math.min(1 - y, clamp01(item.h, 0.12)));
        return { id, type, x, y, w, h, strokeWidth, color, fill, dashed };
      }

      if (type === "circle") {
        let r = clamp01(item.r, 0.08);
        if (r <= 0 && item.w) r = clamp01(item.w, 0.16) / 2;
        r = Math.max(0.012, Math.min(0.46, r));
        const ry = Math.min(0.46, r * safeAspect);
        const cx = Math.max(r, Math.min(1 - r, clamp01(item.cx, 0.5)));
        const cy = Math.max(ry, Math.min(1 - ry, clamp01(item.cy, 0.5)));
        return { id, type, cx, cy, r, strokeWidth, color, fill, dashed };
      }

      if (type === "ellipse") {
        let rx = clamp01(item.rx, 0.1);
        let ry = clamp01(item.ry, 0.07);
        rx = Math.max(0.015, Math.min(0.46, rx));
        ry = Math.max(0.015, Math.min(0.46, ry));
        const cx = Math.max(rx, Math.min(1 - rx, clamp01(item.cx, 0.5)));
        const cy = Math.max(ry, Math.min(1 - ry, clamp01(item.cy, 0.5)));
        return { id, type, cx, cy, rx, ry, strokeWidth, color, fill, dashed };
      }

      let points = normalizePoints(item.points);
      if (type === "triangle" && points.length < 3) {
        const x = clamp01(item.x, 0.2);
        const y = clamp01(item.y, 0.2);
        const w = Math.max(0.04, clamp01(item.w, 0.22));
        const h = Math.max(0.04, clamp01(item.h, 0.18));
        points = [
          [clamp01(x + w / 2), y],
          [x, clamp01(y + h)],
          [clamp01(x + w), clamp01(y + h)],
        ];
      }

      const minPts = type === "polyline" ? 2 : 3;
      if (points.length < minPts) return null;

      return {
        id,
        type,
        points: points.slice(0, 24),
        strokeWidth,
        color,
        ...(type !== "polyline" ? { fill } : {}),
        dashed,
      };
    })
    .filter(Boolean);
}

export function getShapeBounds(shape, pageAspect = 1) {
  const safeAspect = Math.max(0.35, Math.min(2.2, Number(pageAspect) || 1));
  if (!shape) return { x: 0, y: 0, w: 0.1, h: 0.1 };

  if (shape.type === "line" || shape.type === "arrow") {
    const minX = Math.min(shape.x1, shape.x2);
    const maxX = Math.max(shape.x1, shape.x2);
    const minY = Math.min(shape.y1, shape.y2);
    const maxY = Math.max(shape.y1, shape.y2);
    return {
      x: minX,
      y: minY,
      w: Math.max(0.025, maxX - minX),
      h: Math.max(0.025, maxY - minY),
    };
  }

  if (shape.type === "rect") {
    return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
  }

  if (shape.type === "circle") {
    const ry = shape.r * safeAspect;
    return {
      x: Math.max(0, shape.cx - shape.r),
      y: Math.max(0, shape.cy - ry),
      w: Math.min(1, shape.r * 2),
      h: Math.min(1, ry * 2),
    };
  }

  if (shape.type === "ellipse") {
    return {
      x: Math.max(0, shape.cx - shape.rx),
      y: Math.max(0, shape.cy - shape.ry),
      w: Math.min(1, shape.rx * 2),
      h: Math.min(1, shape.ry * 2),
    };
  }

  const pts = shape.points || [];
  if (!pts.length) return { x: 0, y: 0, w: 0.1, h: 0.1 };
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: minX,
    y: minY,
    w: Math.max(0.025, maxX - minX),
    h: Math.max(0.025, maxY - minY),
  };
}

export function translateShape(shape, dx, dy, pageAspect = 1) {
  const bounds = getShapeBounds(shape, pageAspect);
  const clampedDx = Math.max(-bounds.x, Math.min(1 - (bounds.x + bounds.w), dx));
  const clampedDy = Math.max(-bounds.y, Math.min(1 - (bounds.y + bounds.h), dy));

  if (shape.type === "line" || shape.type === "arrow") {
    return {
      ...shape,
      x1: clamp01(shape.x1 + clampedDx),
      y1: clamp01(shape.y1 + clampedDy),
      x2: clamp01(shape.x2 + clampedDx),
      y2: clamp01(shape.y2 + clampedDy),
    };
  }
  if (shape.type === "rect") {
    return {
      ...shape,
      x: clamp01(shape.x + clampedDx),
      y: clamp01(shape.y + clampedDy),
    };
  }
  if (shape.type === "circle" || shape.type === "ellipse") {
    return {
      ...shape,
      cx: clamp01(shape.cx + clampedDx),
      cy: clamp01(shape.cy + clampedDy),
    };
  }
  return {
    ...shape,
    points: (shape.points || []).map(([px, py]) => [
      clamp01(px + clampedDx),
      clamp01(py + clampedDy),
    ]),
  };
}

export function scaleShape(shape, factor) {
  const safeFactor = Math.max(0.5, Math.min(1.8, Number(factor) || 1));
  if (shape.type === "line" || shape.type === "arrow") {
    const mx = (shape.x1 + shape.x2) / 2;
    const my = (shape.y1 + shape.y2) / 2;
    return {
      ...shape,
      x1: clamp01(mx + (shape.x1 - mx) * safeFactor),
      y1: clamp01(my + (shape.y1 - my) * safeFactor),
      x2: clamp01(mx + (shape.x2 - mx) * safeFactor),
      y2: clamp01(my + (shape.y2 - my) * safeFactor),
    };
  }
  if (shape.type === "rect") {
    const cx = shape.x + shape.w / 2;
    const cy = shape.y + shape.h / 2;
    const w = Math.max(0.03, Math.min(0.92, shape.w * safeFactor));
    const h = Math.max(0.03, Math.min(0.92, shape.h * safeFactor));
    return {
      ...shape,
      x: Math.max(0, Math.min(1 - w, cx - w / 2)),
      y: Math.max(0, Math.min(1 - h, cy - h / 2)),
      w,
      h,
    };
  }
  if (shape.type === "circle") {
    const r = Math.max(0.02, Math.min(0.45, shape.r * safeFactor));
    return { ...shape, r };
  }
  if (shape.type === "ellipse") {
    const rx = Math.max(0.02, Math.min(0.45, shape.rx * safeFactor));
    const ry = Math.max(0.02, Math.min(0.45, shape.ry * safeFactor));
    return { ...shape, rx, ry };
  }
  const pts = shape.points || [];
  if (!pts.length) return shape;
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return {
    ...shape,
    points: pts.map(([px, py]) => [
      clamp01(cx + (px - cx) * safeFactor),
      clamp01(cy + (py - cy) * safeFactor),
    ]),
  };
}

export function createDefaultShape(type = "rect", index = 1) {
  const offset = ((index - 1) % 5) * 0.035;
  const id = `shape-${Date.now()}-${index}`;
  switch (type) {
    case "circle":
      return { id, type: "circle", cx: 0.25 + offset, cy: 0.25 + offset, r: 0.08, strokeWidth: 2, color: "#0f172a", fill: "none", dashed: false };
    case "triangle":
      return {
        id,
        type: "triangle",
        points: [
          [0.24 + offset, 0.16 + offset],
          [0.14 + offset, 0.32 + offset],
          [0.34 + offset, 0.32 + offset],
        ],
        strokeWidth: 2,
        color: "#0f172a",
        fill: "none",
        dashed: false,
      };
    case "line":
      return { id, type: "line", x1: 0.14 + offset, y1: 0.22 + offset, x2: 0.38 + offset, y2: 0.22 + offset, strokeWidth: 2, color: "#0f172a", dashed: false };
    case "arrow":
      return { id, type: "arrow", x1: 0.14 + offset, y1: 0.24 + offset, x2: 0.36 + offset, y2: 0.24 + offset, strokeWidth: 2, color: "#0f172a", dashed: false };
    default:
      return { id, type: "rect", x: 0.16 + offset, y: 0.18 + offset, w: 0.22, h: 0.12, strokeWidth: 2, color: "#0f172a", fill: "none", dashed: false };
  }
}

export function formatShapesSummary(shapes) {
  if (!Array.isArray(shapes) || !shapes.length) return "";
  const counts = {};
  for (const s of shapes) {
    counts[s.type] = (counts[s.type] || 0) + 1;
  }
  const summary = Object.entries(counts)
    .map(([type, count]) => `${count} ${type}${count > 1 ? "s" : ""}`)
    .join(", ");
  return `[Diagram shapes: ${summary}]`;
}

// ---------- Pixel-based Connected-Component Shape Recognizer (Local Fallback) ----------

function crossProduct(o, a, b) {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function computeConvexHull(points) {
  if (points.length <= 3) return points;
  const sorted = [...points].sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && crossProduct(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && crossProduct(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function polygonArea(pts) {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

function pointToSegmentDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function rdpOpen(pts, epsilon) {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let idx = 0;
  const start = pts[0];
  const end = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = pointToSegmentDist(pts[i], start, end);
    if (d > maxDist) {
      maxDist = d;
      idx = i;
    }
  }
  if (maxDist > epsilon) {
    const left = rdpOpen(pts.slice(0, idx + 1), epsilon);
    const right = rdpOpen(pts.slice(idx), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [start, end];
}

function simplifyClosedPolygon(hull, epsilon) {
  if (hull.length <= 3) return hull;
  // Find furthest pair to split closed hull reliably.
  let idxA = 0;
  let idxB = 0;
  let maxD = -1;
  for (let i = 0; i < hull.length; i++) {
    for (let j = i + 1; j < hull.length; j++) {
      const d = Math.hypot(hull[j][0] - hull[i][0], hull[j][1] - hull[i][1]);
      if (d > maxD) {
        maxD = d;
        idxA = i;
        idxB = j;
      }
    }
  }
  const chain1 = hull.slice(idxA, idxB + 1);
  const chain2 = hull.slice(idxB).concat(hull.slice(0, idxA + 1));
  const sim1 = rdpOpen(chain1, epsilon);
  const sim2 = rdpOpen(chain2, epsilon);
  const merged = sim1.slice(0, -1).concat(sim2.slice(0, -1));
  // Drop nearly-collinear vertices on closed polygon seam.
  if (merged.length <= 3) return merged;
  const cleaned = [];
  for (let i = 0; i < merged.length; i++) {
    const prev = merged[(i - 1 + merged.length) % merged.length];
    const curr = merged[i];
    const next = merged[(i + 1) % merged.length];
    if (pointToSegmentDist(curr, prev, next) > epsilon * 0.65) {
      cleaned.push(curr);
    }
  }
  return cleaned.length >= 3 ? cleaned : merged;
}

function mergeCloseVertices(pts, minDist) {
  if (pts.length <= 3) return pts;
  const out = [];
  for (const p of pts) {
    if (!out.length) {
      out.push(p);
      continue;
    }
    const last = out[out.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= minDist) {
      out.push(p);
    }
  }
  if (
    out.length > 3 &&
    Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < minDist
  ) {
    out.pop();
  }
  return out;
}

function classifyComponent(pixels, width, height) {
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  let sumX = 0;
  let sumY = 0;

  for (let i = 0; i < pixels.length; i += 2) {
    const x = pixels[i];
    const y = pixels[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    sumX += x;
    sumY += y;
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const count = pixels.length / 2;

  // Reject tiny specks or full-page borders.
  if (bw < Math.max(10, width * 0.028) && bh < Math.max(10, height * 0.028)) return null;
  if (bw > width * 0.94 && bh > height * 0.94) return null;
  if (count < 16) return null;

  const meanX = sumX / count;
  const meanY = sumY / count;

  // 1. PCA linear check (lines & arrows).
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < pixels.length; i += 2) {
    const dx = pixels[i] - meanX;
    const dy = pixels[i + 1] - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  sxx /= count;
  syy /= count;
  sxy /= count;

  const trace = sxx + syy;
  const det = sxx * syy - sxy * sxy;
  const disc = Math.sqrt(Math.max(0, (trace * trace) / 4 - det));
  const lambda1 = trace / 2 + disc;
  const lambda2 = Math.max(0, trace / 2 - disc);

  if (lambda1 > 0) {
    const angle = Math.abs(sxy) > 1e-6 ? Math.atan2(lambda1 - sxx, sxy) : sxx >= syy ? 0 : Math.PI / 2;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const vx = -uy;
    const vy = ux;

    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    let sumV2 = 0;

    for (let i = 0; i < pixels.length; i += 2) {
      const dx = pixels[i] - meanX;
      const dy = pixels[i + 1] - meanY;
      const u = dx * ux + dy * uy;
      const v = dx * vx + dy * vy;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
      sumV2 += v * v;
    }

    const spanAlong = maxU - minU + 1;
    const spanPerp = maxV - minV + 1;
    const rmsPerp = Math.sqrt(sumV2 / count);

    if (
      spanAlong >= Math.max(16, Math.min(width, height) * 0.04) &&
      rmsPerp <= Math.max(2.8, spanAlong * 0.055) &&
      spanPerp <= Math.max(18, spanAlong * 0.25)
    ) {
      // Check asymmetric flare at ends for arrowheads.
      const tipBand = Math.max(4, spanAlong * 0.16);
      let headMinV = Infinity;
      let headMaxV = -Infinity;
      let tailMinV = Infinity;
      let tailMaxV = -Infinity;
      let midMinV = Infinity;
      let midMaxV = -Infinity;

      for (let i = 0; i < pixels.length; i += 2) {
        const dx = pixels[i] - meanX;
        const dy = pixels[i + 1] - meanY;
        const u = dx * ux + dy * uy;
        const v = dx * vx + dy * vy;
        if (u <= minU + tipBand) {
          if (v < tailMinV) tailMinV = v;
          if (v > tailMaxV) tailMaxV = v;
        } else if (u >= maxU - tipBand) {
          if (v < headMinV) headMinV = v;
          if (v > headMaxV) headMaxV = v;
        } else if (u >= minU + spanAlong * 0.3 && u <= maxU - spanAlong * 0.3) {
          if (v < midMinV) midMinV = v;
          if (v > midMaxV) midMaxV = v;
        }
      }

      const tailSpan = Number.isFinite(tailMinV) ? tailMaxV - tailMinV + 1 : 0;
      const headSpan = Number.isFinite(headMinV) ? headMaxV - headMinV + 1 : 0;
      const midSpan = Number.isFinite(midMinV) ? Math.max(1, midMaxV - midMinV + 1) : 2;

      const xTail = (meanX + minU * ux) / width;
      const yTail = (meanY + minU * uy) / height;
      const xHead = (meanX + maxU * ux) / width;
      const yHead = (meanY + maxU * uy) / height;

      if (headSpan >= Math.max(6, midSpan * 1.9) && tailSpan <= headSpan * 0.68) {
        return { type: "arrow", x1: xTail, y1: yTail, x2: xHead, y2: yHead };
      }
      if (tailSpan >= Math.max(6, midSpan * 1.9) && headSpan <= tailSpan * 0.68) {
        return { type: "arrow", x1: xHead, y1: yHead, x2: xTail, y2: yTail };
      }

      if (lambda2 / Math.max(1, lambda1) < 0.04) {
        return { type: "line", x1: xTail, y1: yTail, x2: xHead, y2: yHead };
      }
    }
  }

  // Require minimum 2D extent for closed shapes.
  if (bw < 12 || bh < 12) return null;

  // 2. Collect outer rim points via horizontal & vertical extreme scans for hull + radial test.
  const rowMin = new Int32Array(bh).fill(width);
  const rowMax = new Int32Array(bh).fill(-1);
  const colMin = new Int32Array(bw).fill(height);
  const colMax = new Int32Array(bw).fill(-1);

  for (let i = 0; i < pixels.length; i += 2) {
    const x = pixels[i];
    const y = pixels[i + 1];
    const ry = y - minY;
    const rx = x - minX;
    if (x < rowMin[ry]) rowMin[ry] = x;
    if (x > rowMax[ry]) rowMax[ry] = x;
    if (y < colMin[rx]) colMin[rx] = y;
    if (y > colMax[rx]) colMax[rx] = y;
  }

  const rimPoints = [];
  for (let ry = 0; ry < bh; ry++) {
    if (rowMax[ry] >= 0) {
      rimPoints.push([rowMin[ry], minY + ry]);
      if (rowMax[ry] !== rowMin[ry]) rimPoints.push([rowMax[ry], minY + ry]);
    }
  }
  for (let rx = 0; rx < bw; rx++) {
    if (colMax[rx] >= 0) {
      rimPoints.push([minX + rx, colMin[rx]]);
      if (colMax[rx] !== colMin[rx]) rimPoints.push([minX + rx, colMax[rx]]);
    }
  }

  const hull = computeConvexHull(rimPoints);
  if (hull.length < 3) return null;

  const hArea = polygonArea(hull);
  const bboxArea = bw * bh;
  const extent = hArea / Math.max(1, bboxArea);

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const halfW = Math.max(1, bw / 2);
  const halfH = Math.max(1, bh / 2);

  // Measure radial distance variance to detect circles and ellipses reliably.
  let sumR = 0;
  let sumR2 = 0;
  for (const [px, py] of rimPoints) {
    const rNorm = Math.hypot((px - cx) / halfW, (py - cy) / halfH);
    sumR += rNorm;
    sumR2 += rNorm * rNorm;
  }
  const meanR = sumR / Math.max(1, rimPoints.length);
  const stdR = Math.sqrt(Math.max(0, sumR2 / Math.max(1, rimPoints.length) - meanR * meanR));
  const radialCV = stdR / Math.max(1e-6, meanR);
  const ellipseRatio = hArea / Math.max(1, Math.PI * halfW * halfH);
  const aspectDelta = Math.abs(bw - bh) / Math.max(bw, bh);

  if (radialCV < 0.088 && ellipseRatio >= 0.84 && ellipseRatio <= 1.12) {
    if (aspectDelta <= 0.2) {
      return {
        type: "circle",
        cx: cx / width,
        cy: cy / height,
        r: ((bw + bh) / 4) / width,
      };
    }
    return {
      type: "ellipse",
      cx: cx / width,
      cy: cy / height,
      rx: halfW / width,
      ry: halfH / height,
    };
  }

  // 3. Simplify convex hull with Ramer-Douglas-Peucker to recover triangle / rect / polygon vertices.
  const diag = Math.hypot(bw, bh);
  let simplified = simplifyClosedPolygon(hull, Math.max(3, diag * 0.068));
  simplified = mergeCloseVertices(simplified, Math.max(6, diag * 0.14));

  if (simplified.length === 3) {
    return {
      type: "triangle",
      points: simplified.map(([px, py]) => [px / width, py / height]),
    };
  }

  if (simplified.length === 4 || (extent >= 0.86 && simplified.length >= 4 && simplified.length <= 6)) {
    // Check if axis-aligned rectangle vs rotated quad / diamond.
    if (extent >= 0.85) {
      return {
        type: "rect",
        x: minX / width,
        y: minY / height,
        w: bw / width,
        h: bh / height,
      };
    }
    if (simplified.length === 4) {
      return {
        type: "polygon",
        points: simplified.map(([px, py]) => [px / width, py / height]),
      };
    }
  }

  if (simplified.length >= 3 && simplified.length <= 10) {
    return {
      type: "polygon",
      points: simplified.map(([px, py]) => [px / width, py / height]),
    };
  }

  return null;
}

export function detectShapesFromImageData(
  imageData,
  { excludeBoxes = [], pageAspect = 1 } = {}
) {
  if (!imageData?.data || !imageData.width || !imageData.height) return [];

  const { data, width, height } = imageData;
  const n = width * height;
  const gray = new Uint8Array(n);
  const histogram = new Uint32Array(256);
  let minGray = 255;

  for (let i = 0; i < n; i++) {
    const idx = i * 4;
    const g = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
    gray[i] = g;
    histogram[g]++;
    if (g < minGray) minGray = g;
  }

  // Estimate paper background luminance (75th percentile) to suppress faint ruled notebook lines cleanly.
  let accum = 0;
  let bgGray = 245;
  const targetRank = Math.floor(n * 0.75);
  for (let t = 0; t < 256; t++) {
    accum += histogram[t];
    if (accum >= targetRank) {
      bgGray = t;
      break;
    }
  }

  const threshold = Math.max(70, Math.min(182, bgGray - Math.max(46, Math.round((bgGray - minGray) * 0.34))));
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (gray[i] < threshold) mask[i] = 1;
  }

  // Mask out recognized text word boxes so characters aren't mistaken for shapes.
  for (const box of excludeBoxes || []) {
    if (!box) continue;
    const bw = clamp01(box.w, 0);
    const bh = clamp01(box.h, 0);
    if (bw <= 0 || bh <= 0 || (bw > 0.7 && bh > 0.3)) continue;
    const padX = Math.max(2, Math.round(width * 0.004));
    const padY = Math.max(2, Math.round(height * 0.004));
    const x0 = Math.max(0, Math.floor(clamp01(box.x, 0) * width) - padX);
    const y0 = Math.max(0, Math.floor(clamp01(box.y, 0) * height) - padY);
    const x1 = Math.min(width - 1, Math.ceil((clamp01(box.x, 0) + bw) * width) + padX);
    const y1 = Math.min(height - 1, Math.ceil((clamp01(box.y, 0) + bh) * height) + padY);
    for (let y = y0; y <= y1; y++) {
      const rowOffset = y * width;
      for (let x = x0; x <= x1; x++) {
        mask[rowOffset + x] = 0;
      }
    }
  }

  // 8-connected components traversal using typed stacks.
  const visited = new Uint8Array(n);
  const stack = new Int32Array(n);
  const rawShapes = [];

  for (let startIdx = 0; startIdx < n; startIdx++) {
    if (!mask[startIdx] || visited[startIdx]) continue;
    let sp = 0;
    stack[sp++] = startIdx;
    visited[startIdx] = 1;
    const pixels = [];

    while (sp > 0) {
      const curr = stack[--sp];
      const cx = curr % width;
      const cy = (curr - cx) / width;
      pixels.push(cx, cy);

      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= height) continue;
        const rowOff = ny * width;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= width) continue;
          const nIdx = rowOff + nx;
          if (mask[nIdx] && !visited[nIdx]) {
            visited[nIdx] = 1;
            stack[sp++] = nIdx;
          }
        }
      }
    }

    const detected = classifyComponent(pixels, width, height);
    if (detected) {
      rawShapes.push(detected);
    }
  }

  return sanitizeDiagramShapes(rawShapes, { pageAspect }).slice(0, 60);
}

export function detectShapesFromImageElement(
  image,
  { excludeBoxes = [], maxDim = 520 } = {}
) {
  if (!image || typeof document === "undefined") return [];
  const naturalW = image.width || 1000;
  const naturalH = image.height || 1000;
  const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
  const w = Math.max(1, Math.round(naturalW * scale));
  const h = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(image, 0, 0, w, h);

  const imageData = ctx.getImageData(0, 0, w, h);
  return detectShapesFromImageData(imageData, {
    excludeBoxes,
    pageAspect: naturalW / Math.max(1, naturalH),
  });
}
