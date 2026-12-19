import { Move } from "lucide-react";
import type { Item } from "./engine.js";
import { clamp, measure } from "./helpers.js";
import { layoutTable } from "./Tables.js";

export function transform(
  r: Item,
  handle: string,
  dx: number,
  dy: number,
  width: number,
  height: number,
  font: string,
): Item {
  if (handle === "move")
    return {
      ...r,
      x: clamp(r.x + dx, width - r.width),
      y: clamp(r.y + dy, height - r.height),
    };
  const left = handle.includes("w"),
    top = handle.includes("n");
  const maxW = left ? r.x + r.width : width - r.x,
    maxH = top ? r.y + r.height : height - r.y;
  let w = clamp(
    r.width + (left ? -dx : dx),
    maxW,
    Math.min(maxW, r.kind === "table" ? r.cells[0].length * 28 : 10),
  );
  let h = clamp(r.height + (top ? -dy : dy), maxH, Math.min(maxH, 8));
  let next = r;
  if (r.kind === "image" || r.kind === "embedded") {
    const scale = Math.min(
      maxW / r.width,
      maxH / r.height,
      Math.abs(dy) > Math.abs(dx) ? h / r.height : w / r.width,
    );
    w = r.width * scale;
    h = r.height * scale;
  } else if (r.kind === "text") {
    next = measure({ ...r, width: w, wrapWidth: w }, font);
    h = next.height;
  } else if (r.kind === "table") {
    next = layoutTable({ ...r, width: w, minHeight: h });
    h = next.height;
  } else if (r.kind === "pen" && r.points) {
    next = {
      ...r,
      points: r.points.map((p) => ({
        x: (p.x * w) / r.width,
        y: (p.y * h) / r.height,
      })),
    };
  }
  if (h > maxH) return r;
  return {
    ...next,
    width: w,
    height: h,
    x: left ? r.x + r.width - w : r.x,
    y: top ? r.y + r.height - h : r.y,
  };
}

export function Handles({ item, scale }: { item: Item; scale: number }) {
  const handles =
    item.kind === "text"
      ? ["w", "e"]
      : item.kind === "note"
        ? []
        : ["nw", "ne", "se", "sw"];
  return (
    <div
      className="ipe-frame"
      data-id={item.id}
      style={{
        left: item.x * scale,
        top: item.y * scale,
        width: item.width * scale,
        height: item.height * scale,
      }}
    >
      <span
        title="Drag to move"
        data-handle="move"
        style={{ top: item.y * scale < 30 ? 0 : undefined }}
      >
        <Move size={14} />
      </span>
      {handles.map((h) => (
        <span
          key={h}
          title="Drag to resize"
          data-handle={h}
          style={{
            left: h.includes("w") ? 0 : "100%",
            top: h.includes("n") ? 0 : h.includes("s") ? "100%" : "50%",
            cursor: h + "-resize",
          }}
        />
      ))}
    </div>
  );
}
