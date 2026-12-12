// REQ-975 (6568): the authorized vs billed report as a PDF (pdf-lib, standard fonts). Kept apart from rates.ts so the
// pages that show the figures do not load the PDF library. Pure: the unit tests run it directly.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { dollars } from '../insurers/rates.ts';
import { day, type RateReport, type RateRow } from './rates.ts';

// the PDF's standard font writes WinAnsi only: anything else becomes '?'
const ascii = (s: string) => s.replace(/[−–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7e]/g, '?');

/** The report as a PDF: landscape letter pages, a heading with the filters and totals, one row a rental. */
export async function rateReportPdf(r: RateReport): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Insurer authorized vs billed');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 792, H = 612, M = 28, SIZE = 7, ROW = 11;
  const cols: Array<{ h: string; w: number; v: (x: RateRow) => string; right?: boolean }> = [
    { h: 'Booking', w: 54, v: (x) => x.booking_number }, { h: 'Insurer', w: 70, v: (x) => x.insurer }, { h: 'Claim', w: 62, v: (x) => x.claim_number ?? '' },
    { h: 'Pickup', w: 46, v: (x) => day(x.pickup_at) }, { h: 'Auth rate', w: 44, v: (x) => dollars(x.authorized.daily_rate_cents), right: true },
    { h: 'Auth days', w: 34, v: (x) => (x.authorized.days == null ? '' : String(x.authorized.days)), right: true },
    { h: 'Auth total', w: 50, v: (x) => dollars(x.authorized.total_cents), right: true }, { h: 'Auth on, ref', w: 70, v: (x) => [day(x.authorized.authorized_on), x.authorized.reference].filter(Boolean).join(', ') },
    { h: 'Entered rate', w: 46, v: (x) => dollars(x.entered.daily_rate_cents), right: true }, { h: 'Entered days', w: 40, v: (x) => (x.entered.days == null ? '' : String(+x.entered.days.toFixed(2))), right: true },
    { h: 'Entered total', w: 52, v: (x) => dollars(x.entered.total_cents), right: true }, { h: 'Invoice', w: 50, v: (x) => x.entered.invoice_number ?? '' },
    { h: 'Paid', w: 46, v: (x) => dollars(x.paid_cents), right: true }, { h: 'Total diff', w: 48, v: (x) => dollars(x.difference.total_cents), right: true },
    { h: 'Above', w: 24, v: (x) => (x.difference.above_authorized ? 'YES' : '') }];
  const fit = (s: string, f: PDFFont, w: number) => { let t = ascii(s); while (t && f.widthOfTextAtSize(t, SIZE) > w - 3) t = t.slice(0, -1); return t; };
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const text = (p: PDFPage, s: string, x: number, yy: number, f: PDFFont, size: number) => p.drawText(ascii(s), { x, y: yy, size, font: f, color: rgb(0.1, 0.1, 0.1) });
  const header = () => {
    let x = M;
    for (const c of cols) { const t = fit(c.h, bold, c.w); text(page, t, c.right ? x + c.w - 3 - bold.widthOfTextAtSize(t, SIZE) : x, y, bold, SIZE); x += c.w; }
    page.drawLine({ start: { x: M, y: y - 3 }, end: { x: W - M, y: y - 3 }, thickness: 0.5, color: rgb(0.6, 0.6, 0.6) });
    y -= ROW + 2;
  };
  text(page, 'Insurer authorized vs billed', M, y, bold, 13); y -= 16;
  const scope = [r.insurer ? `Insurer: ${r.insurer}` : 'All insurers', r.from || r.to ? `Pickup ${r.from ?? 'start'} to ${r.to ?? r.today}` : 'All dates', `Made ${r.today}`].join('   ');
  text(page, scope, M, y, font, 8); y -= 11;
  text(page, `${r.count} rental(s). Authorized ${dollars(r.authorized_cents)}, entered ${dollars(r.entered_cents)}, paid ${dollars(r.paid_cents)}. Entered above authorized: ${r.above_count}.`, M, y, font, 8); y -= 16;
  header();
  for (const x of r.rows) {
    if (y < M + ROW) { page = doc.addPage([W, H]); y = H - M; header(); }
    let cx = M;
    for (const c of cols) { const t = fit(c.v(x), x.difference.above_authorized && c.h === 'Above' ? bold : font, c.w); text(page, t, c.right ? cx + c.w - 3 - font.widthOfTextAtSize(t, SIZE) : cx, y, font, SIZE); cx += c.w; }
    y -= ROW;
  }
  if (!r.rows.length) text(page, 'No insurance replacement in this period.', M, y, font, 9);
  const pages = doc.getPages();
  pages.forEach((p, i) => text(p, `Page ${i + 1} of ${pages.length}`, W - M - 60, M / 2, font, 7));
  return doc.save();
}
