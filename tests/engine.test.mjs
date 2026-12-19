import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PDFDocument, degrees } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createEngine } from "../dist/engine.js";
const engine = await createEngine(fs.readFileSync("dist/pdfium.wasm").buffer);
async function sample() {
  const doc = await PDFDocument.create();
  const p = doc.addPage([600, 700]);
  p.drawText("Replace this", { x: 45, y: 640, size: 16 });
  p.drawText("Delete me", { x: 50, y: 550, size: 20 });
  p.drawText("Stay", { x: 50, y: 450, size: 20 });
  doc.addPage([500, 400]).setRotation(degrees(90));
  return doc.save();
}
test("real replacement, removal and markup", async () => {
  const src = await sample();
  const view = engine.render(src, 0, [], 1);
  const changes = [
    { ...view.runs[0], text: "Résumé €" },
    { kind: "delete", original: 1, id: "t1" },
    {
      kind: "highlight",
      x: 45,
      y: 230,
      width: 60,
      height: 25,
      color: "#ffff00",
    },
  ];
  const bytes = engine.save(src, { 0: changes });
  const pdf = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const page = await pdf.getPage(1);
  const text = (await page.getTextContent()).items
    .map((i) => i.str)
    .filter(Boolean);
  assert.deepEqual(text.sort(), ["Stay", "Résumé €"].sort());
  assert.equal((await page.getAnnotations())[0].subtype, "Highlight");
  const result = engine.render(bytes, 0, [], 1);
  assert.equal(result.runs.length, 2);
});
test("organize, merge, rotate, add visible text to rotated page", async () => {
  let src = await sample();
  const read = (i) => engine.render(src, i, [], 1);
  src = engine.organize(src, 0, "next");
  assert.equal(read(1).runs.length, 3);
  src = engine.organize(src, 1, "previous");
  assert.equal(read(0).runs.length, 3);
  const text = { ...read(0).runs[0], original: undefined, text: "Inserted" };
  src = engine.save(src, { 1: [text] });
  assert.equal(read(1).runs[0].x, text.x);
  assert.equal(read(1).runs[0].y, text.y);
  src = engine.organize(src, 0, "right");
  assert.equal(read(0).width, 700);
  src = engine.organize(src, 1, "blank");
  assert.equal(read(2).count, 3);
  src = engine.organize(src, 1, "remove");
  src = engine.organize(src, 0, await sample());
  assert.equal(read(1).count, 4);
  assert.equal(engine.find(src, {}, "replace").length, 1);
});
test("images, notes and ink", async () => {
  const src = await sample();
  const box = {
    x: 10,
    y: 10,
    width: 24,
    height: 24,
    color: "#3377ee",
    weight: 3,
  };
  const bytes = engine.save(src, {
    0: [
      {
        ...box,
        kind: "image",
        pixelWidth: 1,
        pixelHeight: 1,
        pixels: new Uint8ClampedArray([255, 0, 0, 255]),
      },
      { ...box, x: 100, kind: "note", text: "Review" },
      {
        ...box,
        x: 200,
        kind: "pen",
        points: [
          { x: 0, y: 0 },
          { x: 24, y: 24 },
        ],
      },
    ],
  });
  const result = engine.render(bytes, 0, [], 1);
  assert.deepEqual(
    [...result.pixels.slice(4 * 12020, 4 * 12020 + 4)],
    [255, 0, 0, 255],
  );
  const pdf = await getDocument({ data: bytes, verbosity: 0 }).promise;
  const ann = (await (await pdf.getPage(1)).getAnnotations())[0];
  assert.equal(ann.contentsObj.str, "Review");
});
test("fill AcroForm text and checkbox, reopen in another reader", async () => {
  const doc = await PDFDocument.create(),
    p = doc.addPage();
  const field = doc.getForm().createTextField("Name");
  field.addToPage(p, { x: 30, y: 30, width: 100, height: 30 });
  doc
    .getForm()
    .createCheckBox("Agree")
    .addToPage(p, { x: 30, y: 70, width: 15, height: 15 });
  const src = await doc.save();
  const [name, box] = engine.render(src, 0, [], 1).annotations;
  const bytes = engine.save(src, {
    0: [
      { ...name, text: "Example" },
      { ...box, text: box.checkedValue },
    ],
  });
  const form = (await PDFDocument.load(bytes)).getForm();
  assert.equal(form.getTextField("Name").getText(), "Example");
  assert(form.getCheckBox("Agree").isChecked());
});
test("edit previously saved images and annotations", async () => {
  const box = {
    x: 10,
    y: 10,
    width: 24,
    height: 24,
    color: "#3377ee",
    weight: 3,
  };
  const src = engine.save(await sample(), {
    0: [
      {
        ...box,
        kind: "image",
        pixelWidth: 1,
        pixelHeight: 1,
        pixels: new Uint8ClampedArray([0, 255, 0, 255]),
      },
      { ...box, x: 100, kind: "note", text: "Review" },
      { ...box, x: 200, kind: "highlight" },
    ],
  });
  const [image, note, mark] = engine.render(src, 0, [], 1).annotations;
  assert.equal(mark.kind, "highlight");
  const bytes = engine.save(src, {
    0: [
      { ...image, x: 80, width: 48, height: 48 },
      { ...note, text: "Changed" },
      { kind: "delete", annotation: mark.annotation },
    ],
  });
  const result = engine.render(bytes, 0, [], 1).annotations;
  assert.equal(result.length, 2);
  assert.equal(result[0].x, 80);
  assert.equal(result[0].width, 48);
  assert.equal(result[1].text, "Changed");
});
test(
  "optional TrueType font supports non-Latin text",
  { skip: !process.env.TEST_TTF },
  async () => {
    const custom = await createEngine(
      fs.readFileSync("dist/pdfium.wasm").buffer,
      fs.readFileSync(process.env.TEST_TTF),
    );
    const src = await sample();
    const t = custom.render(src, 0, [], 1).runs[0];
    const bytes = custom.save(src, {
      0: [{ ...t, font: "Custom", text: "Καλημέρα" }],
    });
    const pdf = await getDocument({ data: bytes, verbosity: 0 }).promise;
    assert(
      (await (await pdf.getPage(1)).getTextContent()).items.some(
        (i) => i.str === "Καλημέρα",
      ),
    );
  },
);
test("extract page, reject invalid documents, preserve unchanged bytes", async () => {
  const src = await sample();
  assert.deepEqual(engine.save(src, {}), new Uint8Array(src));
  assert.throws(() => engine.render(new Uint8Array([1, 2]), 0, [], 1));
  const page = engine.extract(src, 1);
  assert.equal(engine.render(page, 0, [], 1).count, 1);
  assert.throws(() => engine.organize(page, 0, "remove"));
});

