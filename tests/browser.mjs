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
  assert.deepEqual(errors, []);
  console.log("Browser workflow passed");
} finally {
  await browser?.close();
  await app.close();
}
