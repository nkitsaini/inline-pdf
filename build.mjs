import { copyFile, readFile, writeFile } from "node:fs/promises";
const pdf = "node_modules/@embedpdf/pdfium/";
await copyFile("src/style.css", "dist/style.css");
await copyFile(pdf + "dist/pdfium.wasm", "dist/pdfium.wasm");
for (const name of ["LICENSE", "LICENSE.pdfium"])
  await copyFile(pdf + name, "dist/" + name);

// Dynamic imports keep these bytes out of the initial JS chunk. The installed
// package works without a public asset directory, WASM plugin or CDN.
for (const [name, path] of Object.entries({
  pdfiumBinary: pdf + "dist/pdfium.wasm",
  subsetBinary: "node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm",
})) {
  const bytes = await readFile(path);
  const code =
    'export default async function binary(){const s=atob("' +
    bytes.toString("base64") +
    '");const b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return b.buffer}\n';
  await writeFile("dist/" + name + ".js", code);
}
await copyFile("node_modules/harfbuzzjs/LICENSE", "dist/LICENSE.harfbuzzjs");