import { paragraph, wrapLines } from "../dist/layout.js";
import { changed } from "../dist/helpers.js";
import { signatureFixture } from "./signature.mjs";

test("detect embedded signatures without counting blank fields", async () => {
  assert.deepEqual(
    engine.render(await signatureFixture(), 0, [], 1).signatures,
    [{ reason: "Review", time: "D:20250102120000Z" }],
  );
  assert.deepEqual(
    engine.render(await signatureFixture(true), 0, [], 1).signatures,
    [],
  );
  assert.deepEqual(engine.render(await sample(), 0, [], 1).signatures, []);
});

test("wrapping preserves hard breaks and splits oversized words", () => {
  const measure = (s) => s.length;
  assert.deepEqual(wrapLines("one two three\n\nabcdefghi", 7, measure), [
    "one two",
    "three",
    "",
    "abcdefg",
    "hi",
  ]);
  assert.deepEqual(wrapLines("one two three", 20, measure), ["one two three"]);
  assert.deepEqual(wrapLines("a\u0301bc", 2, measure), ["a\u0301", "bc"]);
});

test("group compatible fragments and lines, keep adjacent columns and remove all originals during export", async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage();
  for (const [text, x, y] of [
    ["First", 30, 500],
    ["line", 56, 500],
    ["Second line", 30, 484],
    ["Next column", 270, 500],
    ["New paragraph", 30, 440],
  ]) {
    page.drawText(text, { x, y, size: 12 });
  }
  const src = await pdf.save();
  const view = engine.render(src, 0, [], 1);
  const group = paragraph(view.runs[2], view.runs, view.width);
  assert.equal(group.text, "First line Second line");
  assert.equal(group.sources.length, 3);
  const updates = changed({ bytes: src, edits: {} }, 0, {
    ...group,
    text: "New words",
    lines: ["New", "words"],
  });
  const out = engine.save(src, updates.edits);
  const result = engine.render(out, 0, [], 1).runs;
  assert.deepEqual(result.map((r) => r.text).sort(), [
    "New",
    "New paragraph",
    "Next column",
    "words",
  ]);
  assert.equal(
    result.find((r) => r.text === "words").y -
      result.find((r) => r.text === "New").y,
    16,
  );
});

