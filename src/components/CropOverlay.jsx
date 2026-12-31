import React, { useRef, useState } from "react";
import { Check, Crop, X } from "lucide-react";

export default function CropOverlay({ imageUrl, onCancel, onApply }) {
  const imgRef = useRef(null);
  const [imgRect, setImgRect] = useState({ w: 0, h: 0 });
  const [rect, setRect] = useState(null);
  const [drag, setDrag] = useState(null);

  const handleImgLoad = () => {
    if (!imgRef.current) return;
    const w = imgRef.current.clientWidth;
    const h = imgRef.current.clientHeight;
    setImgRect({ w, h });
    const boxW = w * 0.82;
    const boxH = h * 0.65;
    setRect({
      x: (w - boxW) / 2,
      y: (h - boxH) / 2,
      w: boxW,
      h: boxH,
    });
  };

  const getPos = (e) => {
    const bounds = imgRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: Math.max(0, Math.min(bounds.width, clientX - bounds.left)),
      y: Math.max(0, Math.min(bounds.height, clientY - bounds.top)),
    };
  };

  const onStart = (e) => {
    e.preventDefault();
    const p = getPos(e);
    setDrag({ startX: p.x, startY: p.y });
    setRect({ x: p.x, y: p.y, w: 0, h: 0 });
  };

  const onMove = (e) => {
    if (!drag) return;
    const p = getPos(e);
    setRect({
      x: Math.min(drag.startX, p.x),
      y: Math.min(drag.startY, p.y),
      w: Math.abs(p.x - drag.startX),
      h: Math.abs(p.y - drag.startY),
    });
  };

  const onEnd = () => setDrag(null);

  const handleApply = () => {
    if (!rect || rect.w < 8 || rect.h < 8 || !imgRect.w || !imgRect.h) {
      onCancel();
      return;
    }
    onApply({
      x: rect.x / imgRect.w,
      y: rect.y / imgRect.h,
      w: rect.w / imgRect.w,
      h: rect.h / imgRect.h,
    });
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Crop document region">
      <div className="modal-card">
        <div className="panel-header">
          <div className="panel-title-group">
            <Crop size={18} />
            <h2 className="panel-title">Crop Document Region</h2>
          </div>
          <button type="button" className="btn btn-icon" onClick={onCancel} aria-label="Close crop dialog">
            <X size={16} />
          </button>
        </div>

        <div className="crop-stage">
          <div
            style={{ position: "relative", cursor: "crosshair" }}
            onMouseDown={onStart}
            onMouseMove={onMove}
            onMouseUp={onEnd}
            onMouseLeave={onEnd}
            onTouchStart={onStart}
            onTouchMove={onMove}
            onTouchEnd={onEnd}
          >
            <img
              ref={imgRef}
              src={imageUrl}
              alt="Document crop preview"
              onLoad={handleImgLoad}
              draggable={false}
              style={{
                display: "block",
                maxWidth: "100%",
                maxHeight: "66vh",
                pointerEvents: "none",
              }}
            />
            {rect && (
              <div
                style={{
                  position: "absolute",
                  left: rect.x,
                  top: rect.y,
                  width: rect.w,
                  height: rect.h,
                  border: "2px solid #1d4ed8",
                  boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.45)",
                  pointerEvents: "none",
                }}
              />
            )}
          </div>
        </div>

        <div className="panel-header" style={{ borderTop: "1px solid var(--border-hairline)", borderBottom: "none" }}>
          <span style={{ fontSize: "0.8rem", color: "var(--ink-muted)" }}>
            Drag across the area you want to extract.
          </span>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button type="button" className="btn btn-sm" onClick={onCancel}>
              Cancel
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={handleApply}>
              <Check size={14} />
              Apply Crop
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
