import { build } from "vite";
import { copyFile, writeFile } from "node:fs/promises";

await build({
  base: "./",
  build: {
    outDir: "demo-dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/pdf-lib/")) return "sample-generator";
          if (id.includes("node_modules/@embedpdf/pdfium/")) return "pdfium";
        },
      },
    },
  },
});
for (const file of ["LICENSE", "NOTICE.md"])
  await copyFile(file, "demo-dist/" + file);
await copyFile(
  "node_modules/@embedpdf/pdfium/LICENSE.pdfium",
  "demo-dist/LICENSE.pdfium",
);
await copyFile(
  "node_modules/@embedpdf/pdfium/LICENSE",
  "demo-dist/LICENSE.embedpdf",
);
await copyFile("node_modules/lucide-react/LICENSE", "demo-dist/LICENSE.lucide");
await writeFile("demo-dist/.nojekyll", "");
for (const [pkg, file] of Object.entries({
  react: "LICENSE",
  harfbuzzjs: "LICENSE",
  "react-dom": "LICENSE",
  scheduler: "LICENSE",
  "pdf-lib": "LICENSE.md",
  "@pdf-lib/standard-fonts": "LICENSE.md",
  "@pdf-lib/upng": "LICENSE",
  pako: "LICENSE",
  tslib: "LICENSE.txt",
}))
  await copyFile(
    "node_modules/" + pkg + "/" + file,
    "demo-dist/LICENSE." + pkg.split("/").pop(),
  );
