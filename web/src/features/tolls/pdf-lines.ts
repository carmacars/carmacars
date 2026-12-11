import type { TextLine } from './parse';

// The text of a PDF as lines (pdf.js text items on one baseline, left to right; a wide gap becomes two spaces), with each
// run of text as a cell. No pdf.js import here: the browser (pdf.ts) and the server (the app's PDF reads, REQ-844) each
// open the document with their own build of pdf.js and read it with this one function.
/** What pdfLines needs of a pdf.js document. */
export interface PdfTextDoc {
  numPages: number;
  getPage(n: number): Promise<{ getViewport(o: { scale: number }): { width: number; height: number }; getTextContent(): Promise<{ items: unknown[] }> }>;
}
interface Item { str: string; x: number; y: number; w: number; h: number }
/** The text of every page as lines (items on one baseline, left to right; a wide gap becomes two spaces). */
export async function pdfLines(doc: PdfTextDoc, maxPages = 40): Promise<{ lines: TextLine[]; chars: number; pages: number }> {
  const lines: TextLine[] = [];
  let chars = 0;
  const pages = Math.min(doc.numPages, maxPages);
  for (let n = 1; n <= pages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items: Item[] = [];
    for (const it of tc.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>) {
      if (!it.str || !it.transform) continue;
      items.push({ str: it.str, x: it.transform[4]!, y: it.transform[5]!, w: it.width ?? 0, h: Math.abs(it.height ?? it.transform[3] ?? 10) || 10 });
    }
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: Item[][] = [];
    for (const it of items) {
      const row = rows.find((r) => Math.abs(r[0]!.y - it.y) <= Math.max(2, r[0]!.h * 0.35));
      if (row) row.push(it); else rows.push([it]);
    }
    for (const r of rows) {
      r.sort((a, b) => a.x - b.x);
      let text = '';
      let end = -Infinity;
      // 5140: each run of text with its edges, so a statement's values are read by their column (parse.ts readTable)
      const cells: Array<{ text: string; x0: number; x1: number }> = [];
      for (const it of r) {
        if (!it.str.trim()) { end = Math.max(end, it.x + it.w); continue; }
        const gap = it.x - end;
        const charW = it.str.length ? it.w / it.str.length : 5;
        const wide = gap > charW * 2.5;
        text += text ? (wide ? '  ' : gap > charW * 0.15 || /\s$/.test(text) ? ' ' : '') : '';
        text += it.str;
        const last = cells[cells.length - 1];
        if (last && !wide) { last.text += (gap > charW * 0.15 && !/\s$/.test(last.text) ? ' ' : '') + it.str; last.x1 = (it.x + it.w) / vp.width; }
        else cells.push({ text: it.str, x0: it.x / vp.width, x1: (it.x + it.w) / vp.width });
        end = it.x + it.w;
      }
      text = text.replace(/[ \t]{3,}/g, '  ').trim();
      if (!text) continue;
      chars += text.length;
      const y = 1 - (r[0]!.y + r[0]!.h) / vp.height;
      lines.push({ text, page: n, y: Math.max(0, Math.min(1, y)), h: Math.min(0.2, (r[0]!.h * 1.4) / vp.height),
        cells: cells.map((c) => ({ text: c.text.trim(), x0: c.x0, x1: c.x1 })).filter((c) => c.text) });
    }
  }
  return { lines, chars, pages: doc.numPages };
}
