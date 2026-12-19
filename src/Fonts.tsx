import { useEffect, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import type { TextRun, Typeface } from "./engine.js";
import { loadSubsetter, subset } from "./subset.js";
import { id } from "./helpers.js";

export type FontSources = Record<string, Record<string, string>>;
export type FontOptions = {
  googleFonts?: boolean | readonly string[];
  fontSources?: FontSources;
};
type Entry = { family: string; files: Record<string, string> };
const popular = [
  "Inter",
  "Roboto",
  "Lato",
  "Poppins",
  "Montserrat",
  "Merriweather",
  "Open Sans",
  "Playfair Display",
  "Oswald",
  "Source Sans 3",
  "Nunito",
  "Lora",
];
async function choices({ googleFonts, fontSources }: FontOptions) {
  const catalog = new Map<string, Entry>();
  if (googleFonts) {
    const {
      default: { items },
    } = await import("@expo-google-fonts/font-directory");
    const allow =
      googleFonts === true
        ? null
        : new Set(googleFonts.map((s) => s.toLowerCase()));
    for (const row of items) {
      if (allow && !allow.has(row.family.toLowerCase())) continue;
      const files = Object.fromEntries(
        Object.entries(row.files).filter(
          ([, v]) =>
            v.startsWith("https://fonts.gstatic.com/") && v.endsWith(".ttf"),
        ),
      );
      if (Object.keys(files).length)
        catalog.set(row.family, { family: row.family, files });
    }
  }
  for (const [family, files] of Object.entries(fontSources ?? {}))
    if (Object.keys(files).length) catalog.set(family, { family, files });
  const order = (name: string) =>
    popular.includes(name) ? popular.indexOf(name) : 100;
  return [...catalog.values()].sort(
    (a, b) =>
      order(a.family) - order(b.family) || a.family.localeCompare(b.family),
  );
}
function label(key: string) {
  const weight = parseInt(key) || 400;
  return (
    ((
      {
        100: "Thin",
        200: "Extra light",
        300: "Light",
        400: "Regular",
        500: "Medium",
        600: "Semibold",
        700: "Bold",
        800: "Extra bold",
        900: "Black",
      } as Record<number, string>
    )[weight] ?? weight) + (key.includes("italic") ? " italic" : "")
  );
}
const bytes = new Map<string, Promise<Uint8Array>>();
async function getFile(url: string) {
  const key = new URL(url, document.baseURI).href;
  if (!bytes.has(key)) {
    const task = fetch(key, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "force-cache",
    })
      .then(async (res) => {
        if (!res.ok) throw Error("Font download failed");
        const data = new Uint8Array(await res.arrayBuffer());
        if (
          data.length < 12 ||
          new DataView(data.buffer).getUint32(0) !== 65536
        )
          throw Error("Expected a static TrueType file");
        return data;
      })
      .catch((error) => {
        bytes.delete(key);
        throw error;
      });
    if (bytes.size >= 16) bytes.delete(bytes.keys().next().value!);
    bytes.set(key, task);
  }
  return bytes.get(key)!;
}
export function useTypefaceLoader() {
  const loaded = useRef(new Map<string, Typeface>());
  const faces = useRef(new Set<FontFace>());
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      for (const face of faces.current) document.fonts.delete(face);
      faces.current.clear();
      loaded.current.clear();
    };
  }, []);
  return async (entry: Entry, variant: string) => {
    const key = entry.files[variant];
    const existing = loaded.current.get(key);
    if (existing) return existing;
    const data = await getFile(key);
    const face = await new FontFace("ipe" + id(), new Uint8Array(data)).load();
    if (!active.current) throw Error("Editor closed");
    document.fonts.add(face);
    faces.current.add(face);
    const hb = key.startsWith("https://fonts.gstatic.com/")
      ? await loadSubsetter().catch(() => undefined)
      : undefined;
    const result = {
      css: face.family,
      data,
      family: entry.family,
      variant,
      subset: hb ? (text: string) => subset(hb, data, text) : undefined,
    };
    loaded.current.set(key, result);
    return result;
  };
}
type Props = FontOptions & {
  value: TextRun;
  custom: boolean;
  load: ReturnType<typeof useTypefaceLoader>;
  onChange: (r: TextRun) => void;
};
export function FontPicker({
  value,
  custom,
  googleFonts,
  fontSources,
  load,
  onChange,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState<Entry>();
  const [preview, setPreview] = useState<Typeface>();
  const [limit, setLimit] = useState(50);
  const request = useRef(0);
  const current = value.typeface;
  function close() {
    request.current++;
    dialog.current?.close();
  }
  async function open() {
    const token = ++request.current;
    setError("");
    setQuery("");
    setLimit(50);
    setBusy(true);
    setPreview(current);
    setChoice(undefined);
    dialog.current!.showModal();
    try {
      const rows = await choices({ googleFonts, fontSources });
      if (token !== request.current) return;
      setEntries(rows);
      setChoice(rows.find((r) => r.family === current?.family));
    } catch {
      if (token === request.current)
        setError("Unable to load the font catalog. Reopen to retry.");
    } finally {
      if (token === request.current) setBusy(false);
    }
  }
  async function select(
    entry: Entry,
    variant = entry.files.regular ? "regular" : Object.keys(entry.files)[0],
  ) {
    const token = ++request.current;
    setBusy(true);
    setChoice(entry);
    setPreview(undefined);
    setError("");
    try {
      const result = await load(entry, variant);
      if (token === request.current) setPreview(result);
    } catch {
      if (token === request.current)
        setError(
          "Could not load this font. Check the connection or try another face.",
        );
    } finally {
      if (token === request.current) setBusy(false);
    }
  }
  const matches = entries.filter((row) =>
    row.family.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <button
        type="button"
        className="ipe-font-trigger"
        title="Choose font"
        aria-label="Choose font"
        onClick={open}
      >
        <span>
          {current?.family ?? value.font}
          {current && " · " + label(current.variant)}
        </span>
        <ChevronDown size={14} />
      </button>
      <dialog
        ref={dialog}
        className="ipe-fonts"
        aria-label="Choose font"
        onKeyDown={(e) => e.stopPropagation()}
        onCancel={close}
        onClick={(e) => {
          if (e.target === dialog.current) {
            const b = dialog.current.getBoundingClientRect();
            if (
              e.clientX < b.left ||
              e.clientX > b.right ||
              e.clientY < b.top ||
              e.clientY > b.bottom
            )
              close();
          }
        }}
      >
        <div className="ipe-font-heading">
          <strong>Choose font</strong>
          <button type="button" aria-label="Close fonts" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <div className="ipe-font-local">
          {(
            [
              "Helvetica",
              "Times",
              "Courier",
              ...(custom ? ["Custom"] : []),
            ] as TextRun["font"][]
          ).map((font) => (
            <button
              key={font}
              type="button"
              aria-pressed={!current && value.font === font}
              onClick={() => {
                onChange({
                  ...value,
                  font,
                  typeface: undefined,
                  bold: font !== "Custom" && value.bold,
                  italic: font !== "Custom" && value.italic,
                });
                close();
              }}
            >
              {font}
            </button>
          ))}
        </div>
        <label className="ipe-font-search">
          <Search size={16} />
          <input
            autoFocus
            placeholder="Search fonts"
            aria-label="Search fonts"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(50);
              const list = dialog.current?.querySelector(".ipe-font-list");
              if (list) list.scrollTop = 0;
            }}
          />
        </label>
        <div className="ipe-font-list">
          {matches.slice(0, limit).map((row) => (
            <button
              type="button"
              onClick={() => select(row)}
              key={row.family}
              aria-pressed={choice === row}
            >
              {row.family}
            </button>
          ))}
          {matches.length > limit && (
            <button type="button" onClick={() => setLimit(limit + 100)}>
              Show more
            </button>
          )}
          {!matches.length && !busy && "No matching fonts"}
        </div>
        <div className="ipe-font-preview" aria-live="polite">
          {error ||
            (busy ? (
              "Loading…"
            ) : preview ? (
              <span style={{ fontFamily: preview.css }}>
                {value.text.slice(0, 90) ||
                  "The quick brown fox jumps over the lazy dog"}
              </span>
            ) : (
              "Choose a family to preview it"
            ))}
        </div>
        <div className="ipe-font-heading">
          {choice && preview ? (
            <select
              aria-label="Font variant"
              value={preview.variant}
              onChange={(e) => select(choice, e.target.value)}
            >
              {Object.keys(choice.files)
                .sort((a, b) => (parseInt(a) || 400) - (parseInt(b) || 400))
                .map((v) => (
                  <option key={v} value={v}>
                    {label(v)}
                  </option>
                ))}
            </select>
          ) : (
            <span>{matches.length} families</span>
          )}
          <button
            type="button"
            className="ipe-primary"
            disabled={busy || !preview}
            onClick={() => {
              if (preview)
                onChange({
                  ...value,
                  font: "Custom",
                  typeface: preview,
                  bold: false,
                  italic: false,
                });
              close();
            }}
          >
            Use font
          </button>
        </div>
        {googleFonts && (
          <small>
            Google font files load from Google when previewed. Document text
            stays here.
          </small>
        )}
      </dialog>
    </>
  );
}
