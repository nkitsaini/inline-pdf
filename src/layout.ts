import type { TextRun } from "./engine.js";

// Keep the original string for searching and editing. Only the painted lines
// contain soft breaks, so widening the box can pull words back up.
export function wrapLines(
  text: string,
  width: number,
  measure: (s: string) => number,
) {
  const lines: string[] = [];
  for (const hard of text.split("\n")) {
    let line = "";
    for (const token of hard.match(/\s+|\S+/gu) ?? []) {
      if (!token.trim()) {
        line += token;
        continue;
      }
      if (line.trim() && measure(line + token) > width) {
        lines.push(line.trimEnd());
        line = "";
      }
      if (measure(token) <= width) {
        line += token;
        continue;
      }
      const segments =
        typeof Intl.Segmenter === "function"
          ? Array.from(
              new Intl.Segmenter(undefined, {
                granularity: "grapheme",
              }).segment(token),
              (v) => v.segment,
            )
          : Array.from(token);
      for (const ch of segments) {
        if (line && measure(line + ch) > width) {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
    }
    lines.push(line);
  }
  return lines;
}

// Only combine nearby runs of the same style. Separate fragments on the
// same baseline first so a neighboring column cannot become the next line.
export function paragraph(
  anchor: TextRun,
  runs: TextRun[],
  pageWidth: number,
): TextRun {
  if ((anchor.lines?.length ?? 0) > 1 || anchor.text.includes("\n"))
    return anchor;
  const em = anchor.size;
  const similar = runs
    .filter(
      (r) =>
        (r.lines?.length ?? 0) <= 1 &&
        !r.text.includes("\n") &&
        r.font === anchor.font &&
        r.typeface === anchor.typeface &&
        r.bold === anchor.bold &&
        r.italic === anchor.italic &&
        r.color === anchor.color &&
        Math.abs(r.size - em) < 0.05 * em,
    )
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: TextRun[][] = [];
  for (const run of similar) {
    const row = rows.at(-1);
    if (row && Math.abs(run.y - row[0].y) < em * 0.22) row.push(run);
    else rows.push([run]);
  }
  const blocks: {
    x: number;
    y: number;
    right: number;
    text: string;
    parts: TextRun[];
  }[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let prev: (typeof blocks)[number] | undefined;
    for (const r of row) {
      if (
        prev &&
        r.x - prev.right <= em * 0.85 &&
        r.x >= prev.right - em * 0.2
      ) {
        const space =
          r.x - prev.right > em * 0.14 &&
          !/\s$/.test(prev.text) &&
          !/^\s/.test(r.text);
        prev.text += (space ? " " : "") + r.text;
        prev.parts.push(r);
        prev.right = r.x + r.width;
      } else {
        prev = {
          x: r.x,
          y: r.y,
          right: r.x + r.width,
          text: r.text,
          parts: [r],
        };
        blocks.push(prev);
      }
    }
  }
  const center = blocks.find((b) => b.parts.includes(anchor));
  if (!center) return anchor;
  const aligned = blocks.filter((b) => Math.abs(b.x - center.x) < em * 0.8);
  let start = aligned.indexOf(center),
    end = start;
  const near = (i: number) => {
    const dy = aligned[i + 1].y - aligned[i].y;
    return dy >= em * 0.84 && dy <= em * 1.75;
  };
  while (start > 0 && near(start - 1)) start--;
  while (end + 1 < aligned.length && near(end)) end++;
  const group = aligned.slice(start, end + 1);
  const sources = group.flatMap((b) => b.parts);
  if (sources.length === 1) return anchor;
  const first = sources[0];
  const width = Math.min(
    pageWidth - first.x,
    Math.max(...group.map((b) => b.right)) - first.x + em * 0.3,
  );
  const leading =
    group.length > 1
      ? (group.at(-1)!.y - group[0].y) / (group.length - 1) / em
      : 1.2;
  return {
    ...first,
    text: group.map((b) => b.text.trim()).join(" "),
    sources,
    width,
    wrapWidth: width,
    leading,
    height: em * (1.1 + leading * (group.length - 1)),
  };
}
