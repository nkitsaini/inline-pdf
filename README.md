# Inline PDF

**[Try the live demo](https://nkitsaini.github.io/inline-pdf/)** · No installation or account required. Choose **Paragraph** and click the first line under Overview to edit both lines together.

An embeddable React editor for browser-based PDF editing. Click a line to replace its text, move an image, highlight a passage, fill a field, arrange pages and download a PDF. The editor uses PDFium WebAssembly locally. It does not upload your document.

## Install

```sh
npm install inline-pdf-editor
```

You can also install the [GitHub release](https://github.com/nkitsaini/inline-pdf/releases/tag/v0.2.0) directly.

```sh
npm install https://github.com/nkitsaini/inline-pdf/releases/download/v0.2.0/inline-pdf-editor-0.2.0.tgz
```

## React quick start

```tsx
import { PdfEditor } from "inline-pdf-editor/auto";

export function Document({ file }: { file: File }) {
  return <PdfEditor src={file} googleFonts style={{ height: "85vh" }} />;
}
```

Use a client component with React 18+ and a bundler that supports ESM and CSS. The `/auto` entry loads the CSS. The PDF engine loads on demand from the installed package. No asset copying, CDN, API key or WASM plugin is needed. If your framework requires a separate global stylesheet, import `PdfEditor` from `inline-pdf-editor` and import `inline-pdf-editor/style.css` in your app entry.

## Font choices

Click a text run and open **Choose font**. Search for a family, preview it on the current text, choose a weight or italic variant, then select **Use font**. Apply the text edit to keep it.

- Omit `googleFonts` to use the built-in PDF fonts without external font requests.
- Pass `googleFonts` to enable the bundled catalog of TrueType families or `googleFonts={["Inter", "Lato", "Poppins"]}` to restrict it. The catalog snapshot comes from `@expo-google-fonts/font-directory`. Updating that dependency refreshes the catalog. Four OTF-only icon families are excluded in this release.
- Previewing a Google font requests its static file from `fonts.gstatic.com`. The request uses the font URL alone. The editor caches downloaded files and embeds selected styles on export, subsetting Google Fonts when possible. Your document and preview text stay in the browser.
- To use local files instead, supply your own static TTF URLs. Use variant names such as `regular`, `italic`, `700`, and `700italic`. Font licenses and glyph coverage vary.

```tsx
<PdfEditor
  src={file}
  fontSources={{
    Studio: { regular: "/fonts/studio.ttf", 700: "/fonts/studio-bold.ttf" },
  }}
/>
```

## Controls

- **Scroll** through all pages in one view. Only visible pages and a small surrounding area need canvases. Use the page number or arrow buttons to jump. Moving to another page applies valid pending text edits. Set `continuous={false}` for single-page navigation.

- **Edit** opens a text run or note. Enter applies, Shift+Enter adds a line, Escape cancels. Clear the text and apply to delete it. Use the contextual toolbar to change typeface, size, weight, slant and color.
- **Wrap text** breaks text at words within the width in PDF points. Change Width to reflow a block. Shift+Enter preserves a hard break. The editor keeps the unwrapped text while you work.
- **Paragraph** groups nearby text with matching style and aligned left edges. Check the grouped text before applying. Adjust the width to reflow within that block or press Escape to keep the original objects. The edit is one undo step. Unrelated objects stay in place.
- **Digital signatures** trigger a warning. Expand it for the reported reason and PDF timestamp when present. This detects signature contents, without checking validity, trust or signer identity.
- **Table** inserts an editable grid. Type directly into cells, use Tab to advance or Enter to move down, and paste a tab-separated range from a spreadsheet. Add or remove the last row or column, style the header and adjust the size or border color. Tables use Helvetica and expand vertically to wrap text. Export writes vector borders and selectable text. Reopening gives individual runs and lines. Existing PDFs do not carry the editor’s table model.
- **Drag** to move an object. Use the top grip to move text while typing and the side handles to adjust wrapping. Drag corner handles to resize images, tables, boxes or marks. Choose left, center or right alignment for text. Ctrl/Cmd+C and Ctrl/Cmd+V copy selected objects between pages within this editor. Ctrl/Cmd+D duplicates. Form fields and existing embedded images are excluded. Alt-click to reach an item underneath. Use Tab to focus items, arrows to nudge and Delete to remove. Shift increases the nudge distance.
- **Text** and **Comment** place new content. **Highlight**, **Underline** and **Strikeout** work by clicking a text run or dragging a region. **Draw** and **Box** create vector paths.
- **Redact** removes page text and paints a black rectangle. Click a run or drag across the middle of the letters. Undo restores the previous PDF. This operation commits other pending changes into the document. **Basic text removal is unsuitable for confidential information.** Images, annotations, form fields, hidden text, metadata and unused objects may remain.
- **Image** inserts PNG, JPEG or WebP files. **Sign** opens a signature pad. The signature is a transparent image.
- Click basic editable AcroForm text fields or checkboxes in Edit mode.
- **Find** searches editable text across pages, ignoring case. Replace run changes every match in the current run. Replace all applies across all matching runs in one undo step.
- **Pages** rotates, reorders, deletes, extracts or inserts pages. Insert PDF adds the other document after the active page. Structural edits commit pending objects into the document. Undo restores the previous snapshot.
- Ctrl/Cmd+S saves, Ctrl/Cmd+F finds, Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z redoes. History retains up to 50 steps. Use Pan to scroll a zoomed page on touch screens.

## API

| Prop                 | Behavior                                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src`                | Required URL string, File, Blob, Uint8Array or ArrayBuffer. Cross-origin URLs require CORS. Keep the value stable. Changing the source resets edits. |
| `wasmUrl`            | Optional override URL for a matching PDFium binary. The default loads the bundled binary.                                                            |
| `googleFonts`        | Optional boolean or list of family names. Disabled by default.                                                                                       |
| `fontSources`        | Map of self-hosted font families and their TrueType variant URLs.                                                                                    |
| `fontData`           | Optional stable Uint8Array containing a TrueType font you can embed. Select Custom to use it. Changing this prop reloads the editor.                 |
| `continuous`         | Stack pages in one scrolling viewport. Defaults to true.                                                                                             |
| `onPageChange(page)` | Reports the active one-based page number.                                                                                                            |
| `initialPage`        | One-based page number, defaults to 1.                                                                                                                |
| `fileName`           | Download name, defaults to `edited.pdf`.                                                                                                             |
| `onSave(bytes)`      | Replaces download with your handler. Return a promise and reject if persistence fails.                                                               |
| `onChange(dirty)`    | Reports whether edits are pending.                                                                                                                   |
| `onError(error)`     | Reports loading, editing or saving failures.                                                                                                         |
| `className`, `style` | Root element customization. Override `--ipe-accent` in CSS to change the accent color.                                                               |

Use `onSignaturesDetected(signatures)` to receive the list when a document loads, or call `ref.current?.getSignatures()` after loading. Each `SignatureInfo` has `reason` and `time` strings, empty when missing. Drawn signatures are images and do not trigger detection.

The forwarded ref provides `exportPdf(): Uint8Array`, `goToPage(number)`, `undo()`, `redo()` and `setTool(tool)`. The ref becomes available after loading. Export includes the current draft and can throw on unsupported text or invalid input. It leaves the dirty state unchanged. The exported `Tool` union covers select, paragraph, pan, text, table, note, highlight, underline, strikeout, rectangle, pen and redact.

## Boundaries

- PDFium removes the original page text object and inserts replacement text at its baseline. A sentence may be split into multiple objects. Editing supports horizontal top-level runs. Nested graphics, rotated or skewed runs, scanned text and some unusual encodings may be unavailable. Paragraph grouping is heuristic. It can miss lines or join unrelated ones. There is no OCR, automatic flow onto another page or reflow around neighboring objects.
- Built-in editing uses Helvetica, Times or Courier styles and a Western European character set. Replacement metrics, spacing, paint order and typography can differ. A custom font must contain the glyphs you need. Complex script shaping and bidirectional layout are unsupported. Check the output for overflow.
- Highlights, underlines, strikeouts and notes are PDF annotations. Reopening supports basic notes and simple single-region markup. Editing can replace annotation metadata. Pen and box strokes become page graphics on export. Forms support basic text and checkbox values, without XFA, calculation scripts or full validation.
- Password-protected and encrypted files are unsupported. Editing can invalidate existing digital signatures. Drawn signatures have no cryptographic verification. **Do not use deletion for confidential redaction.** Metadata, hidden content and unused PDF objects can remain.
- Parsing, search, rendering and export run synchronously on the main thread after loading. Large files and history snapshots can consume significant memory. Keep originals and verify representative documents before deployment.

## Demo build

Use Node.js 22.13+ and run `npm ci`, then `npm run dev`. The demo includes a sample, a new blank document option and a file picker.

Run `npm run build:demo` to generate a static site in `demo-dist/`. On each push to `main`, the [Publish demo workflow](https://github.com/nkitsaini/inline-pdf/actions/workflows/pages.yml) type-checks the project, runs the engine tests, builds the demo and deploys it to GitHub Pages. To redeploy manually, choose **Run workflow** on `main` in GitHub Actions.

## Checks

`npm run check` type-checks the library and demo. `npm test` builds the package and runs PDF round-trip tests. Set `TEST_TTF` to a Greek-capable TrueType file to include the optional font test. For the browser workflow, run `npx playwright-core install chromium` or set `CHROMIUM_PATH` to a local browser executable, then run `npm run test:browser`. Set `TEST_GOOGLE_FONTS=1` to also check live font downloads and multi-font embedding.

## License

Inline PDF is available under the [MIT License](LICENSE). See [third-party notices](NOTICE.md) for bundled components.
