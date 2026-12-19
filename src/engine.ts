import { init, type WrappedPdfiumModule } from "@embedpdf/pdfium";

export type Point = { x: number; y: number };
export type Box = Point & { width: number; height: number };
export type Typeface = {
  css: string;
  family: string;
  variant: string;
  data: Uint8Array;
  subset?: (text: string) => Uint8Array;
};
export type TextRun = Box & {
  typeface?: Typeface;
  align?: "left" | "center" | "right";
  offsets?: number[];
  id: string;
  kind: "text";
  original?: number;
  wrapWidth?: number;
  previewScale?: number;
  lines?: string[];
  leading?: number;
  sources?: TextRun[];
  text: string;
  size: number;
  color: string;
  font: "Helvetica" | "Times" | "Courier" | "Custom";
  bold: boolean;
  italic: boolean;
};
export type Mark = Box & {
  annotation?: number;
  id: string;
  kind: "highlight" | "underline" | "strikeout" | "rectangle" | "pen";
  color: string;
  weight: number;
  points?: Point[];
};
export type Picture = Box & {
  id: string;
  kind: "image";
  pixels: Uint8ClampedArray;
  pixelWidth: number;
  pixelHeight: number;
};
export type ExistingImage = Box & {
  id: string;
  kind: "embedded";
  original: number;
  source: Box;
};
export type Note = Box & {
  annotation?: number;
  id: string;
  kind: "note";
  text: string;
  color: string;
};
export type Field = Box & {
  id: string;
  kind: "field";
  text: string;
  name: string;
  annotation: number;
  checkedValue?: string;
};
export type TableItem = Box & {
  kind: "table";
  id: string;
  cells: string[][];
  lines: string[][][];
  rows: number[];
  size: number;
  color: string;
  header: boolean;
  minHeight: number;
};
export type Item =
  TableItem | TextRun | Mark | Picture | Note | Field | ExistingImage;
export type PageAction =
  "left" | "right" | "previous" | "next" | "blank" | "remove" | Uint8Array;
export type Change =
  Item | { kind: "delete"; original?: number; annotation?: number; id: string };
export type Edits = Record<number, Change[]>;
export type SignatureInfo = { reason: string; time: string };
export type PageView = {
  signatures: SignatureInfo[];
  width: number;
  height: number;
  count: number;
  annotations: Item[];
  runs: TextRun[];
  pixels: Uint8ClampedArray<ArrayBuffer>;
  pixelWidth: number;
  pixelHeight: number;
};

