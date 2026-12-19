type HB = { memory: WebAssembly.Memory } & Record<
  string,
  (...args: number[]) => number
>;
let ready: Promise<HB> | undefined;

// Only Google Fonts are subset automatically. Other supplied fonts may
// require full embedding. The original bytes remain available for new edits.
export async function loadSubsetter() {
  if (!ready)
    ready = import("./subsetBinary.js")
      .then(async ({ default: binary }) => {
        const instance = await WebAssembly.instantiate(await binary());
        const hb = instance.instance.exports as HB;
        hb._initialize();
        return hb;
      })
      .catch((e) => {
        ready = undefined;
        throw e;
      });
  return ready;
}
export function subset(hb: HB, bytes: Uint8Array, text: string) {
  if (bytes.length > 16 * 1024 * 1024) return bytes;
  const p = hb.malloc(bytes.length);
  if (!p) return bytes;
  let blob = 0,
    face = 0,
    input = 0,
    out = 0,
    result = 0;
  try {
    new Uint8Array(hb.memory.buffer, p, bytes.length).set(bytes);
    // HB_MEMORY_MODE_READONLY. Keep the source allocation until face teardown.
    blob = hb.hb_blob_create(p, bytes.length, 1, 0, 0);
    face = hb.hb_face_create(blob, 0);
    input = hb.hb_subset_input_create_or_fail();
    if (!input) return bytes;
    const chars = hb.hb_subset_input_unicode_set(input);
    for (const c of new Set(" " + text))
      hb.hb_set_add(chars, c.codePointAt(0)!);
    out = hb.hb_subset_or_fail(face, input);
    if (!out) return bytes;
    result = hb.hb_face_reference_blob(out);
    const n = hb.hb_blob_get_length(result);
    if (!n || n >= bytes.length) return bytes;
    return new Uint8Array(
      hb.memory.buffer,
      hb.hb_blob_get_data(result, 0),
      n,
    ).slice();
  } finally {
    if (result) hb.hb_blob_destroy(result);
    if (out) hb.hb_face_destroy(out);
    if (input) hb.hb_subset_input_destroy(input);
    if (face) hb.hb_face_destroy(face);
    if (blob) hb.hb_blob_destroy(blob);
    hb.free(p);
  }
}
