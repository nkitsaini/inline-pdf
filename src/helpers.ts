import { wrapLines } from "./layout.js";
import type { Box, Change, Edits, Item, Point, TextRun } from "./engine.js";

export type Snapshot = {
  redactionPage?: number;
  bytes: Uint8Array;
  edits: Edits;
};
export const clamp = (v: number, max: number, min = 0) =>
  Math.max(min, Math.min(max, v));
export function bounds(points: Point[]): Box {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity;
  for (const p of points) {
    x = Math.min(x, p.x);
    y = Math.min(y, p.y);
    r = Math.max(r, p.x);
    b = Math.max(b, p.y);
  }
  return { x, y, width: Math.max(1, r - x), height: Math.max(1, b - y) };
}
export const id = () => Math.random().toString(36).slice(2);
export function changed(
  state: Snapshot,
  index: number,
  item: Item,
  remove = false,
): Snapshot {
  const sources = item.kind === "text" ? item.sources : undefined;
  const ids = new Set(sources?.map((s) => s.id) ?? [item.id]);
  const list = (state.edits[index] ?? []).filter((r) => !ids.has(r.id));
  if (sources && item.kind === "text") {
    for (const source of sources) {
      if (source.id !== item.id && source.original !== undefined)
        list.push({ kind: "delete", original: source.original, id: source.id });
    }
    const { sources: _, ...single } = item;
    item = single;
  }
  if (!remove) list.push(item);
  else if (
    (item.kind === "text" || item.kind === "embedded") &&
    item.original !== undefined
  )
    list.push({ kind: "delete", original: item.original, id: item.id });
  else if ("annotation" in item && item.annotation !== undefined)
    list.push({ kind: "delete", annotation: item.annotation, id: item.id });
  return { ...state, edits: { ...state.edits, [index]: list } };
}
export function items(original: Item[], changes: Change[]): Item[] {
  const ids = new Set(changes.map((c) => c.id));
  return [
    ...original.filter((r) => !ids.has(r.id)),
    ...changes.filter((c): c is Item => c.kind !== "delete"),
  ];
}
export function family(t: TextRun, custom: string) {
  if (t.font === "Custom") return t.typeface?.css ?? custom;
  return t.font === "Helvetica"
    ? "Arial, sans-serif"
    : t.font === "Times"
      ? '"Times New Roman",serif'
      : '"Courier New", monospace';
}
export function measure(t: TextRun, custom: string) {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = [
    t.italic ? "italic" : "normal",
    t.bold ? "bold" : "normal",
    t.size + "px",
    family(t, custom),
  ].join(" ");
  const lines = t.wrapWidth
    ? wrapLines(t.text, t.wrapWidth, (s) => ctx.measureText(s).width)
    : t.text.split("\n");
  const width = lines.reduce(
    (w, l) => Math.max(w, ctx.measureText(l).width),
    t.size * 0.35,
  );
  return {
    ...t,
    lines: t.wrapWidth ? lines : undefined,
    offsets:
      t.align && t.align !== "left"
        ? lines.map((l) =>
            Math.max(
              0,
              ((t.wrapWidth || width) - ctx.measureText(l).width) /
                (t.align === "center" ? 2 : 1),
            ),
          )
        : undefined,
    width: t.wrapWidth || width,
    height: t.size * (1.1 + (lines.length - 1) * (t.leading ?? 1.2)),
  };
}
export function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function read(
  source: Uint8Array | ArrayBuffer | Blob | string,
  signal: AbortSignal,
) {
  if (typeof source === "string") {
    const res = await fetch(source, { signal });
    if (!res.ok) throw Error("Could not load PDF (" + res.status + ")");
    return new Uint8Array(await res.arrayBuffer());
  }
  return new Uint8Array(
    source instanceof Blob ? await source.arrayBuffer() : source,
  );
}
export async function bitmap(file: Blob) {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2400 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return {
      pixelWidth: canvas.width,
      pixelHeight: canvas.height,
      pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
    };
  } finally {
    image.close();
  }
}
