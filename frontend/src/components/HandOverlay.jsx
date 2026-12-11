// ─────────────────────────────────────────────────────────────
// components/HandOverlay.jsx — canvas renderer over the webcam
// Draws the COMPLETE MediaPipe visualization per frame:
//   • official skeleton (HAND_CONNECTIONS lines)
//   • 21 landmark points (wrist drawn slightly larger)
//   • tight bounding box per hand
//   • hand label chip: handedness · gesture · confidence%
//   • mirror-aware (scale(-1,1) canvas + swapped handedness)
// Parent calls `draw(hands)` every animation frame — no React
// state in the hot loop; the canvas is fully imperative here.
// ─────────────────────────────────────────────────────────────
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { HAND_CONNECTIONS, HAND_COLORS } from '../lib/handTopology.js';

const HandOverlay = forwardRef(function HandOverlay(
  { mirror, className = '', sourceWidth = 640, sourceHeight = 480 },
  ref,
) {
  const canvasRef = useRef(null);
  const boxRef = useRef(null); // sized to the visible video area
  const mirrorRef = useRef(mirror);
  useEffect(() => { mirrorRef.current = mirror; }, [mirror]);

  // Keep the canvas at the parent's display size × devicePixelRatio. The
  // video uses object-cover, so this must also be recalculated when the
  // responsive panel changes size.
  useEffect(() => {
    const canvas = canvasRef.current;
    const box = boxRef.current;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(box.clientWidth * dpr));
      canvas.height = Math.max(1, Math.round(box.clientHeight * dpr));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(box);
    window.addEventListener('resize', resize);
    return () => { observer.disconnect(); window.removeEventListener('resize', resize); };
  }, []);

  useImperativeHandle(ref, () => ({
    // hands: [{ landmarks:[{x,y,z}], handedness, score, gesture, confidence, bbox }]
    draw(hands) {
      const canvas = canvasRef.current;
      const box = boxRef.current;
      const ctx = canvas.getContext('2d');
      const w = box.clientWidth;
      const h = box.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      if (!w || !h) return;

      // Match CSS object-fit: cover. MediaPipe coordinates are relative to
      // the source video; map them through the same crop before drawing.
      const sourceAspect = sourceWidth / sourceHeight;
      const boxAspect = w / h;
      const scale = boxAspect > sourceAspect ? w / sourceWidth : h / sourceHeight;
      const renderedWidth = sourceWidth * scale;
      const renderedHeight = sourceHeight * scale;
      const offsetX = (w - renderedWidth) / 2;
      const offsetY = (h - renderedHeight) / 2;
      const mapPoint = (point) => ({ x: offsetX + point.x * renderedWidth, y: offsetY + point.y * renderedHeight });
      const mapBox = (bbox) => {
        const topLeft = mapPoint({ x: bbox.x, y: bbox.y });
        return { x: topLeft.x, y: topLeft.y, w: bbox.w * renderedWidth, h: bbox.h * renderedHeight };
      };

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      // Smoothly fade the overlay in/out as tracking is gained/lost (PRD #13).
      canvas.style.opacity = hands.length > 0 ? '1' : '0';
      if (mirrorRef.current) {
        // mirrored canvas: landmark x maps to (w − x·w)
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }

      const labelRects = [];
      const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
      hands.forEach((hand, i) => {
        const color = HAND_COLORS[i % HAND_COLORS.length];
        const lms = hand.landmarks;
        const mapped = lms.map(mapPoint);

        // ── skeleton (official connections) ──
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        for (const [a, b] of HAND_CONNECTIONS) {
          ctx.beginPath();
          ctx.moveTo(mapped[a].x, mapped[a].y);
          ctx.lineTo(mapped[b].x, mapped[b].y);
          ctx.strokeStyle = color;
          ctx.globalAlpha = 0.85;
          ctx.stroke();
        }

        // ── 21 landmark points (0 = wrist, slightly bigger) ──
        ctx.globalAlpha = 1;
        lms.forEach((p, k) => {
          ctx.beginPath();
          ctx.arc(mapped[k].x, mapped[k].y, k === 0 ? 4.5 : 3, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        });

        // ── bounding box ──
        const { x, y, w: bw, h: bh } = mapBox(hand.bbox);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = 0.9;
        ctx.strokeRect(x, y, bw, bh);

        // ── label chip: draw in unflipped screen coordinates so text is readable ──
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const shown =
          mirrorRef.current && (hand.name === 'Left' || hand.name === 'Right')
            ? hand.name === 'Left' ? 'Right' : 'Left'
            : hand.name;
        const label = `${shown} · ${hand.gesture}  ${(hand.confidence * 100).toFixed(0)}%`;
        ctx.font = '600 11px ui-monospace, monospace';
        const pad = 8;
        const tw = ctx.measureText(label).width;
        const chipH = 20;
        const chipW = tw + pad * 2;
        const boxLeft = mirrorRef.current ? w - x - bw : x;
        const chipX = Math.min(Math.max(boxLeft, 6), Math.max(6, w - chipW - 6));
        let chipY = Math.max(y - chipH - pad, 6);
        while (labelRects.some((rect) => overlaps({ x: chipX, y: chipY, w: chipW, h: chipH }, rect)) && chipY + chipH + 6 < h) {
          chipY += chipH + 6;
        }
        labelRects.push({ x: chipX, y: chipY, w: chipW, h: chipH });

        ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(chipX, chipY, chipW, chipH, 6);
        } else {
          const r = 6;
          ctx.moveTo(chipX + r, chipY);
          ctx.arcTo(chipX + chipW, chipY, chipX + chipW, chipY + chipH, r);
          ctx.arcTo(chipX + chipW, chipY + chipH, chipX, chipY + chipH, r);
          ctx.arcTo(chipX, chipY + chipH, chipX, chipY, r);
          ctx.arcTo(chipX, chipY, chipX + chipW, chipY, r);
          ctx.closePath();
        }
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#E2E8F0';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, chipX + pad, chipY + chipH / 2);
        ctx.restore();
      });

      ctx.setTransform(1, 0, 0, 1, 0, 0);
    },
  }));

  return (
    <div ref={boxRef} className={`absolute inset-0 pointer-events-none ${className}`}>
      <canvas ref={canvasRef} className="h-full w-full block transition-opacity duration-300" />
    </div>
  );
});

export default HandOverlay;
