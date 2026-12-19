import { copyFile } from "node:fs/promises";
const pdf = "node_modules/@embedpdf/pdfium/";
await copyFile("src/style.css", "dist/style.css");
await copyFile(pdf + "dist/pdfium.wasm", "dist/pdfium.wasm");
for (const name of ["LICENSE", "LICENSE.pdfium"])
  await copyFile(pdf + name, "dist/" + name);
