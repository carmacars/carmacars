// REQ-1339: a PDF that runs something when it is opened (JavaScript, or a program it starts) is not one to send for signature.
import { PDFArray, PDFDict, PDFName, PDFRawStream, type PDFDocument, type PDFObject } from 'pdf-lib';

const RUNS = new Set(['/JavaScript', '/Launch']);
/** Every object of the file is looked at once, wherever the action hangs: the document, a page, a form field, a link. */
export function pdfRunsCode(doc: PDFDocument): boolean {
  const bad = (o: PDFObject | undefined): boolean => {
    if (o instanceof PDFRawStream) return bad(o.dict);
    if (o instanceof PDFArray) return o.asArray().some(bad);
    if (!(o instanceof PDFDict)) return false;
    const kind = o.get(PDFName.of('S'));
    const action = kind instanceof PDFName ? kind : kind && doc.context.lookup(kind);
    return (action instanceof PDFName && RUNS.has(action.toString())) || o.has(PDFName.of('JS')) || o.values().some(bad);
  };
  return doc.context.enumerateIndirectObjects().some(([, o]) => bad(o));
}
