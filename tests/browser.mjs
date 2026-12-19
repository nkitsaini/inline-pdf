import { signatureFixture } from "./signature.mjs";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const app = await createServer({ server: { host: "127.0.0.1", port: 5186 } });
await app.listen();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  const p = await browser.newPage();
  p.setDefaultTimeout(10000);
  const errors = [];
  p.on("pageerror", (e) => {
    console.error(e);
    errors.push(e);
  });
  p.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text());
  });
  await p.goto(app.resolvedUrls.local[0]);
  const btn = (name) => p.getByRole("button", { name, exact: true });
  const edit = p.getByLabel("Edit text", { exact: true });
  await btn("A garden for everyone").waitFor();
  if (process.env.PREVIEW) await p.screenshot({ path: process.env.PREVIEW });
  const scroll = p.locator(".ipe-viewport");
  await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await btn("A season in bloom").waitFor();
  assert.equal(await p.getByLabel("Page number").inputValue(), "2");
  await scroll.evaluate((el) => (el.scrollTop = 0));
  await btn("A garden for everyone").waitFor();
  assert.equal(await p.getByLabel("Page number").inputValue(), "1");
  // The second page is partly visible, but the first page is still active.
  await scroll.evaluate((el) => {
    const first = el.querySelector(".ipe-paper");
    el.scrollTop = first.offsetHeight + 20 - el.clientHeight + 180;
  });
  const neighbor = await p
    .locator('.ipe-neighbor[data-page="2"]')
    .boundingBox();
  await p.mouse.click(neighbor.x + 105, neighbor.y + 98);
  assert((await edit.inputValue({ timeout: 2500 })).includes("STUDIO NOTES"));
  await edit.press("Escape");
  await btn("Previous page").click();
  await btn("A garden for everyone").waitFor();
  async function drag(locator, dx, dy) {
    await locator.scrollIntoViewIfNeeded();
    const b = await locator.boundingBox();
    const x = b.x + b.width / 2,
      y = b.y + b.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + dx, y + dy, { steps: 6 });
    await p.mouse.up();
  }
  await btn("Box").click();
  const area = await p.locator(".ipe-paper").boundingBox();
  await p.mouse.move(area.x + 100, area.y + 50);
  await p.mouse.down();
  await p.mouse.move(area.x + 225, area.y + 140, { steps: 4 });
  await p.mouse.up();
  await drag(p.locator('[data-handle="se"]'), 50, 30);
  assert(Math.abs((await btn("rectangle").boundingBox()).width - 175) < 2);
  await p.keyboard.press("Control+c");
  await btn("Next page").click();
  await p.keyboard.press("Control+v");
  await btn("rectangle").waitFor();
  await btn("Delete").click();
  await btn("Previous page").click();
  await btn("rectangle").click();
  await btn("Delete").click();
  await btn("Table").click();
  await p.locator(".ipe-paper").click({ position: { x: 85, y: 50 } });
  await p.getByLabel("Row 1 column 1").fill("Plant");
  await p.keyboard.press("Tab");
  await p.keyboard.type("Count");
  await p.getByLabel("Row 2 column 1").fill("Rose");
  await btn("Add row").click();
  await btn("Add column").click();
  await p.getByLabel("Row 4 column 4").fill("Tulip");
  await drag(p.locator('[data-handle="se"]'), 40, 25);
  const tableDownload = p.waitForEvent("download");
  await btn("Download").click();
  const tablePdf = await getDocument({
    data: new Uint8Array(await fs.readFile(await (await tableDownload).path())),
    verbosity: 0,
  }).promise;
  const tableText = (
    await (await tablePdf.getPage(1)).getTextContent()
  ).items.map((i) => i.str);
  for (const cell of ["Plant", "Count", "Rose", "Tulip"])
    assert(tableText.includes(cell), cell);
  await p.getByLabel("Row 2 column 1").click();
  await btn("Delete").click();
  await btn("A garden for everyone").click();
  await edit.fill("A short heading");
  const initial = await edit.boundingBox();
  await drag(p.locator('[data-handle="move"]'), 40, 5);
  assert(Math.abs((await edit.boundingBox()).x - initial.x - 40) < 2);
  await drag(p.locator('[data-handle="e"]'), 70, 0);
  assert(Math.abs((await edit.boundingBox()).width - initial.width - 70) < 2);
  await btn("Align center").click();
  assert.equal(await edit.evaluate((el) => el.style.textAlign), "center");
  await edit.press("Escape");
  if (process.env.TEST_GOOGLE_FONTS) {
    const requests = [];
    p.on("request", (r) => {
      if (r.url().startsWith("https://fonts.gstatic.com/"))
        requests.push(r.url());
    });
    async function pick(family, variant) {
      await btn("Choose font").click();
      await p.getByLabel("Search fonts").fill(family);
      await btn(family).click();
      await p.getByLabel("Font variant").waitFor();
      if (variant) await p.getByLabel("Font variant").selectOption(variant);
      await btn("Use font").click();
    }
    await btn("A garden for everyone").click();
    await edit.fill("Edited heading");
    await pick("Inter", "700");
    await btn("Apply").click();
    await btn("Overview").click();
    await pick("Lato");
    await pick("Lato");
    await btn("Apply").click();
    assert.equal(requests.length, 3);
    const fontsDownload = p.waitForEvent("download");
    await btn("Download").click();
    const fontsPdf = await getDocument({
      data: new Uint8Array(
        await fs.readFile(await (await fontsDownload).path()),
      ),
      verbosity: 0,
    }).promise;
    const fontPage = await fontsPdf.getPage(1);
    const items = (await fontPage.getTextContent()).items;
    const heading = items.find((i) => i.str === "Edited heading"),
      overview = items.find((i) => i.str === "Overview");
    assert(heading && overview);
    assert.notEqual(heading.fontName, overview.fontName);
    await fontPage.getOperatorList();
    assert.match(fontPage.commonObjs.get(heading.fontName).name, /Inter/i);
    assert.match(fontPage.commonObjs.get(overview.fontName).name, /Lato/i);
    await btn("Undo").click();
    await btn("Undo").click();
  }
  await p.reload();
  await btn("A garden for everyone").waitFor();
  await btn("Redact").click();
  await p.getByText(/Basic text removal/).waitFor();
  const paper = await p.locator(".ipe-paper").boundingBox();
  const ratio = paper.width / 612;
  await p.mouse.move(paper.x + 54 * ratio, paper.y + 225 * ratio);
  await p.mouse.down();
  await p.mouse.move(paper.x + 144 * ratio, paper.y + 242 * ratio, {
    steps: 5,
  });
  await p.mouse.up();
  await btn("Edit").click();
  assert.equal(await btn("Overview").count(), 0);
  await btn("Undo").click();
  await btn("Overview").waitFor();
  await btn("Redo").click();
  assert.equal(await btn("Overview").count(), 0);
  await btn("Undo").click();
  await btn("Paragraph").click();
  await btn("The courtyard will open to visitors in May.").click();
  assert((await edit.inputValue()).includes("Raised beds"));
  await edit.press("Escape");
  assert(await btn("Undo").isDisabled());
  await btn("Paragraph").click();
  await btn("The courtyard will open to visitors in May.").click();
  await edit.fill("First example with many words for wrapping");
  const width = p.getByLabel("Text width");
  await width.fill("112");
  const small = await edit.boundingBox();
  await width.fill("420");
  assert((await edit.boundingBox()).height < small.height);
  await width.fill("112");
  await btn("Apply").click();
  const reflowDownload = p.waitForEvent("download");
  await btn("Download").click();
  const reflowBytes = new Uint8Array(
    await fs.readFile(await (await reflowDownload).path()),
  );
  const reflowPdf = await getDocument({ data: reflowBytes, verbosity: 0 })
    .promise;
  const reflowText = (await (await reflowPdf.getPage(1)).getTextContent()).items
    .map((i) => i.str)
    .filter(Boolean);
  assert(
    reflowText.some(
      (t) => t.startsWith("First example") && !t.includes("wrapping"),
    ),
  );
  assert(reflowText.some((t) => t.endsWith("wrapping")));
  assert(
    !reflowText.some(
      (t) => t.includes("Raised beds") || t.includes("courtyard"),
    ),
  );
  await btn("Undo").click();
  await btn("The courtyard will open to visitors in May.").waitFor();
  await btn("A garden for everyone").click();
  await edit.press("Enter");
  assert(await btn("Undo").isDisabled());
  await btn("A garden for everyone").click();
  await edit.fill("Our new garden");
  await edit.press("Enter");
  await btn("Overview").click();
  await btn("Delete").click();
  await btn("Undo").click();
  await btn("Overview").waitFor();
  await btn("Redo").click();
  const title = await btn("Our new garden").boundingBox();
  await btn("Highlight").click();
  await p.mouse.click(title.x + 15, title.y + 15);
  await btn("Text").click();
  await p.locator(".ipe-paper").click({ position: { x: 45, y: 65 } });
  await edit.fill("Inserted");
  await btn("Apply").click();
  await btn("Next page").click();
  await btn("Pages").click();
  await btn("Insert blank").click();
  await btn("Sign").click();
  const pad = await p.locator("[role=dialog] canvas").boundingBox();
  await p.mouse.move(pad.x + 50, pad.y + 20);
  await p.mouse.down();
  await p.mouse.move(pad.x + 150, pad.y + 60, { steps: 10 });
  await p.mouse.up();
  await btn("Insert signature").click();
  await btn("image").waitFor();
  await btn("Find").click();
  await p.getByLabel("Find text").fill("courtyard");
  await btn("Search").click();
  await p.getByLabel("Replacement").fill("plaza");
  await btn("Replace all").click();
  await btn("Close search").click();
  await p.getByLabel("Page number").fill("3");
  await p.getByLabel("Page number").press("Enter");
  const pending = p.waitForEvent("download");
  await btn("Download").click();
  const data = new Uint8Array(await fs.readFile(await (await pending).path()));
  const pdf = await getDocument({ data, verbosity: 0 }).promise;
  assert.equal(pdf.numPages, 3);
  assert(
    (await (await pdf.getPage(2)).getTextContent()).items.some((i) =>
      i.str.includes("plaza"),
    ),
  );
  const page = await pdf.getPage(1);
  const text = (await page.getTextContent()).items.map((t) => t.str);
  assert(
    text.includes("Our new garden") &&
      text.includes("Inserted") &&
      !text.includes("Overview"),
  );
  assert.equal((await page.getAnnotations())[0].subtype, "Highlight");
  await p.setViewportSize({ width: 375, height: 740 });
  await btn("Previous page").click();
  await btn("A season in bloom").click();
  await edit.waitFor();
  assert.equal(
    await p.evaluate(() => document.body.scrollWidth <= innerWidth),
    true,
  );
  await edit.press("Escape");
  p.once("dialog", (d) => d.accept());
  await p.locator("header input[type=file]").setInputFiles({
    name: "signed.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await signatureFixture()),
  });
  await p.getByText(/1 digital signature detected/).click();
  await p.getByText(/Signature 1 · Review/).waitFor();

  // Simulate a phone with a wider substitute for the PDF's Times-Roman.
  const phone = await browser.newPage({
    viewport: { width: 375, height: 800 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  phone.setDefaultTimeout(10000);
  phone.on("pageerror", (e) => errors.push(e));
  await phone.goto(p.url());
  const tap = (name) => phone.getByRole("button", { name, exact: true }).tap();
  await phone.evaluate(async () => {
    const face = new FontFace(
      "Times New Roman",
      'local("Liberation Serif"), local("Times New Roman"), local("DejaVu Serif")',
      { sizeAdjust: "125%" },
    );
    document.fonts.add(await face.load());
  });
  await tap("A garden for everyone");
  const heading = phone.getByLabel("Edit text", { exact: true });
  const singleLine = () =>
    heading.evaluate(
      (el) =>
        el.clientHeight < parseFloat(getComputedStyle(el).lineHeight) * 1.5 &&
        el.scrollWidth <= el.clientWidth + 1 &&
        el.scrollHeight <= el.clientHeight + 1,
    );
  assert(await singleLine());
  await heading.evaluate((el) =>
    el.setSelectionRange(el.value.length, el.value.length),
  );
  await heading.press("Backspace");
  assert.equal(await heading.inputValue(), "A garden for everyon");
  assert(await singleLine());
  await tap("Apply");
  const phoneDownload = phone.waitForEvent("download");
  await tap("Download");
  const saved = await getDocument({
    data: new Uint8Array(await fs.readFile(await (await phoneDownload).path())),
    verbosity: 0,
  }).promise;
  const content = await (await saved.getPage(1)).getTextContent();
  assert(content.items.some((item) => item.str === "A garden for everyon"));
  await tap("A garden for everyon");
  await heading.fill("A garden for everyone in our neighborhood");
  assert(
    await heading.evaluate(
      (el) =>
        el.clientHeight > parseFloat(getComputedStyle(el).lineHeight) * 1.5,
    ),
  );
  await phone.close();
  assert.deepEqual(errors, []);
  console.log("Browser workflow passed");
} finally {
  await browser?.close();
  await app.close();
}