const engines = new Map<string, Promise<WrappedPdfiumModule>>();
async function load(src: string | ArrayBuffer) {
  const wasmBinary =
    src === ""
      ? await (await import("./pdfiumBinary.js")).default()
      : typeof src === "string"
        ? await fetch(src).then((r) => {
            if (!r.ok) throw Error("Cannot load PDFium from " + src);
            return r.arrayBuffer();
          })
        : src;
  const m = await init({ wasmBinary });
  m.PDFiumExt_Init();
  return m;
}
function check<T>(v: T, msg = "PDF operation failed"): NonNullable<T> {
  if (!v) throw Error(msg);
  return v as NonNullable<T>;
}
function rgb(color: string): [number, number, number] {
  return [
    parseInt(color.slice(1, 3), 16),
    parseInt(color.slice(3, 5), 16),
    parseInt(color.slice(5), 16),
  ];
}
export function fontName(r: TextRun) {
  const style =
    (r.bold ? "Bold" : "") +
    (r.italic ? (r.font === "Times" ? "Italic" : "Oblique") : "");
  return r.font + (style ? "-" + style : r.font === "Times" ? "-Roman" : "");
}
export function textError(s: string) {
  if (/[^\n\x20-\x7e\xa1-\xff€‘’“”–—…•]/u.test(s))
    return "Use Western European text supported by the built-in PDF fonts.";
}
export async function createEngine(
  wasm: string | ArrayBuffer,
  customFont?: Uint8Array,
) {
  if (typeof wasm === "string" && !engines.has(wasm)) {
    const key = wasm;
    engines.set(
      key,
      load(key).catch((e) => {
        engines.delete(key);
        throw e;
      }),
    );
  }
  const m = await (typeof wasm === "string" ? engines.get(wasm)! : load(wasm));
  const heap = m.pdfium as typeof m.pdfium & {
    HEAPU8: Uint8Array;
    HEAPF32: Float32Array;
    HEAPU32: Uint32Array;
    HEAPF64: Float64Array;
  };
  const { malloc, free } = heap.wasmExports;
  function buffer<T>(size: number, fn: (ptr: number) => T) {
    const p = check(malloc(size), "Insufficient PDF memory");
    try {
      return fn(p);
    } finally {
      free(p);
    }
  }
  // Each operation starts from the unmodified source. Object indices remain
  // stable across history changes and a failed export cannot mutate the view.
  function document<T>(
    bytes: Uint8Array,
    fn: (doc: number, count: number) => T,
  ) {
    if (!bytes.length) throw Error("Empty PDF");
    return buffer(bytes.length, (p) => {
      heap.HEAPU8.set(bytes, p);
      const doc = check(
        m.FPDF_LoadMemDocument(p, bytes.length, ""),
        "Cannot open PDF. Check the file and remove any password.",
      );
      try {
        if (m.EPDF_IsEncrypted(doc))
          throw Error("Encrypted PDFs are not supported.");
        return fn(
          doc,
          check(m.FPDF_GetPageCount(doc), "This PDF contains no pages."),
        );
      } finally {
        m.FPDF_CloseDocument(doc);
      }
    });
  }
  function page<T>(
    doc: number,
    index: number,
    fn: (p: number, g: ReturnType<typeof geometry>) => T,
  ) {
    const p = check(
      m.FPDF_LoadPage(doc, index),
      "Cannot open page " + (index + 1),
    );
    const info = check(m.PDFiumExt_OpenFormFillInfo());
    const env = m.PDFiumExt_InitFormFillEnvironment(doc, info);
    try {
      if (env) m.FORM_OnAfterLoadPage(p, env);
      return fn(p, geometry(p, env));
    } finally {
      if (env) m.FORM_OnBeforeClosePage(p, env);
      m.FPDF_ClosePage(p);
      if (env) m.PDFiumExt_ExitFormFillEnvironment(env);
      m.PDFiumExt_CloseFormFillInfo(info);
    }
  }
  // Derive an orthogonal basis from PDFium, including /Rotate and crop offsets.
  function geometry(p: number, env: number) {
    const width = m.FPDF_GetPageWidth(p),
      height = m.FPDF_GetPageHeight(p);
    if (!(width > 0 && height > 0 && Number.isFinite(width + height)))
      throw Error("Invalid page dimensions");
    const [ox, oy] = buffer(16, (q) => {
      check(m.FPDF_DeviceToPage(p, 0, 0, 100, 100, 0, 0, 0, q, q + 8));
      return heap.HEAPF64.slice(q / 8, q / 8 + 2);
    });
    const [a, b] = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ][m.FPDFPage_GetRotation(p)];
    function pdf(x: number, y: number) {
      return [ox + a * x + b * y, oy + b * x - a * y] as const;
    }
    function screen(x: number, y: number) {
      return { x: a * (x - ox) + b * (y - oy), y: b * (x - ox) - a * (y - oy) };
    }
    return { width, height, a, b, pdf, screen, env };
  }
  type Geometry = ReturnType<typeof geometry>;
  function runs(p: number, g: Geometry) {
    const result: TextRun[] = [];
    const tp = check(m.FPDFText_LoadPage(p));
    try {
      buffer(256, (q) => {
        const n = m.FPDFPage_CountObjects(p);
        for (let i = 0; i < n; i++) {
          const obj = m.FPDFPage_GetObject(p, i);
          if (
            m.FPDFPageObj_GetType(obj) !== 1 ||
            m.FPDFTextObj_GetTextRenderMode(obj) === 3
          )
            continue;
          if (!m.FPDFPageObj_GetMatrix(obj, q)) continue;
          const [a, b, c, d, e, f] = heap.HEAPF32.slice(q / 4, q / 4 + 6);
          // Avoid destructive edits of skewed, vertical and mirrored runs.
          if (
            Math.abs(a * g.b - b * g.a) > 0.001 ||
            Math.abs(c * g.a + d * g.b) > 0.001 ||
            a * g.a + b * g.b <= 0 ||
            d * g.a - c * g.b <= 0
          )
            continue;
          if (!m.FPDFTextObj_GetFontSize(obj, q)) continue;
          const size = heap.HEAPF32[q / 4] * Math.hypot(c, d);
          if (!(size > 0)) continue;
          const length = m.FPDFTextObj_GetText(obj, tp, 0, 0);
          if (length < 3) continue;
          const text = buffer(length, (v) => {
            m.FPDFTextObj_GetText(obj, tp, v, length);
            return heap.UTF16ToString(v);
          });
          if (!text.trim()) continue;
          const font = m.FPDFTextObj_GetFont(obj);
          const len = m.FPDFFont_GetBaseFontName(font, q, 256);
          const name = len && len <= 256 ? heap.UTF8ToString(q) : "";
          const pos = g.screen(e, f);
          if (!m.FPDFPageObj_GetBounds(obj, q, q + 4, q + 8, q + 12)) continue;
          const [l, bot, r, t] = heap.HEAPF32.slice(q / 4, q / 4 + 4);
          const width = Math.max(
            size * 0.35,
            Math.max(g.screen(l, bot).x, g.screen(r, t).x) - pos.x,
          );
          let color = "#000000";
          if (m.FPDFPageObj_GetFillColor(obj, q, q + 4, q + 8, q + 12))
            color =
              "#" +
              Array.from(heap.HEAPU32.slice(q / 4, q / 4 + 3), (x) =>
                x.toString(16).padStart(2, "0"),
              ).join("");
          result.push({
            id: "t" + i,
            original: i,
            kind: "text",
            text,
            x: pos.x,
            y: pos.y - size * 0.85,
            width,
            height: size * 1.1,
            size,
            color,
            font: /times|georgia|roman/i.test(name)
              ? "Times"
              : /courier|mono/i.test(name)
                ? "Courier"
                : "Helvetica",
            bold:
              /bold|black|heavy/i.test(name) ||
              m.FPDFFont_GetWeight(font) >= 600,
            italic: /italic|oblique/i.test(name),
          });
        }
      });
    } finally {
      m.FPDFText_ClosePage(tp);
    }
    return result;
  }
  function insert(p: number, obj: number, configure: () => void) {
    check(obj, "Cannot create PDF object");
    try {
      configure();
    } catch (error) {
      m.FPDFPageObj_Destroy(obj);
      throw error;
    }
    m.FPDFPage_InsertObject(p, obj);
  }
  function addText(
    doc: number,
    p: number,
    g: Geometry,
    r: TextRun,
    font: number,
  ) {
    const custom = r.font === "Custom";
    if (!custom) {
      const error = textError(r.text);
      if (error) throw Error(error);
    }
    const obj = custom
      ? m.FPDFPageObj_CreateTextObj(doc, font, r.size)
      : m.FPDFPageObj_NewTextObj(doc, fontName(r), r.size);
    insert(p, obj, () => {
      buffer((r.text.length + 1) * 2, (v) => {
        heap.stringToUTF16(r.text, v, (r.text.length + 1) * 2);
        check(m.FPDFText_SetText(obj, v));
      });
      buffer(24, (q) => {
        heap.HEAPF32.set(
          [g.a, g.b, -g.b, g.a, ...g.pdf(r.x, r.y + 0.85 * r.size)],
          q / 4,
        );
        check(m.FPDFPageObj_SetMatrix(obj, q));
      });
      check(m.FPDFPageObj_SetFillColor(obj, ...rgb(r.color), 255));
    });
  }
  function mark(p: number, g: Geometry, r: Mark) {
    const { x, y, width: w, height: h } = r;
    if (r.kind === "pen" || r.kind === "rectangle") {
      const pts = r.points ?? [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: h },
        { x: 0, y: h },
        { x: 0, y: 0 },
      ];
      const path = m.FPDFPageObj_CreateNewPath(
        ...g.pdf(x + pts[0].x, y + pts[0].y),
      );
      insert(p, path, () => {
        for (const v of pts.slice(1))
          check(m.FPDFPath_LineTo(path, ...g.pdf(x + v.x, y + v.y)));
        check(m.FPDFPageObj_SetStrokeColor(path, ...rgb(r.color), 255));
        check(m.FPDFPageObj_SetStrokeWidth(path, r.weight));
        check(m.FPDFPath_SetDrawMode(path, 0, true));
      });
      return;
    }
    const ann = check(
      m.FPDFPage_CreateAnnot(
        p,
        { highlight: 9, underline: 10, strikeout: 12 }[r.kind],
      ),
    );
    try {
      const tl = g.pdf(x, y),
        br = g.pdf(x + w, y + h);
      buffer(32, (q) => {
        heap.HEAPF32.set(
          [
            Math.min(tl[0], br[0]),
            Math.max(tl[1], br[1]),
            Math.max(tl[0], br[0]),
            Math.min(tl[1], br[1]),
          ],
          q / 4,
        );
        check(m.FPDFAnnot_SetRect(ann, q));
        heap.HEAPF32.set(
          [...tl, ...g.pdf(x + w, y), ...g.pdf(x, y + h), ...br],
          q / 4,
        );
        check(m.FPDFAnnot_AppendAttachmentPoints(ann, q));
      });
      check(
        m.FPDFAnnot_SetColor(
          ann,
          0,
          ...rgb(r.color),
          r.kind === "highlight" ? 110 : 255,
        ),
      );
      check(m.FPDFAnnot_SetFlags(ann, 4));
    } finally {
      m.FPDFPage_CloseAnnot(ann);
    }
  }
  function picture(doc: number, p: number, g: Geometry, r: Picture) {
    const { pixelWidth: w, pixelHeight: h, width, height, x, y, pixels } = r;
    const bmp = check(m.FPDFBitmap_Create(w, h, 1));
    try {
      const q = m.FPDFBitmap_GetBuffer(bmp);
      const dest = heap.HEAPU8;
      for (let i = 0; i < pixels.length; i += 4) {
        dest[q + i] = pixels[i + 2];
        dest[q + i + 1] = pixels[i + 1];
        dest[q + i + 2] = pixels[i];
        dest[q + i + 3] = pixels[i + 3];
      }
      const obj = m.FPDFPageObj_NewImageObj(doc);
      insert(p, obj, () => {
        check(m.FPDFImageObj_SetBitmap(0, 0, obj, bmp));
        check(
          m.FPDFImageObj_SetMatrix(
            obj,
            g.a * width,
            g.b * width,
            -g.b * height,
            g.a * height,
            ...g.pdf(x, y + height),
          ),
        );
      });
    } finally {
      m.FPDFBitmap_Destroy(bmp);
    }
  }
  function note(p: number, g: Geometry, r: Note) {
    const ann = check(m.FPDFPage_CreateAnnot(p, 1));
    try {
      const a = g.pdf(r.x, r.y),
        b = g.pdf(r.x + r.width, r.y + r.height);
      buffer(16, (q) => {
        heap.HEAPF32.set(
          [
            Math.min(a[0], b[0]),
            Math.max(a[1], b[1]),
            Math.max(a[0], b[0]),
            Math.min(a[1], b[1]),
          ],
          q / 4,
        );
        check(m.FPDFAnnot_SetRect(ann, q));
      });
      buffer((r.text.length + 1) * 2, (q) => {
        heap.stringToUTF16(r.text, q, (r.text.length + 1) * 2);
        check(m.FPDFAnnot_SetStringValue(ann, "Contents", q));
      });
      check(m.FPDFAnnot_SetColor(ann, 0, ...rgb(r.color), 255));
    } finally {
      m.FPDFPage_CloseAnnot(ann);
    }
  }
  function wide(get: (q: number, n: number) => number) {
    const n = get(0, 0);
    if (n < 2) return "";
    return buffer(n, (q) => (get(q, n) ? heap.UTF16ToString(q) : ""));
  }
  function embedded(p: number, g: Geometry) {
    const images: ExistingImage[] = [];
    buffer(16, (q) => {
      const n = m.FPDFPage_CountObjects(p);
      for (let i = 0; i < n; i++) {
        const obj = m.FPDFPage_GetObject(p, i);
        if (
          m.FPDFPageObj_GetType(obj) !== 3 ||
          !m.FPDFPageObj_GetBounds(obj, q, q + 4, q + 8, q + 12)
        )
          continue;
        const [l, b, r, t] = heap.HEAPF32.slice(q / 4, q / 4 + 4);
        const a = g.screen(l, t),
          z = g.screen(r, b);
        const source = {
          x: Math.min(a.x, z.x),
          y: Math.min(a.y, z.y),
          width: Math.abs(a.x - z.x),
          height: Math.abs(a.y - z.y),
        };
        if (source.width && source.height)
          images.push({
            ...source,
            id: "i" + i,
            kind: "embedded",
            original: i,
            source,
          });
      }
    });
    return images;
  }
  function annotations(p: number, g: Geometry) {
    const list: Item[] = [];
    const env = g.env;
    buffer(16, (q) => {
      const count = m.FPDFPage_GetAnnotCount(p);
      for (let i = 0; i < count; i++) {
        const ann = m.FPDFPage_GetAnnot(p, i);
        if (!ann) continue;
        try {
          const type = m.FPDFAnnot_GetSubtype(ann);
          if (
            ![1, 9, 10, 12, 20].includes(type) ||
            !m.FPDFAnnot_GetRect(ann, q)
          )
            continue;
          const [l, t, r, b] = heap.HEAPF32.slice(q / 4, q / 4 + 4);
          const a = g.screen(l, t),
            z = g.screen(r, b);
          const box = {
            id: "a" + i,
            annotation: i,
            x: Math.min(a.x, z.x),
            y: Math.min(a.y, z.y),
            width: Math.abs(a.x - z.x),
            height: Math.abs(a.y - z.y),
          };
          if (type === 20 && env) {
            const ft = m.FPDFAnnot_GetFormFieldType(env, ann);
            const flags = m.FPDFAnnot_GetFormFieldFlags(env, ann);
            if (![2, 6].includes(ft) || flags & 1 || flags & 8192) continue;
            const name = wide((v, n) =>
              m.FPDFAnnot_GetFormFieldName(env, ann, v, n),
            );
            const text = wide((v, n) =>
              m.FPDFAnnot_GetFormFieldValue(env, ann, v, n),
            );
            const checkedValue =
              ft === 2
                ? wide((v, n) => m.EPDFAnnot_GetButtonExportValue(ann, v, n)) ||
                  "Yes"
                : undefined;
            list.push({ ...box, kind: "field", name, text, checkedValue });
          } else if (type !== 20) {
            const color = m.FPDFAnnot_GetColor(ann, 0, q, q + 4, q + 8, q + 12)
              ? "#" +
                Array.from(heap.HEAPU32.slice(q / 4, q / 4 + 3), (x) =>
                  x.toString(16).padStart(2, "0"),
                ).join("")
              : "#ffe044";
            const text = wide((v, n) =>
              m.FPDFAnnot_GetStringValue(ann, "Contents", v, n),
            );
            if (type === 1) list.push({ ...box, kind: "note", color, text });
            else if (!text && m.FPDFAnnot_CountAttachmentPoints(ann) === 1)
              list.push({
                ...box,
                kind:
                  type === 9
                    ? "highlight"
                    : type === 10
                      ? "underline"
                      : "strikeout",
                weight: 1,
                color,
              });
          }
        } finally {
          m.FPDFPage_CloseAnnot(ann);
        }
      }
    });
    return list;
  }
  function drawTable(doc: number, p: number, g: Geometry, table: TableItem) {
    const w = table.width / table.cells[0].length;
    let y = table.y;
    table.lines.forEach((row, i) => {
      const h = table.rows[i];
      row.forEach((lines, j) => {
        const x = table.x + j * w;
        const a = g.pdf(x, y),
          b = g.pdf(x + w, y + h);
        const rect = m.FPDFPageObj_CreateNewRect(
          Math.min(a[0], b[0]),
          Math.min(a[1], b[1]),
          Math.abs(a[0] - b[0]),
          Math.abs(a[1] - b[1]),
        );
        const heading = table.header && i === 0;
        insert(p, rect, () => {
          check(
            m.FPDFPageObj_SetFillColor(
              rect,
              ...rgb(heading ? "#e9eef8" : "#ffffff"),
              255,
            ),
          );
          check(m.FPDFPageObj_SetStrokeColor(rect, ...rgb(table.color), 255));
          check(m.FPDFPageObj_SetStrokeWidth(rect, 0.75));
          check(m.FPDFPath_SetDrawMode(rect, 2, true));
        });
        lines.forEach((text, k) => {
          if (text)
            addText(
              doc,
              p,
              g,
              {
                kind: "text",
                id: "",
                text,
                x: x + 5,
                y: y + 5 + k * table.size * 1.2,
                width: w - 10,
                height: h - 10,
                font: "Helvetica",
                size: table.size,
                color: "#172b48",
                bold: heading,
                italic: false,
              },
              0,
            );
        });
      });
      y += h;
    });
  }
  // PDFium handles are scoped to a document. Reuse one embedded font per
  // variant across every page in an export, then release the handles.
  function withFonts<T>(
    doc: number,
    fn: (font: (r: TextRun) => number) => T,
    edits?: Edits,
  ) {
    const fonts = new Map<Uint8Array, number>();
    const usage = new Map<Uint8Array, string>();
    if (edits)
      for (const change of Object.values(edits).flat()) {
        if (change.kind === "text" && change.typeface?.subset) {
          const key = change.typeface.data;
          usage.set(key, (usage.get(key) ?? "") + change.text);
        }
      }
    try {
      return fn((r) => {
        if (r.font !== "Custom") return 0;
        const data = check(
          r.typeface?.data ?? customFont,
          "Supply a TrueType font for custom text",
        );
        const existing = fonts.get(data);
        if (existing) return existing;
        const file =
          usage.has(data) && r.typeface?.subset
            ? r.typeface.subset(usage.get(data)!)
            : data;
        const font = buffer(file.length, (q) => {
          heap.HEAPU8.set(file, q);
          return check(
            m.FPDFText_LoadFont(doc, q, file.length, 2, true),
            "Cannot load custom TrueType font",
          );
        });
        fonts.set(data, font);
        return font;
      });
    } finally {
      for (const font of fonts.values()) m.FPDFFont_Close(font);
    }
  }
  function apply(
    doc: number,
    p: number,
    g: Geometry,
    changes: Change[],
    font: (r: TextRun) => number,
  ) {
    // A translation alone must preserve embedded glyphs, spacing and style.
    // Only replace a run when its content or formatting actually changed.
    const moved = new Set<TextRun>();
    const candidates = changes.filter(
      (r): r is TextRun =>
        r.kind === "text" &&
        r.original !== undefined &&
        !r.typeface &&
        !r.align &&
        !r.lines,
    );
    if (candidates.length) {
      const originals = new Map(runs(p, g).map((r) => [r.original, r]));
      for (const r of candidates) {
        const orig = originals.get(r.original);
        if (
          !orig ||
          r.text !== orig.text ||
          r.font !== orig.font ||
          r.size !== orig.size ||
          r.italic !== orig.italic ||
          r.bold !== orig.bold ||
          r.color !== orig.color
        )
          continue;
        const obj = check(m.FPDFPage_GetObject(p, r.original!));
        const [x, y] = g.pdf(r.x, r.y),
          [ox, oy] = g.pdf(orig.x, orig.y);
        m.FPDFPageObj_Transform(obj, 1, 0, 0, 1, x - ox, y - oy);
        moved.add(r);
      }
    }
    const removedAnnotations: number[] = [];
    for (const item of changes) {
      if (item.kind === "field") {
        const ann = check(m.FPDFPage_GetAnnot(p, item.annotation));
        try {
          buffer((item.text.length + 1) * 2, (q) => {
            heap.stringToUTF16(item.text, q, (item.text.length + 1) * 2);
            check(
              m.EPDFAnnot_SetFormFieldValue(g.env, ann, q),
              "Could not fill " + item.name,
            );
          });
        } finally {
          m.FPDFPage_CloseAnnot(ann);
        }
      } else if ("annotation" in item && item.annotation !== undefined)
        removedAnnotations.push(item.annotation);
    }
    for (const i of removedAnnotations.sort((a, b) => b - a))
      check(m.FPDFPage_RemoveAnnot(p, i));
    for (const r of changes) {
      if (r.kind !== "embedded") continue;
      const obj = check(m.FPDFPage_GetObject(p, r.original));
      check(m.FPDFPageObj_GetType(obj) === 3);
      const scale = r.width / r.source.width;
      const [x, y] = g.pdf(r.x, r.y),
        [sx, sy] = g.pdf(r.source.x, r.source.y);
      m.FPDFPageObj_Transform(
        obj,
        scale,
        0,
        0,
        scale,
        x - sx * scale,
        y - sy * scale,
      );
    }
    const remove = changes.flatMap((r) =>
      !(r.kind === "text" && moved.has(r)) &&
      r.kind !== "embedded" &&
      "original" in r &&
      r.original !== undefined
        ? [r.original]
        : [],
    );
    for (const i of remove.sort((a, b) => b - a)) {
      const obj = check(m.FPDFPage_GetObject(p, i));
      check(
        m.FPDFPageObj_GetType(obj) !== 0 && m.FPDFPage_RemoveObject(p, obj),
        "Cannot remove text",
      );
      m.FPDFPageObj_Destroy(obj);
    }
    for (const r of changes) {
      if (r.kind === "text" && moved.has(r)) continue;
      if (r.kind === "text")
        (r.lines ?? r.text.split("\n")).forEach((text, i) => {
          if (text)
            addText(
              doc,
              p,
              g,
              {
                ...r,
                text,
                x: r.x + (r.offsets?.[i] ?? 0),
                y: r.y + (r.leading ?? 1.2) * r.size * i,
              },
              font(r),
            );
        });
      else if (r.kind === "table") drawTable(doc, p, g, r);
      else if (r.kind === "image") picture(doc, p, g, r);
      else if (r.kind === "note") note(p, g, r);
      else if (
        r.kind !== "delete" &&
        r.kind !== "field" &&
        r.kind !== "embedded"
      )
        mark(p, g, r);
    }

    if (
      remove.length ||
      changes.some((c) =>
        ["pen", "rectangle", "text", "table", "image", "embedded"].includes(
          c.kind,
        ),
      )
    )
      check(m.FPDFPage_GenerateContent(p), "Cannot write page content");
  }
  function signatures(doc: number) {
    const result: SignatureInfo[] = [];
    for (let i = 0; i < m.FPDF_GetSignatureCount(doc); i++) {
      const sig = m.FPDF_GetSignatureObject(doc, i);
      if (!sig || !m.FPDFSignatureObj_GetContents(sig, 0, 0)) continue;
      const reason = wide((p, n) => m.FPDFSignatureObj_GetReason(sig, p, n));
      const n = m.FPDFSignatureObj_GetTime(sig, 0, 0);
      const time = n
        ? buffer(n, (p) =>
            m.FPDFSignatureObj_GetTime(sig, p, n) ? heap.UTF8ToString(p) : "",
          )
        : "";
      result.push({ reason, time });
    }
    return result;
  }
  function render(
    bytes: Uint8Array,
    index: number,
    changes: Change[],
    scale: number,
  ): PageView {
    return document(bytes, (doc, count) =>
      page(doc, index, (p, g) => {
        const original = runs(p, g),
          existing = [...embedded(p, g), ...annotations(p, g)];
        withFonts(doc, (font) => apply(doc, p, g, changes, font));
        const { width, height } = g;
        const zoom = Math.min(
          scale,
          Math.sqrt(12000000 / (width * height)),
          8192 / Math.max(width, height),
        );
        const w = Math.max(1, Math.round(width * zoom)),
          h = Math.max(1, Math.round(height * zoom));
        const bmp = check(m.FPDFBitmap_Create(w, h, 0));
        try {
          m.FPDFBitmap_FillRect(bmp, 0, 0, w, h, 0xffffffff);
          m.FPDF_RenderPageBitmap(bmp, p, 0, 0, w, h, 0, 1 | 16);
          if (g.env) m.FPDF_FFLDraw(g.env, bmp, p, 0, 0, w, h, 0, 1 | 16);
          const q = m.FPDFBitmap_GetBuffer(bmp);
          const pixels = new Uint8ClampedArray(w * h * 4);
          pixels.set(heap.HEAPU8.subarray(q, q + pixels.length));
          return {
            width,
            height,
            count,
            signatures: signatures(doc),
            annotations: existing,
            runs: original,
            pixelWidth: w,
            pixelHeight: h,
            pixels,
          };
        } finally {
          m.FPDFBitmap_Destroy(bmp);
        }
      }),
    );
  }
  function save(bytes: Uint8Array, edits: Edits) {
    if (!Object.values(edits).some((c) => c.length))
      return new Uint8Array(bytes);
    return document(bytes, (doc) =>
      withFonts(
        doc,
        (font) => {
          for (const [index, changes] of Object.entries(edits))
            if (changes.length)
              page(doc, +index, (p, g) => apply(doc, p, g, changes, font));
          return serialize(doc);
        },
        edits,
      ),
    );
  }
  function serialize(doc: number) {
    const writer = check(m.PDFiumExt_OpenFileWriter());
    try {
      check(m.FPDF_SaveAsCopy(doc, writer, 2), "Cannot save PDF");
      const n = check(m.PDFiumExt_GetFileWriterSize(writer));
      return buffer(n, (v) => {
        check(m.PDFiumExt_GetFileWriterData(writer, v, n));
        return new Uint8Array(heap.HEAPU8.subarray(v, v + n));
      });
    } finally {
      m.PDFiumExt_CloseFileWriter(writer);
    }
  }
  function organize(bytes: Uint8Array, index: number, action: PageAction) {
    return document(bytes, (doc, count) => {
      if (index < 0 || index >= count) throw Error("Invalid page");
      if (typeof action !== "string") {
        document(action, (other) =>
          check(
            m.FPDF_ImportPages(doc, other, "", index + 1),
            "Cannot merge PDF",
          ),
        );
      } else if (action === "blank") {
        page(doc, index, (_, g) => {
          m.FPDF_ClosePage(
            check(m.FPDFPage_New(doc, index + 1, g.width, g.height)),
          );
        });
      } else if (action === "remove") {
        if (count === 1) throw Error("Cannot remove the last page");
        m.FPDFPage_Delete(doc, index);
      } else if (action === "left" || action === "right") {
        page(doc, index, (p) =>
          m.FPDFPage_SetRotation(
            p,
            (m.FPDFPage_GetRotation(p) + (action === "left" ? 3 : 1)) % 4,
          ),
        );
      } else {
        const dest = index + (action === "previous" ? -1 : 1);
        if (dest < 0 || dest >= count)
          throw Error("Cannot move beyond document");
        buffer(4, (q) => {
          heap.HEAPU32[q / 4] = index;
          check(m.FPDF_MovePages(doc, q, 1, dest), "Cannot move page");
        });
      }
      return serialize(doc);
    });
  }
  function find(bytes: Uint8Array, edits: Edits, query: string) {
    return document(bytes, (doc, count) => {
      const result: { index: number; run: TextRun }[] = [];
      for (let i = 0; i < count; i++)
        page(doc, i, (p, g) => {
          const list = edits[i] ?? [];
          const changed = new Set(list.map((r) => r.id));
          for (const r of [
            ...runs(p, g).filter((r) => !changed.has(r.id)),
            ...list,
          ]) {
            if (
              r.kind === "text" &&
              r.text.toLowerCase().includes(query.toLowerCase())
            )
              result.push({ index: i, run: r });
          }
        });
      return result;
    });
  }
  function extract(bytes: Uint8Array, index: number) {
    return document(bytes, (doc) => {
      const out = check(m.FPDF_CreateNewDocument());
      try {
        check(
          m.FPDF_ImportPages(out, doc, String(index + 1), 0),
          "Cannot extract page",
        );
        return serialize(out);
      } finally {
        m.FPDF_CloseDocument(out);
      }
    });
  }
  // Apply to a fresh document, then reopen the saved bytes. Never present
  // a painted rectangle as successful text removal on an image-only page.
  function redact(bytes: Uint8Array, index: number, box: Box) {
    function selected(p: number, g: Geometry) {
      const tp = check(m.FPDFText_LoadPage(p));
      try {
        return buffer(32, (q) => {
          const n = m.FPDFText_CountChars(tp);
          for (let i = 0; i < n; i++) {
            const code = m.FPDFText_GetUnicode(tp, i);
            if (!code || code > 0x10ffff || !String.fromCodePoint(code).trim())
              continue;
            if (!m.FPDFText_GetCharBox(tp, i, q, q + 8, q + 16, q + 24))
              continue;
            const [l, r, b, t] = heap.HEAPF64.subarray(q / 8, q / 8 + 4);
            const { x, y } = g.screen((l + r) / 2, (b + t) / 2);
            if (
              x >= box.x &&
              x <= box.x + box.width &&
              y >= box.y &&
              y <= box.y + box.height
            )
              return true;
          }
          return false;
        });
      } finally {
        m.FPDFText_ClosePage(tp);
      }
    }
    const out = document(bytes, (doc) => {
      page(doc, index, (p, g) => {
        check(
          selected(p, g),
          "No removable text selected. Drag across the middle of the letters.",
        );
        const a = g.pdf(box.x, box.y),
          b = g.pdf(box.x + box.width, box.y + box.height);
        const left = Math.min(a[0], b[0]),
          top = Math.max(a[1], b[1]),
          right = Math.max(a[0], b[0]),
          bottom = Math.min(a[1], b[1]);
        const error =
          "No removable text found. Select text, not an image or empty space.";
        buffer(16, (q) => {
          heap.HEAPF32.set([left, top, right, bottom], q / 4);
          check(m.EPDFText_RedactInRect(p, q, false, false), error);
        });
        check(!selected(p, g), error);
        const rect = m.FPDFPageObj_CreateNewRect(
          left,
          bottom,
          right - left,
          top - bottom,
        );
        insert(p, rect, () => {
          check(m.FPDFPageObj_SetFillColor(rect, 0, 0, 0, 255));
          check(m.FPDFPath_SetDrawMode(rect, 2, false));
        });
        check(m.FPDFPage_GenerateContent(p));
      });
      return serialize(doc);
    });
    document(out, (doc) =>
      page(doc, index, (p, g) =>
        check(!selected(p, g), "Unable to confirm removal after saving."),
      ),
    );
    return out;
  }
  function sizes(bytes: Uint8Array) {
    return document(bytes, (doc, count) =>
      buffer(8, (q) =>
        Array.from({ length: count }, (_, index) => {
          if (m.FPDF_GetPageSizeByIndexF(doc, index, q)) {
            const [width, height] = heap.HEAPF32.subarray(q / 4, q / 4 + 2);
            if (width > 0 && height > 0 && Number.isFinite(width + height))
              return { width, height };
          }
          return { width: 612, height: 792 };
        }),
      ),
    );
  }
  return { render, save, organize, find, extract, redact, sizes };
}
