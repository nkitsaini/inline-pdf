import { useRef, useState } from "react";
export function Signature({
  onClose,
  onApply,
}: {
  onClose: () => void;
  onApply: (blob: Blob) => void;
}) {
  const pad = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  return (
    <div
      className="ipe-modal"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div role="dialog" aria-label="Draw signature" aria-modal="true">
        <strong>Draw your signature</strong>
        <canvas
          ref={pad}
          width="880"
          height="320"
          style={{
            touchAction: "none",
            width: "100%",
            background: "#f3f5fa",
            cursor: "crosshair",
          }}
          onPointerDown={(e) => {
            const c = e.currentTarget;
            c.setPointerCapture(e.pointerId);
            const ctx = c.getContext("2d")!;
            ctx.beginPath();
            ctx.moveTo(
              (e.nativeEvent.offsetX * c.width) / c.clientWidth,
              (e.nativeEvent.offsetY * c.height) / c.clientHeight,
            );
          }}
          onPointerMove={(e) => {
            const c = e.currentTarget;
            if (!c.hasPointerCapture(e.pointerId)) return;
            const ctx = c.getContext("2d")!;
            ctx.lineWidth = 4;
            ctx.strokeStyle = "#152b50";
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.lineTo(
              (e.nativeEvent.offsetX * c.width) / c.clientWidth,
              (e.nativeEvent.offsetY * c.height) / c.clientHeight,
            );
            ctx.stroke();
            setDrawn(true);
          }}
        />
        <div className="ipe-row">
          <button type="button" autoFocus onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              const c = pad.current!;
              c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
              setDrawn(false);
            }}
          >
            Clear
          </button>
          <button
            type="button"
            className="ipe-primary"
            disabled={!drawn}
            onClick={() =>
              pad.current!.toBlob((b) => {
                if (b) onApply(b);
              })
            }
          >
            Insert signature
          </button>
        </div>
      </div>
    </div>
  );
}
