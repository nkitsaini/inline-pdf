import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type CSSProperties,
} from "react";
import {
  MousePointer2,
  Table2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Pilcrow,
  SquareDashed,
  WrapText,
  FileSignature,
  Type,
  Highlighter,
  Underline,
  Strikethrough,
  PenLine,
  Square,
  StickyNote,
  ImagePlus,
  Signature as Sign,
  Undo2,
  Redo2,
  Download,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Maximize,
  Search,
  Files,
  Bold,
  Italic,
  Trash2,
  Copy,
  RotateCcw,
  RotateCw,
  FilePlus2,
  ArrowLeft,
  ArrowRight,
  X,
  Check,
  Hand,
  FolderPlus,
  type LucideIcon,
} from "lucide-react";
import {
  createEngine,
  textError,
  type Item,
  type TableItem,
  type TextRun,
  type SignatureInfo,
  type Note,
  type Field,
  type Mark,
  type PageAction,
  type Point,
  type Box,
  type Change,
} from "./engine.js";
import {
  read,
  changed,
  measure,
  items,
  family,
  bitmap,
  download,
  id,
  bounds,
  clamp,
  type Snapshot,
} from "./helpers.js";
import { FontPicker, useTypefaceLoader, type FontOptions } from "./Fonts.js";
import { TableGrid, TableControls, makeTable } from "./Tables.js";
import { Handles, transform } from "./Transform.js";
import { PageStack } from "./PageStack.js";
import { paragraph } from "./layout.js";
import { Signature } from "./Signature.js";

export type Tool =
  | "table"
  | "redact"
  | "paragraph"
  | "select"
  | "pan"
  | "text"
  | "note"
  | Mark["kind"];
export type PdfEditorProps = FontOptions & {
  src: Uint8Array | ArrayBuffer | Blob | string;
  wasmUrl?: string;
  fontData?: Uint8Array;
  fileName?: string;
  className?: string;
  style?: CSSProperties;
  initialPage?: number;
  continuous?: boolean;
  onPageChange?: (page: number) => void;
  onSave?: (bytes: Uint8Array) => void | Promise<void>;
  onSignaturesDetected?: (signatures: readonly SignatureInfo[]) => void;
  onChange?: (dirty: boolean) => void;
  onError?: (error: Error) => void;
};
export type PdfEditorHandle = {
  getSignatures: () => readonly SignatureInfo[];
  exportPdf: () => Uint8Array;
  goToPage: (page: number) => void;
  undo: () => void;
  redo: () => void;
  setTool: (name: Tool) => void;
};
type Engine = Awaited<ReturnType<typeof createEngine>>;
type Props = PdfEditorProps & { engine: Engine; bytes: Uint8Array };
const tools: [Tool, string, LucideIcon, string][] = [
  [
    "select",
    "Edit",
    MousePointer2,
    "Click text to edit it. Drag an item to move it.",
  ],
  [
    "paragraph",
    "Paragraph",
    Pilcrow,
    "Click a line to reflow nearby matching text. Esc cancels.",
  ],
  ["pan", "Pan", Hand, "Drag to scroll the page."],
  ["text", "Text", Type, "Click anywhere to add text."],
  [
    "table",
    "Table",
    Table2,
    "Click to insert a table. Paste cells from a spreadsheet or type in the grid.",
  ],
  [
    "highlight",
    "Highlight",
    Highlighter,
    "Drag across an area or click a text run.",
  ],
  [
    "underline",
    "Underline",
    Underline,
    "Drag across text or click a text run.",
  ],
  [
    "strikeout",
    "Strikeout",
    Strikethrough,
    "Drag across text or click a text run.",
  ],
  [
    "redact",
    "Redact",
    SquareDashed,
    "Drag over text or click a run to remove it. Undo restores it.",
  ],
  ["pen", "Draw", PenLine, "Draw on the page."],
  ["rectangle", "Box", Square, "Drag to draw a rectangle."],
  ["note", "Comment", StickyNote, "Click to leave a comment."],
];
const empty: Change[] = [];
function errorOf(e: unknown) {
  return e instanceof Error ? e : Error(String(e));
}
export const PdfEditor = forwardRef<PdfEditorHandle, PdfEditorProps>(
  function PdfEditor(props, ref) {
    const { src, wasmUrl = "", fontData } = props;
    const [loaded, setLoaded] = useState<
      { engine: Engine; bytes: Uint8Array; keyId: string } | Error
    >();
    const error = useRef(props.onError);
    error.current = props.onError;
    useEffect(() => {
      const controller = new AbortController();
      setLoaded(undefined);
      Promise.all([
        createEngine(wasmUrl, fontData),
        read(src, controller.signal),
      ])
        .then(([engine, bytes]) => {
          if (!controller.signal.aborted)
            setLoaded({ engine, bytes, keyId: id() });
        })
        .catch((e) => {
          if (!controller.signal.aborted) {
            setLoaded(errorOf(e));
            error.current?.(errorOf(e));
          }
        });
      return () => controller.abort();
    }, [src, wasmUrl, fontData]);
    if (!loaded || loaded instanceof Error)
      return (
        <div
          className="ipe ipe-loading"
          style={props.style}
          role={loaded ? "alert" : "status"}
        >
          {loaded?.message ?? "Opening PDF…"}
        </div>
      );
    return <Workspace key={loaded.keyId} {...props} {...loaded} ref={ref} />;
  },
);

