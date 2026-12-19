# Third-party components

The package build copies the WebAssembly binary from @embedpdf/pdfium. Its wrapper license and the PDFium third-party notices accompany the binary in dist/LICENSE and dist/LICENSE.pdfium. Retain the notices when distributing the binary.

The editor uses the MIT-licensed @pdf-lib/standard-fonts package for standard PDF font metrics. See LICENSE.md in that package.

The React interface uses lucide-react icons. See the license in that package for the ISC and MIT notices.

The optional Google Fonts catalog uses the MIT-licensed @expo-google-fonts/font-directory metadata from Expo. The picker downloads static font files on demand. Font files retain their individual licenses. Check the applicable font license before redistributing font files.

The font subsetter uses the HarfBuzz subset WebAssembly binary from harfbuzzjs. Its package license is included in dist/LICENSE.harfbuzzjs.

## Expo font directory license

MIT License

Copyright (c) 2020 Expo

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
