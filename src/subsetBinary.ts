import url from "harfbuzzjs/dist/harfbuzz-subset.wasm?url";
export default async function binary() {
  return (await fetch(url)).arrayBuffer();
}