type Draft = TextRun | Note | Field;
type Gesture = {
  at: Point;
  item?: Item;
  points: Point[];
  scroll: Point;
  client: Point;
  handle?: string;
};
const Workspace = forwardRef<PdfEditorHandle, Props>(function Workspace(
  {
    engine,
    googleFonts,
    fontSources,
    fontData,
    bytes,
    fileName = "edited.pdf",
    initialPage = 1,
    continuous = true,
    onPageChange,
    className = "",
    style,
    onSignaturesDetected,
    onChange,
    onSave,
    onError,
  },
  ref,
) {
  const [history, setHistory] = useState<{
    past: Snapshot[];
    now: Snapshot;
    future: Snapshot[];
  }>({ past: [], now: { bytes, edits: {} }, future: [] });
  const { past, now, future } = history;
  const [index, activate] = useState(0);
  const [jump, setJump] = useState(0);
  function setIndex(page: number) {
    activate(page);
    setJump((j) => j + 1);
  }
  const sizes = useMemo(() => {
    if (!continuous) return [];
    try {
      return engine.sizes(now.bytes);
    } catch {
      return [];
    }
  }, [engine, now.bytes, continuous]);
  const widest = useMemo(
    () => sizes.reduce((w, p) => Math.max(w, p.width), 0),
    [sizes],
  );
  const stacked = continuous && sizes.length > 1;
  function activatePage(page: number) {
    if (gesture.current || !finish()) return false;
    activate(page);
    return true;
  }
  const [zoom, setZoom] = useState<number | null>(null);
  const [available, setAvailable] = useState(720);
  const [tool, setTool] = useState<Tool>("select");
  const [panel, setPanel] = useState<"pages" | "search" | "none">("none");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [sign, setSign] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [draft, setDraft] = useState<Draft>();
  const [draftStart, setDraftStart] = useState<Draft>();
  const [ghost, setGhost] = useState<Item>();
  const [ink, setInk] = useState("#2354cf");
  const [highlight, setHighlight] = useState("#ffe044");
  const [weight, setWeight] = useState(2);
  const [replacement, setReplacement] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReturnType<Engine["find"]>>();
  const [hit, setHit] = useState(0);
  const clipboard = useRef<Item | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const root = useRef<HTMLDivElement>(null),
    viewport = useRef<HTMLDivElement>(null),
    paper = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLTextAreaElement>(null),
    image = useRef<HTMLInputElement>(null),
    merge = useRef<HTMLInputElement>(null);
  const [fontFamily, setFontFamily] = useState("sans-serif");
  useEffect(() => {
    if (!fontData) return;
    const font = new FontFace("ipe" + id(), new Uint8Array(fontData));
    let alive = true;
    font
      .load()
      .then((f) => {
        if (alive) {
          document.fonts.add(f);
          setFontFamily(f.family);
        }
      })
      .catch((e) => {
        if (alive) report(e);
      });
    return () => {
      alive = false;
      document.fonts.delete(font);
    };
  }, [fontData]);
  const loadTypeface = useTypefaceLoader();
  const edits = now.edits[index] ?? empty;
  // Tables stay editable DOM grids until export. Typing in a cell should
  // not render the full page again.
  const painted = useRef<Change[]>([]);
  const visible = edits.filter((c) => c.kind !== "table");
  if (
    visible.length !== painted.current.length ||
    visible.some((c, i) => painted.current[i] !== c)
  )
    painted.current = visible;
  const pageChanges = painted.current;
  const preview = useMemo(() => {
    try {
      const changes =
        draft?.kind === "text"
          ? changed(now, index, draft, true).edits[index].filter(
              (c) => c.kind !== "table",
            )
          : pageChanges;
      return engine.render(
        now.bytes,
        index,
        changes,
        (zoom ?? 1.5) * Math.max(1.5, window.devicePixelRatio),
      );
    } catch (e) {
      return errorOf(e);
    }
  }, [engine, now.bytes, index, pageChanges, zoom, draft?.id]);
  const view = preview instanceof Error ? undefined : preview;
  const detectedFor = useRef<Uint8Array | null>(null);
  useEffect(() => {
    if (view && detectedFor.current !== now.bytes) {
      detectedFor.current = now.bytes;
      onSignaturesDetected?.(view.signatures);
    }
  }, [now.bytes, view, onSignaturesDetected]);
  const count = view?.count ?? 1;
  const width = view?.width ?? 600,
    height = view?.height ?? 800;
  const scale =
    zoom ?? Math.min(1.6, Math.max(100, available - 48) / (widest || width));
  const all = useMemo(
    () => items(view ? [...view.runs, ...view.annotations] : [], edits),
    [view, edits],
  );
  const layers = [...all].sort((a, b) => layer(a) - layer(b));
  function layer(item: Item) {
    if (item.kind === "embedded") return -1;
    if (item.kind === "field" || item.kind === "note") return 2;
    return item.kind === "text" ? 1 : 0;
  }
  const current = draft ?? all.find((i) => i.id === selected);
  const [saved, setSaved] = useState(now);
  const report = (e: unknown) => {
    setMessage(errorOf(e).message);
    onError?.(errorOf(e));
  };
  useEffect(() => {
    if (preview instanceof Error) onError?.(preview);
  }, [preview]);
  useLayoutEffect(() => {
    const el = viewport.current!;
    const observer = new ResizeObserver(() => setAvailable(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (view && canvas.current) {
      const c = canvas.current;
      c.width = view.pixelWidth;
      c.height = view.pixelHeight;
      c.getContext("2d")!.putImageData(
        new ImageData(view.pixels, c.width, c.height),
        0,
        0,
      );
    }
  }, [view]);
  useEffect(() => {
    setIndex(clamp(Math.round(initialPage) - 1, count - 1));
  }, []);
  useEffect(() => {
    if (!stacked) viewport.current?.scrollTo(0, 0);
  }, [jump, stacked]);
  useEffect(() => {
    onPageChange?.(index + 1);
  }, [index]);
  // Compare to the original draft, including the inferred paragraph.
  // The preview hides the original run while editing, so PDFium may return
  // a fresh object for it. Opening and closing a run must preserve its font.
  const dirtyDraft =
    !!draft && (draftStart ? draft !== draftStart : !!draft.text.trim());
  const dirty = saved !== now || dirtyDraft;
  useEffect(() => {
    onChange?.(dirty);
  }, [dirty]);
  useEffect(() => {
    if (draft) {
      input.current?.focus();
      input.current?.select();
    }
  }, [draft?.id]);
  useEffect(() => {
    if (selected)
      paper.current
        ?.querySelector("[data-selected]")
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [index, selected]);
  function clear() {
    setSelected(undefined);
    setDraft(undefined);
    setDraftStart(undefined);
    setGhost(undefined);
    gesture.current = null;
    setMessage("");
  }
  function record(next: Snapshot) {
    setHistory({ past: [...past.slice(-49), now], now: next, future: [] });
    setResults(undefined);
    setMessage("");
  }
  function updateTable(t: TableItem, merge = false) {
    if (t.y + t.height > height + 1 || t.x + t.width > width + 1) {
      setMessage(
        "The table would extend off the page. Move it or make it smaller.",
      );
      return;
    }
    const next = changed(now, index, t);
    if (merge && now !== saved && !future.length) {
      setHistory({ ...history, now: next });
      setMessage("");
    } else record(next);
    setSelected(t.id);
  }
  function commit(item: Item, remove = false) {
    record(changed(now, index, item, remove));
    setSelected(remove ? undefined : item.id);
    setDraft(undefined);
    setDraftStart(undefined);
  }
  function pending() {
    if (!draft || !dirtyDraft) return now;
    if (
      draft.kind === "text" &&
      draft.text.trim() &&
      draft.y + draft.height > height + 1
    )
      throw Error(
        "Text extends below the page. Widen the box, reduce the font size or shorten the text.",
      );
    if (draft.kind === "text" && draft.font !== "Custom") {
      const err = textError(draft.text);
      if (err) throw Error(err);
    }
    return changed(
      now,
      index,
      draft,
      draft.kind !== "field" && !draft.text.trim(),
    );
  }
  function finish(keep = false) {
    try {
      const next = pending();
      if (next !== now) record(next);
      clear();
      if (keep && draft?.text.trim()) setSelected(draft.id);
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  }
  function undo() {
    if (draft) {
      clear();
      return;
    }
    if (!past.length) return;
    clear();
    setResults(undefined);
    const prior = past[past.length - 1];
    if (prior.bytes !== now.bytes) setIndex(now.redactionPage ?? 0);
    setHistory({
      past: past.slice(0, -1),
      now: prior,
      future: [now, ...future],
    });
  }
  function redo() {
    if (!future.length) return;
    clear();
    setResults(undefined);
    if (future[0].bytes !== now.bytes) setIndex(future[0].redactionPage ?? 0);
    setHistory({
      past: [...past, now],
      now: future[0],
      future: future.slice(1),
    });
  }
  function goToPage(n: number) {
    root.current?.focus({ preventScroll: true });
    if (finish()) setIndex(clamp(Math.round(n) - 1, count - 1));
  }
  function choose(t: Tool) {
    if (finish()) setTool(t);
  }
  function exportPdf() {
    const next = pending();
    return engine.save(next.bytes, next.edits);
  }
  useImperativeHandle(ref, () => ({
    getSignatures: () => view?.signatures ?? [],
    exportPdf,
    goToPage,
    undo,
    redo,
    setTool: choose,
  }));
  async function save() {
    try {
      setSaving(true);
      const next = pending();
      const result = engine.save(next.bytes, next.edits);
      if (next !== now) record(next);
      clear();
      if (onSave) await onSave(result);
      else download(result, fileName);
      setSaved(next);
    } catch (e) {
      report(e);
    } finally {
      setSaving(false);
    }
  }
  function organize(action: PageAction) {
    try {
      const bytes = engine.organize(exportPdf(), index, action);
      clear();
      record({ bytes, edits: {} });
      if (action === "previous") setIndex(index - 1);
      else if (action === "remove") setIndex(Math.min(index, count - 2));
      else if (
        action === "next" ||
        action === "blank" ||
        typeof action !== "string"
      )
        setIndex(index + 1);
    } catch (e) {
      report(e);
    }
  }
  async function addImage(file: Blob, signature = false) {
    try {
      const pic = await bitmap(file);
      const w = Math.min(
        signature ? 180 : width * 0.45,
        (height * 0.6 * pic.pixelWidth) / pic.pixelHeight,
      );
      const h = (w * pic.pixelHeight) / pic.pixelWidth;
      setSign(false);
      setTool("select");
      commit({
        ...pic,
        kind: "image",
        id: id(),
        width: w,
        height: h,
        x: (width - w) / 2,
        y: (height - h) / 2,
      });
    } catch (e) {
      report(e);
    }
  }
  function search(step = 0) {
    try {
      if (!query.trim() || draft) return;
      const list = results ?? engine.find(now.bytes, now.edits, query.trim());
      setResults(list);
      if (!list.length) {
        setSelected(undefined);
        return;
      }
      const i = results ? (hit + step + list.length) % list.length : 0;
      setHit(i);
      setIndex(list[i].index);
      setSelected(list[i].run.id);
      setTool("select");
    } catch (e) {
      report(e);
    }
  }
  function replace(allHits: boolean) {
    if (draft || !results?.length) return;
    try {
      const term = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(term, "gi");
      let next = now;
      for (const { index, run } of allHits ? results : [results[hit]]) {
        const text = run.text.replace(pattern, () => replacement);
        const err = textError(text);
        if (err && !fontData && !run.typeface) throw Error(err);
        const updated = measure(
          { ...run, text, font: err ? "Custom" : run.font },
          fontFamily,
        );
        next = changed(next, index, updated, !text.trim());
      }
      record(next);
      clear();
      setHit(0);
    } catch (e) {
      report(e);
    }
  }
  function extract() {
    try {
      download(
        engine.extract(exportPdf(), index),
        "page-" + (index + 1) + ".pdf",
      );
    } catch (e) {
      report(e);
    }
  }
  function paste(item: Item) {
    if (item.kind === "field" || item.kind === "embedded" || draft) return;
    if (item.width > width || item.height > height) {
      setMessage("This item does not fit on this page.");
      return;
    }
    if (
      item.kind === "text" &&
      item.font !== "Custom" &&
      textError(item.text)
    ) {
      setMessage("Select a compatible font before duplicating this text.");
      return;
    }
    const base = {
      ...item,
      id: id(),
      x: clamp(item.x + 12, width - item.width),
      y: clamp(item.y + 12, height - item.height),
    };
    setTool("select");
    commit(
      base.kind === "text"
        ? { ...base, original: undefined }
        : "annotation" in base
          ? { ...base, annotation: undefined }
          : base,
    );
  }
  function edit(item: Item) {
    if (draft && draft.id !== item.id && !finish()) return;
    setSelected(item.id);
    if (item.kind === "field" && item.checkedValue) {
      commit({
        ...item,
        text: item.text === item.checkedValue ? "Off" : item.checkedValue,
      });
      setSelected(undefined);
    } else if (
      item.kind === "text" ||
      item.kind === "note" ||
      item.kind === "field"
    ) {
      let next: Draft = item;
      if (item.kind === "text") {
        const run =
          tool === "paragraph"
            ? paragraph(
                item,
                all.filter((r): r is TextRun => r.kind === "text"),
                width,
              )
            : item;
        const wrapWidth =
          run.wrapWidth ?? Math.min(width - run.x, run.width + run.size * 0.3);
        next = measure({ ...run, wrapWidth }, fontFamily);
        setSelected(next.id);
        setTool("select");
      }
      setDraftStart(next);
      setDraft(next);
    }
  }
  function point(e: PointerEvent): Point {
    const rect = paper.current!.getBoundingClientRect();
    return {
      x: clamp((e.clientX - rect.left) / scale, width),
      y: clamp((e.clientY - rect.top) / scale, height),
    };
  }
  const marker = tool === "highlight" ? highlight : ink;
  function start(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary || e.target === input.current) return;
    const handle = (e.target as Element).closest<HTMLElement>("[data-handle]")
      ?.dataset.handle;
    if (draft && !handle) {
      finish();
      return;
    }
    e.preventDefault();
    root.current?.focus({ preventScroll: true });
    const at = point(e);
    const target = (e.target as Element).closest<HTMLElement>("[data-id]");
    if (tool === "paragraph") {
      const run = all.find((i) => i.id === target?.dataset.id);
      if (run) edit(run);
      return;
    }
    const under = layers.filter(
      (r) =>
        at.x >= r.x &&
        at.x <= r.x + r.width &&
        at.y >= r.y &&
        at.y <= r.y + r.height,
    );
    const item = handle
      ? current
      : tool === "select"
        ? e.altKey
          ? under.find((i) => i.id !== target?.dataset.id)
          : all.find((i) => i.id === target?.dataset.id)
        : undefined;
    setSelected(item?.id);
    if (tool === "table") {
      if (width < 90 || height < 96) {
        setMessage("Page too small for a table.");
        return;
      }
      const w = Math.min(360, width - 6);
      const table = makeTable(
        clamp(at.x, width - w),
        clamp(at.y, height - 96),
        w,
      );
      commit(table);
      setTool("select");
      requestAnimationFrame(() =>
        paper.current
          ?.querySelector<HTMLTextAreaElement>(
            '[data-id="' + table.id + '"] textarea',
          )
          ?.focus(),
      );
      return;
    }
    if (tool === "text" || tool === "note") {
      const base = {
        x: clamp(at.x, width - 24),
        y: clamp(at.y, height - 20),
        id: id(),
        text: "",
      };
      setDraft(
        tool === "text"
          ? {
              ...base,
              kind: "text",
              size: 16,
              font: fontData ? "Custom" : "Helvetica",
              bold: false,
              italic: false,
              color: "#18243a",
              wrapWidth: Math.min(320, width - base.x),
              width: Math.min(320, width - base.x),
              height: 18,
            }
          : { ...base, kind: "note", width: 20, height: 20, color: "#ffbf21" },
      );
      setTool("select");
      return;
    }
    const v = viewport.current!;
    e.currentTarget.setPointerCapture(e.pointerId);
    gesture.current = {
      at,
      item,
      points: [at],
      scroll: { x: v.scrollLeft, y: v.scrollTop },
      client: { x: e.clientX, y: e.clientY },
      handle,
    };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || !e.isPrimary) return;
    if (tool === "pan") {
      viewport.current!.scrollTo(
        g.scroll.x + g.client.x - e.clientX,
        g.scroll.y + g.client.y - e.clientY,
      );
      return;
    }
    const p = point(e),
      dx = p.x - g.at.x,
      dy = p.y - g.at.y;
    if (Math.hypot(dx, dy) * scale < 3 && g.points.length === 1) return;
    if (g.item) {
      const r = g.item;
      if (r.kind === "field") return;
      setGhost(
        transform(r, g.handle ?? "move", dx, dy, width, height, fontFamily),
      );
    } else if (
      tool !== "table" &&
      tool !== "paragraph" &&
      tool !== "select" &&
      tool !== "text" &&
      tool !== "note"
    ) {
      if (tool === "pen") g.points.push(p);
      const b = bounds(tool === "pen" ? g.points : [g.at, p]);
      setGhost({
        ...b,
        kind: tool === "redact" ? "rectangle" : tool,
        weight,
        color: marker,
        id: "preview",
        points:
          tool === "pen"
            ? g.points.map((v) => ({ x: v.x - b.x, y: v.y - b.y }))
            : undefined,
      });
    }
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || !e.isPrimary) return;
    gesture.current = null;
    setGhost(undefined);
    if (tool === "redact") {
      const final = point(e);
      const drag = Math.hypot(final.x - g.at.x, final.y - g.at.y) * scale >= 3;
      const box = drag
        ? bounds([g.at, final])
        : all.find(
            (i) =>
              i.kind === "text" &&
              g.at.x >= i.x &&
              g.at.x <= i.x + i.width &&
              g.at.y >= i.y &&
              g.at.y <= i.y + i.height,
          );
      if (!box) {
        setMessage("Click editable text or drag across a word.");
        return;
      }
      try {
        const bytes = engine.redact(exportPdf(), index, box);
        clear();
        record({ bytes, edits: {}, redactionPage: index });
        setQuery("");
        setReplacement("");
      } catch (error) {
        report(error);
      }
      return;
    }
    if (ghost) {
      if (
        draft &&
        g.handle &&
        (ghost.kind === "text" || ghost.kind === "note")
      ) {
        setDraft(ghost);
        input.current?.focus({ preventScroll: true });
      } else {
        commit(g.item ? ghost : { ...ghost, id: id() });
        if (!g.item) {
          if (ghost.kind === "rectangle") setTool("select");
          else setSelected(undefined);
        }
      }
    } else if (g.item && !g.handle) edit(g.item);
    else if (
      tool === "underline" ||
      tool === "highlight" ||
      tool === "strikeout"
    ) {
      const r = all.find(
        (i) =>
          i.kind === "text" &&
          g.at.x >= i.x &&
          g.at.x <= i.x + i.width &&
          g.at.y >= i.y &&
          g.at.y <= i.y + i.height,
      );
      if (r) {
        commit({
          kind: tool,
          id: id(),
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
          weight,
          color: marker,
        });
        setSelected(undefined);
      }
    }
  }
  function pos(r: Box) {
    return {
      left: r.x * scale,
      top: r.y * scale,
      width: r.width * scale,
      height: r.height * scale,
    };
  }
  function previewSize(run: TextRun, boxWidth: number) {
    const ratio = run.previewScale ?? 1;
    return {
      width: boxWidth / ratio,
      transform: ratio === 1 ? undefined : `scaleX(${ratio})`,
      transformOrigin: "top left",
    };
  }
  function update(next: Item) {
    const r = next.kind === "text" ? measure(next, fontFamily) : next;
    if (
      !draft &&
      r.kind === "text" &&
      r.font !== "Custom" &&
      textError(r.text)
    ) {
      setMessage("Choose a compatible font first.");
      return;
    }
    if (!draft && r.y + r.height > height + 1) {
      setMessage("This change would extend below the page.");
      return;
    }
    if (draft && (r.kind === "text" || r.kind === "note" || r.kind === "field"))
      setDraft(r);
    else commit(r);
  }
  function button(
    Icon: LucideIcon,
    label: string,
    fn: () => void,
    disabled = false,
    active?: boolean,
    show = false,
  ) {
    return (
      <button
        type="button"
        key={label}
        title={label}
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onClick={fn}
      >
        <Icon size={17} />
        {show && <span>{label}</span>}
      </button>
    );
  }
  const color = current && "color" in current ? current.color : marker;
  const canPaint = current
    ? "color" in current
    : ![
        "select",
        "table",
        "pan",
        "text",
        "note",
        "paragraph",
        "redact",
      ].includes(tool);
  const hint = tools.find((t) => t[0] === tool)![3];
  return (
    <div
      className={"ipe " + className}
      ref={root}
      style={style}
      tabIndex={0}
      aria-label="PDF editor"
      onKeyDown={(e) => {
        if (sign) return;
        const cmd = e.ctrlKey || e.metaKey;
        const key = e.key.toLowerCase();
        if (cmd && key === "s") {
          e.preventDefault();
          void save();
          return;
        }
        if (key === "escape") {
          clear();
          setTool("select");
          setPanel("none");
          return;
        }
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement
        )
          return;
        if (
          cmd &&
          !draft &&
          current &&
          current.kind !== "field" &&
          current.kind !== "embedded" &&
          (key === "c" || key === "d")
        ) {
          e.preventDefault();
          if (key === "d") paste(current);
          else clipboard.current = current;
          return;
        }
        if (cmd && !draft && key === "v" && clipboard.current) {
          e.preventDefault();
          paste(clipboard.current);
          return;
        }
        if (cmd && key === "z") {
          e.preventDefault();
          e.shiftKey ? redo() : undo();
        } else if (cmd && key === "y") {
          e.preventDefault();
          redo();
        } else if (cmd && key === "f") {
          e.preventDefault();
          if (finish()) setPanel("search");
        } else if (
          current &&
          current.kind !== "field" &&
          (key === "delete" || key === "backspace")
        ) {
          e.preventDefault();
          commit(current, true);
        } else if (
          current &&
          current.kind !== "field" &&
          key.startsWith("arrow")
        ) {
          e.preventDefault();
          const delta = e.shiftKey ? 10 : 1;
          const nudge = draft ? update : commit;
          nudge({
            ...current,
            x: clamp(
              current.x +
                delta *
                  (Number(key === "arrowright") - Number(key === "arrowleft")),
              width - current.width,
            ),
            y: clamp(
              current.y +
                delta *
                  (Number(key === "arrowdown") - Number(key === "arrowup")),
              height - current.height,
            ),
          });
        } else if (key === "pagedown" || key === "pageup") {
          e.preventDefault();
          goToPage(index + (key === "pagedown" ? 2 : 0));
        }
      }}
    >
      {!!view?.signatures.length && (
        <details className="ipe-signatures">
          <summary>
            <FileSignature size={15} /> {view.signatures.length} digital
            signature{view.signatures.length === 1 ? "" : "s"} detected. Editing
            may invalidate {view.signatures.length === 1 ? "it" : "them"}.
          </summary>
          <div>
            Signature validity and signer identity have not been verified.
          </div>
          {view.signatures.map((s, i) => (
            <div key={i}>
              Signature {i + 1}
              {s.reason && " · " + s.reason}
              {s.time && " · " + s.time}
            </div>
          ))}
        </details>
      )}
      <div className="ipe-row ipe-header">
        {button(
          Files,
          "Pages",
          () => {
            if (finish()) setPanel(panel === "pages" ? "none" : "pages");
          },
          false,
          panel === "pages",
          true,
        )}
        {button(
          Search,
          "Find",
          () => {
            if (finish()) setPanel(panel === "search" ? "none" : "search");
          },
          false,
          panel === "search",
        )}
        <i />
        {button(Undo2, "Undo", undo, !draft && !past.length)}
        {button(Redo2, "Redo", redo, !future.length)}
        <div className="ipe-spacer" />
        {button(
          ChevronLeft,
          "Previous page",
          () => goToPage(index),
          index === 0,
        )}
        <input
          key={index}
          aria-label="Page number"
          className="ipe-number"
          type="number"
          min="1"
          max={count}
          defaultValue={index + 1}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onBlur={(e) => {
            const n = clamp(+e.target.value, count, 1);
            e.target.value = String(n);
            goToPage(n);
          }}
        />{" "}
        / {count}
        {button(
          ChevronRight,
          "Next page",
          () => goToPage(index + 2),
          index >= count - 1,
        )}
        <i />
        {button(
          Minus,
          "Zoom out",
          () => setZoom(Math.max(0.1, scale / 1.2)),
          scale <= 0.1,
        )}
        <span className="ipe-zoom">{Math.round(scale * 100)}%</span>
        {button(
          Plus,
          "Zoom in",
          () => setZoom(Math.min(5, scale * 1.2)),
          scale >= 5,
        )}
        {button(Maximize, "Fit width", () => setZoom(null))}
        <div className="ipe-spacer" />
        <button
          type="button"
          className="ipe-primary"
          disabled={saving || !view}
          onClick={save}
        >
          <Download size={16} />
          {saving ? "Saving…" : onSave ? "Save" : "Download"}
        </button>
      </div>
      <div className="ipe-row ipe-tools">
        {tools.map(([key, label, Icon]) => (
          <div
            key={key}
            className={
              ["highlight", "pen", "text"].includes(key) ? "ipe-divider" : ""
            }
          >
            {button(Icon, label, () => choose(key), false, tool === key, true)}
          </div>
        ))}
        <i />
        {button(
          ImagePlus,
          "Image",
          () => {
            if (finish()) image.current?.click();
          },
          false,
          undefined,
          true,
        )}
        {button(
          Sign,
          "Sign",
          () => {
            if (finish()) setSign(true);
          },
          false,
          undefined,
          true,
        )}
        <input
          type="file"
          hidden
          ref={image}
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void addImage(file);
            e.target.value = "";
          }}
        />
        <input
          type="file"
          hidden
          ref={merge}
          accept="application/pdf"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file)
              try {
                organize(new Uint8Array(await file.arrayBuffer()));
              } catch (err) {
                report(err);
              }
          }}
        />
      </div>
      {panel === "pages" && (
        <div className="ipe-row">
          {button(RotateCcw, "Rotate left", () => organize("left"))}
          {button(RotateCw, "Rotate right", () => organize("right"))}
          {button(
            ArrowLeft,
            "Move earlier",
            () => organize("previous"),
            !index,
            undefined,
            true,
          )}
          {button(
            ArrowRight,
            "Move later",
            () => organize("next"),
            index === count - 1,
            undefined,
            true,
          )}
          {button(
            FilePlus2,
            "Insert blank",
            () => organize("blank"),
            false,
            undefined,
            true,
          )}
          {button(
            FolderPlus,
            "Insert PDF",
            () => merge.current?.click(),
            false,
            undefined,
            true,
          )}
          {button(Download, "Extract page", extract, false, undefined, true)}
          {button(
            Trash2,
            "Delete page",
            () => organize("remove"),
            count === 1,
            undefined,
            true,
          )}
        </div>
      )}
      {panel === "search" && (
        <div className="ipe-row">
          <input
            aria-label="Find text"
            placeholder="Find text…"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setResults(undefined);
              setHit(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter")
                search(results ? (e.shiftKey ? -1 : 1) : 0);
            }}
          />
          {button(Search, "Search", () => search())}
          {results && (
            <>
              {results.length ? hit + 1 : 0} of {results.length}
              {button(ChevronLeft, "Previous match", () => search(-1))}
              {button(ChevronRight, "Next match", () => search(1))}
              <input
                aria-label="Replacement"
                placeholder="Replace with…"
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
              />
              <button
                type="button"
                disabled={!results.length || !!draft}
                onClick={() => replace(false)}
              >
                Replace run
              </button>
              <button
                type="button"
                disabled={!results.length || !!draft}
                onClick={() => replace(true)}
              >
                Replace all
              </button>
            </>
          )}
          {button(X, "Close search", () => setPanel("none"))}
        </div>
      )}
      <div className="ipe-row ipe-context">
        {current?.kind === "table" && (
          <TableControls table={current} onChange={updateTable} />
        )}
        {current?.kind === "text" && (
          <>
            {googleFonts || fontSources ? (
              <FontPicker
                value={current}
                load={loadTypeface}
                custom={!!fontData}
                googleFonts={googleFonts}
                fontSources={fontSources}
                onChange={update}
              />
            ) : null}
            {button(
              WrapText,
              "Wrap text",
              () =>
                update({
                  ...current,
                  wrapWidth: current.wrapWidth
                    ? 0
                    : Math.min(
                        width - current.x,
                        current.width + current.size * 0.3,
                      ),
                }),
              false,
              !!current.wrapWidth,
            )}
            {!!current.wrapWidth && (
              <label>
                Width{" "}
                <input
                  className="ipe-number"
                  type="number"
                  aria-label="Text width"
                  min={1}
                  max={Math.floor(width - current.x)}
                  key={current.id + "-width"}
                  defaultValue={Math.round(current.wrapWidth)}
                  onChange={(e) => {
                    if (+e.target.value > 0)
                      update({
                        ...current,
                        wrapWidth: clamp(+e.target.value, width - current.x, 1),
                      });
                  }}
                  onBlur={(e) =>
                    (e.target.value = String(Math.round(current.wrapWidth!)))
                  }
                />
              </label>
            )}
            {!googleFonts && !fontSources && (
              <select
                aria-label="Font"
                value={current.font}
                onChange={(e) =>
                  update({
                    ...current,
                    font: e.target.value as TextRun["font"],
                    ...(e.target.value === "Custom"
                      ? { bold: false, italic: false }
                      : {}),
                  })
                }
              >
                <option>Helvetica</option>
                <option>Times</option>
                <option>Courier</option>
                {fontData && <option>Custom</option>}
              </select>
            )}
            <input
              className="ipe-number"
              aria-label="Font size"
              type="number"
              min={1}
              max={500}
              key={current.id}
              defaultValue={+current.size.toFixed(2)}
              onChange={(e) => {
                if (+e.target.value > 0)
                  update({ ...current, size: Math.min(+e.target.value, 500) });
              }}
            />
            {button(
              Bold,
              "Bold",
              () => update({ ...current, bold: !current.bold }),
              current.font === "Custom",
              current.bold,
            )}
            {button(
              Italic,
              "Italic",
              () => update({ ...current, italic: !current.italic }),
              current.font === "Custom",
              current.italic,
            )}
            <i />
            {(
              [
                ["left", AlignLeft],
                ["center", AlignCenter],
                ["right", AlignRight],
              ] as const
            ).map(([align, Icon]) =>
              button(
                Icon,
                "Align " + align,
                () =>
                  update({
                    ...current,
                    align,
                    wrapWidth: current.wrapWidth || current.width,
                  }),
                false,
                (current.align ?? "left") === align,
              ),
            )}
          </>
        )}
        {canPaint && (
          <input
            type="color"
            aria-label="Color"
            value={color}
            onChange={(e) => {
              if (current && "color" in current)
                update({ ...current, color: e.target.value });
              else
                (tool === "highlight" ? setHighlight : setInk)(e.target.value);
            }}
          />
        )}
        {["pen", "rectangle"].includes(current?.kind ?? tool) && (
          <label>
            Stroke{" "}
            <input
              type="range"
              min={1}
              max={14}
              aria-label="Stroke width"
              value={current && "weight" in current ? current.weight : weight}
              onChange={(e) => {
                if (current && "weight" in current)
                  update({ ...current, weight: +e.target.value });
                else setWeight(+e.target.value);
              }}
            />
          </label>
        )}
        {current ? (
          <>
            {draft ? (
              <>
                {button(
                  Check,
                  "Apply",
                  () => finish(true),
                  false,
                  undefined,
                  true,
                )}
                {button(X, "Cancel", clear)}
              </>
            ) : (
              current.kind !== "field" &&
              current.kind !== "embedded" &&
              button(Copy, "Duplicate", () => paste(current))
            )}
            {current.kind !== "field"
              ? button(Trash2, "Delete", () => commit(current, true))
              : current.name}
            {current.kind === "table" && (
              <span>Tab to advance · Paste a spreadsheet</span>
            )}
          </>
        ) : (
          <span>{hint}</span>
        )}
      </div>
      {tool === "redact" && (
        <div className="ipe-redact-warning" role="note">
          Basic text removal only. Images, annotations, metadata and hidden data
          can remain. Do not use for confidential documents.
        </div>
      )}
      {message && (
        <div role="alert">
          {message}
          {button(X, "Dismiss", () => setMessage(""))}
        </div>
      )}
      <div ref={viewport} className="ipe-viewport">
        <PageStack
          engine={engine}
          bytes={now.bytes}
          edits={now.edits}
          sizes={stacked ? sizes : []}
          scale={scale}
          index={index}
          jump={jump}
          viewport={viewport}
          activate={activatePage}
        >
          {preview instanceof Error ? (
            <div role="alert">{preview.message}</div>
          ) : (
            <div
              className="ipe-paper"
              ref={paper}
              style={{
                width: width * scale,
                height: height * scale,
                touchAction: tool === "select" ? "pan-x pan-y" : "none",
                cursor:
                  tool === "select"
                    ? "default"
                    : tool === "pan"
                      ? "grab"
                      : tool === "text"
                        ? "text"
                        : "crosshair",
              }}
              onPointerDown={start}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={() => {
                gesture.current = null;
                setGhost(undefined);
              }}
            >
              <canvas ref={canvas} />
              {all.map(
                (t) =>
                  t.kind === "table" && (
                    <TableGrid
                      key={t.id}
                      table={t}
                      scale={scale}
                      edit={tool === "select" && !draft}
                      select={() => setSelected(t.id)}
                      change={updateTable}
                      report={setMessage}
                    />
                  ),
              )}
              {tool === "select" && current && current.kind !== "field" && (
                <Handles item={ghost ?? current} scale={scale} />
              )}
              {(tool === "select" || tool === "paragraph") &&
                layers
                  .filter(
                    (r) =>
                      r.kind !== "table" &&
                      (tool === "select" || r.kind === "text"),
                  )
                  .map((r) => (
                    <button
                      type="button"
                      key={r.id}
                      data-id={r.id}
                      data-selected={selected === r.id || undefined}
                      className={"ipe-target ipe-" + r.kind}
                      style={pos(r)}
                      aria-label={
                        r.kind === "field"
                          ? r.name
                          : "text" in r
                            ? r.text
                            : r.kind
                      }
                      title={"text" in r ? r.text : r.kind}
                      onClick={(e) => {
                        if (e.detail === 0) edit(r);
                      }}
                      onFocus={() => {
                        if (!draft) setSelected(r.id);
                      }}
                    >
                      {r.kind === "note" && (
                        <StickyNote
                          size="100%"
                          color="#664c00"
                          fill={r.color}
                        />
                      )}
                    </button>
                  ))}
              {ghost && (
                <div
                  className="ipe-ghost"
                  style={{
                    ...pos(ghost),
                    outlineColor: "color" in ghost ? ghost.color : ink,
                    background:
                      tool === "redact"
                        ? "#000a"
                        : ghost.kind === "highlight"
                          ? ghost.color + "66"
                          : "transparent",
                  }}
                >
                  {ghost.kind === "text" && (
                    <div
                      style={{
                        ...previewSize(ghost, ghost.width * scale),
                        fontFamily: family(ghost, fontFamily),
                        color: ghost.color,
                        fontSize: ghost.size * scale,
                        fontWeight: ghost.bold ? "bold" : "normal",
                        fontStyle: ghost.italic ? "italic" : "normal",
                        textAlign: ghost.align,
                        lineHeight: ghost.leading ?? 1.2,
                        whiteSpace: "pre",
                        background: "#ffffffee",
                      }}
                    >
                      {ghost.lines?.join("\n") ?? ghost.text}
                    </div>
                  )}
                  {ghost.kind === "pen" && (
                    <svg
                      width="100%"
                      height="100%"
                      style={{ overflow: "visible" }}
                    >
                      <polyline
                        fill="none"
                        points={ghost.points
                          ?.map((p) => p.x * scale + "," + p.y * scale)
                          .join(" ")}
                        stroke={ghost.color}
                        strokeWidth={ghost.weight * scale}
                      />
                    </svg>
                  )}
                </div>
              )}
              {draft && (
                <textarea
                  aria-label={
                    draft.kind === "text"
                      ? "Edit text"
                      : draft.kind === "field"
                        ? draft.name
                        : "Comment"
                  }
                  ref={input}
                  wrap={
                    draft.kind === "text" && (draft.lines?.length ?? 0) > 1
                      ? "soft"
                      : "off"
                  }
                  placeholder={
                    draft.kind === "note" ? "Add a comment…" : "Type here"
                  }
                  value={draft.text}
                  style={
                    draft.kind === "text"
                      ? {
                          ...pos(draft),
                          visibility: ghost ? "hidden" : "visible",
                          lineHeight: draft.leading ?? 1.2,
                          textAlign: draft.align,
                          overflowWrap: "anywhere",
                          ...previewSize(
                            draft,
                            draft.wrapWidth
                              ? draft.wrapWidth * scale
                              : Math.min(
                                  (width - draft.x) * scale,
                                  Math.max(100, (draft.width + 8) * scale),
                                ),
                          ),
                          height: (draft.height + 0.25 * draft.size) * scale,
                          fontSize: draft.size * scale,
                          fontFamily: family(draft, fontFamily),
                          color: draft.color,
                          fontWeight: draft.bold ? "bold" : "normal",
                          fontStyle: draft.italic ? "italic" : "normal",
                        }
                      : draft.kind === "field"
                        ? {
                            ...pos(draft),
                            visibility: ghost ? "hidden" : "visible",
                            fontSize: Math.min(18, draft.height * 0.72) * scale,
                          }
                        : {
                            left: clamp(draft.x * scale, width * scale - 200),
                            top: clamp(draft.y * scale, height * scale - 100),
                            width: 200,
                            height: 100,
                            padding: 8,
                            background: "#fff3b9",
                          }
                  }
                  onChange={(e) => update({ ...draft, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      finish(true);
                      root.current?.focus({ preventScroll: true });
                    }
                  }}
                />
              )}
            </div>
          )}
        </PageStack>
      </div>
      <div className="ipe-status" role="status">
        {draft
          ? (draft.kind === "text" && draft.sources
              ? draft.sources.length + " runs grouped · "
              : "") +
            "Enter to apply · Shift + Enter for a new line · Esc to cancel"
          : !view
            ? "Page unavailable"
            : !view.runs.length
              ? "No editable text detected on this page. You can still add text and marks."
              : saved !== now
                ? "Unsaved changes"
                : "Ready"}
        <span>
          {index + 1} / {count}
        </span>
      </div>
      {sign && (
        <Signature
          onClose={() => setSign(false)}
          onApply={(b) => void addImage(b, true)}
        />
      )}
    </div>
  );
});
