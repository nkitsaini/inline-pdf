import { StrictMode, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { PdfEditor } from "../src/index.js";
import "../src/style.css";
async function sample() {
  const doc = await PDFDocument.create();
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const blue = rgb(0.15, 0.31, 0.74),
    navy = rgb(0.08, 0.15, 0.26);
  for (const i of [1, 2]) {
    const p = doc.addPage([612, 792]);
    const line = (
      text: string,
      y: number,
      size = 13,
      font = sans,
      color = navy,
      x = 56,
    ) => p.drawText(text, { x, y, size, font, color });
    line("STUDIO NOTES     /     0" + i, 726, 10, bold, blue);
    p.drawLine({
      start: { x: 56, y: 710 },
      end: { x: 556, y: 710 },
      thickness: 1,
      color: blue,
    });
    line(
      i === 1 ? "A garden for everyone" : "A season in bloom",
      640,
      37,
      serif,
    );
    line(
      i === 1
        ? "A neighborhood project proposal"
        : "Planting and care schedule",
      610,
      16,
      sans,
      blue,
    );
    line("Overview", 553, 15, bold);
    line("The courtyard will open to visitors in May.", 526);
    line(
      "Raised beds, shaded benches and a walking path will fill the space.",
      505,
    );
    p.drawRectangle({
      x: 56,
      y: 354,
      width: 500,
      height: 110,
      color: rgb(0.93, 0.955, 1),
    });
    line("Next steps", 428, 15, bold, blue, 74);
    line(
      "Review the planting plan and confirm the opening date.",
      398,
      13,
      sans,
      navy,
      74,
    );
    line("Project lead", 293, 12, bold);
    line("Approved by", 293, 12, bold, navy, 322);
    for (const x of [56, 322])
      p.drawLine({
        start: { x, y: 225 },
        end: { x: x + 205, y: 225 },
        thickness: 0.6,
        color: navy,
      });
    line("COMMUNITY GARDEN", 56, 10, bold, blue);
    line(String(i), 56, 10, sans, navy, 548);
  }
  return doc.save();
}
function App({ example }: { example: Uint8Array }) {
  const [src, setSrc] = useState<File | Uint8Array>(example);
  const file = useRef<HTMLInputElement>(null);
  const dirty = useRef(false);
  const [blank, setBlank] = useState(false);
  function show(next: File | Uint8Array, isBlank = false) {
    if (!dirty.current || confirm("Discard unsaved changes?")) {
      setSrc(next);
      setBlank(isBlank);
    }
  }
  return (
    <>
      <header>
        <strong>Inline PDF</strong>
        <span>
          {src instanceof File
            ? src.name
            : blank
              ? "Untitled.pdf"
              : "Garden proposal.pdf"}
        </span>
        <a
          href="https://github.com/nkitsaini/inline-pdf"
          target="_blank"
          rel="noreferrer"
        >
          GitHub
        </a>
        {src !== example && (
          <button onClick={() => show(example)}>Sample</button>
        )}
        <button
          onClick={async () => {
            const doc = await PDFDocument.create();
            doc.addPage([612, 792]);
            show(await doc.save(), true);
          }}
        >
          New PDF
        </button>
        <button onClick={() => file.current?.click()}>Open PDF</button>
        <input
          ref={file}
          type="file"
          accept="application/pdf"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) show(f);
          }}
        />
      </header>
      <PdfEditor
        src={src}
        fileName={
          src instanceof File
            ? src.name.replace(/\.pdf$/i, "") + "-edited.pdf"
            : blank
              ? "untitled.pdf"
              : "garden-proposal.pdf"
        }
        googleFonts
        onChange={(v) => (dirty.current = v)}
        style={{ height: "calc(100dvh - 86px)" }}
      />
    </>
  );
}
sample().then((example) =>
  createRoot(document.getElementById("demo")!).render(
    <StrictMode>
      <App example={example} />
    </StrictMode>,
  ),
);
