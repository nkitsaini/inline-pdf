// Vite serves a separate binary in the source demo. The package build
// generates the same loader interface with embedded bytes.
import url from "@embedpdf/pdfium/pdfium.wasm?url";
export default async function binary() {
  return (await fetch(url)).arrayBuffer();
}
