import { PDFDocument, PDFName, PDFString, PDFHexString } from "pdf-lib";

// Synthetic signature dictionary with dummy bytes. Detection must not
// depend on the cryptographic validity of any particular certificate.
export async function signatureFixture(empty = false) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage();
  const c = pdf.context;
  const signature = c.register(
    c.obj({
      Type: "Sig",
      Filter: "Adobe.PPKLite",
      SubFilter: "adbe.pkcs7.detached",
      ByteRange: [0, 100, 200, 100],
      Contents: PDFHexString.of("010203"),
      Reason: PDFString.of("Review"),
      M: PDFString.of("D:20250102120000Z"),
    }),
  );
  const widget = c.register(
    c.obj({
      Type: "Annot",
      Subtype: "Widget",
      FT: "Sig",
      T: PDFString.of("Approval"),
      Rect: [0, 0, 0, 0],
      P: page.ref,
      ...(empty ? {} : { V: signature }),
    }),
  );
  pdf.catalog.set(
    PDFName.of("AcroForm"),
    c.register(c.obj({ Fields: [widget], SigFlags: 3 })),
  );
  page.node.addAnnot(widget);
  return pdf.save({ useObjectStreams: false });
}