test("basic redaction removes selected letters, keeps surrounding text and paints the region", async () => {
  const pdf = await PDFDocument.create();
  const p = pdf.addPage([600, 700]);
  p.drawText("Public SECRET right", { x: 50, y: 600, size: 20 });
  p.drawText("Other line", { x: 50, y: 540, size: 20 });
  const bytes = await pdf.save();
  const area = { x: 111, y: 80, width: 81, height: 24 };
  const out = engine.redact(bytes, 0, area);
  const reader = await getDocument({ data: out.slice(), verbosity: 0 }).promise;
  const text = (await (await reader.getPage(1)).getTextContent()).items
    .map((i) => i.str)
    .join(" ");
  assert.doesNotMatch(text, /SECRET/);
  assert.match(text, /Public\s+right\s+Other line/);
  const view = engine.render(out, 0, [], 1);
  const offset = (90 * 600 + 125) * 4;
  assert.deepEqual([...view.pixels.slice(offset, offset + 4)], [0, 0, 0, 255]);
  assert.throws(() => engine.redact(out, 0, area), /No removable/);
  assert.throws(
    () => engine.redact(bytes, 0, { ...area, y: 300 }),
    /No removable/,
  );
  assert.equal(engine.find(bytes, {}, "SECRET").length, 1);
});
test("redact on rotated page and reject image-only areas", async () => {
  const src = await sample();
  const run = engine.render(src, 0, [], 1).runs[0];
  const image = {
    kind: "image",
    x: 110,
    y: 150,
    width: 50,
    height: 50,
    pixelWidth: 1,
    pixelHeight: 1,
    pixels: new Uint8ClampedArray([255, 0, 0, 255]),
  };
  const bytes = engine.save(src, {
    1: [image, { ...run, original: undefined }],
  });
  assert.throws(() => engine.redact(bytes, 1, image), /No removable/);
  const out = engine.redact(bytes, 1, run);
  assert.equal(engine.render(out, 1, [], 1).runs.length, 0);
  assert.equal(engine.render(out, 0, [], 1).runs.length, 3);
});

test("built-in WebAssembly opens a file with no URL or fetch", async () => {
  const auto = await createEngine("");
  const src = await sample();
  assert.equal(auto.render(src, 0, [], 1).runs.length, 3);
});
test(
  "moving an embedded run keeps its font and Unicode mapping",
  { skip: !process.env.TEST_TTF },
  async () => {
    const data = fs.readFileSync(process.env.TEST_TTF);
    const custom = await createEngine(
      fs.readFileSync("dist/pdfium.wasm").buffer,
      data,
    );
    const src = await sample();
    const run = engine.render(src, 0, [], 1).runs[0];
    const original = custom.save(src, {
      0: [{ ...run, text: "Ελλάδα", font: "Custom" }],
    });
    const greek = engine
      .render(original, 0, [], 1)
      .runs.find((r) => r.text === "Ελλάδα");
    const shifted = engine.save(original, {
      0: [{ ...greek, x: greek.x + 30 }],
    });
    const result = engine
      .render(shifted, 0, [], 1)
      .runs.find((r) => r.text === "Ελλάδα");
    assert.equal(result.x, greek.x + 30);
  },
);
test(
  "subset embedded font across pages retains all used characters",
  { skip: !process.env.TEST_TTF },
  async () => {
    const { loadSubsetter, subset } = await import("../dist/subset.js");
    const hb = await loadSubsetter();
    const data = fs.readFileSync(process.env.TEST_TTF);
    const typeface = { data, subset: (text) => subset(hb, data, text) };
    const src = await sample();
    const base = {
      ...engine.render(src, 0, [], 1).runs[0],
      original: undefined,
      typeface,
      font: "Custom",
    };
    const result = engine.save(src, {
      0: [{ ...base, text: "ABC" }],
      1: [{ ...base, text: "XYZ" }],
    });
    assert(result.length < data.length);
    assert(engine.render(result, 0, [], 1).runs.some((r) => r.text === "ABC"));
    assert.equal(engine.render(result, 1, [], 1).runs[0].text, "XYZ");
  },
);

test("continuous layout uses rotated page dimensions", async () => {
  assert.deepEqual(engine.sizes(await sample()), [
    { width: 600, height: 700 },
    { width: 400, height: 500 },
  ]);
});
