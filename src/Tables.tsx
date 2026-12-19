import { useRef } from "react";
import { textError, type TableItem } from "./engine.js";
import { wrapLines } from "./layout.js";
import { id } from "./helpers.js";

export function layoutTable(t: TableItem): TableItem {
  const context = document.createElement("canvas").getContext("2d")!;
  const width = t.width / t.cells[0].length - 11;
  const lines = t.cells.map((row, i) => {
    context.font =
      (t.header && !i ? "bold " : "") + t.size + "px Arial, sans-serif";
    return row.map((cell) =>
      wrapLines(cell, width, (s) => context.measureText(s).width),
    );
  });
  const rows = lines.map((row) =>
    Math.max(
      t.minHeight / lines.length,
      11 + t.size * 1.2 * Math.max(...row.map((cell) => cell.length)),
    ),
  );
  return { ...t, rows, lines, height: rows.reduce((a, b) => a + b, 0) };
}
export function makeTable(x: number, y: number, width: number) {
  return layoutTable({
    kind: "table",
    id: id(),
    x,
    y,
    width,
    height: 0,
    size: 12,
    minHeight: 96,
    header: true,
    color: "#97a7c0",
    rows: [],
    lines: [],
    cells: Array.from({ length: 3 }, () => ["", "", ""]),
  });
}
export function TableGrid({
  table: t,
  scale,
  edit,
  select,
  change,
  report,
}: {
  table: TableItem;
  scale: number;
  edit: boolean;
  select: () => void;
  change: (t: TableItem, merge: boolean) => void;
  report: (s: string) => void;
}) {
  const last = useRef<TableItem | undefined>(undefined);
  const columns = t.cells[0].length;
  const grid = useRef<HTMLDivElement>(null);
  function write(row: number, col: number, values: string[][], paste = false) {
    const error = textError(values.flat().join(""));
    if (error) {
      report(error);
      return;
    }
    const rows = Math.max(t.cells.length, row + values.length);
    const cols = Math.max(
      columns,
      col + Math.max(...values.map((v) => v.length)),
    );
    if (rows > 50 || cols > 16 || cols * 28 > t.width) {
      report(
        "The pasted range is too wide or too tall. Resize the table or paste fewer cells.",
      );
      return;
    }
    const cells = Array.from({ length: rows }, (_, i) =>
      Array.from(
        { length: cols },
        (_, j) => values[i - row]?.[j - col] ?? t.cells[i]?.[j] ?? "",
      ),
    );
    const next = layoutTable({ ...t, cells });
    change(next, !paste && last.current === t);
    last.current = next;
  }
  return (
    <div
      className="ipe-table"
      ref={grid}
      data-id={t.id}
      role="grid"
      aria-label="Table"
      style={{
        left: t.x * scale,
        top: t.y * scale,
        width: t.width * scale,
        height: t.height * scale,
        pointerEvents: edit ? "auto" : "none",
        borderColor: t.color,
      }}
    >
      {t.cells.map((row, i) => (
        <div role="row" key={i} style={{ height: t.rows[i] * scale }}>
          {row.map((cell, j) => (
            <textarea
              aria-label={`Row ${i + 1} column ${j + 1}`}
              key={j}
              value={cell}
              readOnly={!edit}
              tabIndex={edit ? 0 : -1}
              style={{
                padding: 5 * scale,
                fontSize: t.size * scale,
                fontWeight: t.header && !i ? 700 : 400,
                background: t.header && !i ? "#e9eef8" : "white",
                borderColor: t.color,
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onFocus={() => {
                select();
                last.current = undefined;
              }}
              onChange={(e) => write(i, j, [[e.target.value]])}
              onPaste={(e) => {
                const raw = e.clipboardData.getData("text/plain");
                if (!raw.includes("\t")) return;
                e.preventDefault();
                write(
                  i,
                  j,
                  raw
                    .replace(/\r/g, "")
                    .replace(/\n$/, "")
                    .split("\n")
                    .map((r) => r.split("\t")),
                  true,
                );
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  grid.current
                    ?.querySelectorAll("textarea")
                    [(i + 1) * columns + j]?.focus();
                }
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
export function TableControls({
  table: t,
  onChange,
}: {
  table: TableItem;
  onChange: (t: TableItem) => void;
}) {
  const rows = t.cells.length,
    cols = t.cells[0].length;
  const resize = (nr: number, nc: number) => {
    const cells = Array.from({ length: nr }, (_, i) =>
      Array.from({ length: nc }, (_, j) => t.cells[i]?.[j] ?? ""),
    );
    onChange(
      layoutTable({ ...t, cells, minHeight: (t.minHeight * nr) / rows }),
    );
  };
  return (
    <>
      <span>Rows</span>
      <button
        type="button"
        aria-label="Remove last row"
        disabled={rows === 1}
        onClick={() => resize(rows - 1, cols)}
      >
        −
      </button>
      {rows}
      <button
        type="button"
        aria-label="Add row"
        disabled={rows >= 50}
        onClick={() => resize(rows + 1, cols)}
      >
        +
      </button>
      <span>Columns</span>
      <button
        type="button"
        aria-label="Remove last column"
        disabled={cols === 1}
        onClick={() => resize(rows, cols - 1)}
      >
        −
      </button>
      {cols}
      <button
        type="button"
        aria-label="Add column"
        disabled={cols >= 16 || (cols + 1) * 28 > t.width}
        onClick={() => resize(rows, cols + 1)}
      >
        +
      </button>
      <button
        type="button"
        aria-pressed={t.header}
        onClick={() => onChange(layoutTable({ ...t, header: !t.header }))}
      >
        Header
      </button>
      <select
        aria-label="Cell font size"
        value={t.size}
        onChange={(e) =>
          onChange(layoutTable({ ...t, size: Number(e.target.value) }))
        }
      >
        {[8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24].map((n) => (
          <option key={n} value={n}>
            {n} pt
          </option>
        ))}
      </select>
    </>
  );
}
