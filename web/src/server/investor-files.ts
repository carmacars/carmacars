import 'server-only';
import { door } from '@/server/door';
import { generatedFile } from '@/server/files';
import { zip } from '@/lib/zip';
import { XLSX_TYPE } from '@/lib/xlsx';
import { loadInvestorModel, multiplierOf } from '@/server/investor-model';
import { investorWorkbook } from '@/features/investor-model/workbook';
import { investorModelPdf } from '@/features/investor-model/pdf';

// The investor's made-on-request downloads, for one investor: the year's statements (ZIP or CSV) and the Live sheets
// (Excel, PDF). The website's routes (app/investor/statements/year, app/investor/model/excel and pdf) call these for the
// signed-in investor; the app's five-minute download link (server/mobile/areas/investor.ts) calls them for the investor
// it was made for. The caller checks the investor role first. `aal` is passed when there is no session (the app's link).
type Aal = 'aal1' | 'aal2' | null | undefined;
type Row = { id: string; return_month: string; opening_invested_cents: number; days_earning: number; days_in_month: number; return_cents: number; disposition: string;
  payment_date: string; status: string; withheld_tax_cents?: number };
const dollars = (c: number) => (c / 100).toFixed(2);
const PRIVATE = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' };
const reinvestOf = (r: string | null) => (r === '1' ? true : r === '0' ? false : undefined);

/** "Download all [year] statements" (07-investor.md section 2): the year's statement PDFs, the yearly summary PDF for a
 *  past year and the summary table as CSV; csv: the CSV alone. Only the investor's own rows come back from the door. */
export async function statementsYear(userId: string, year: string, csvOnly: boolean, aal?: Aal): Promise<Response> {
  const [rows, home] = await Promise.all([door<Row[]>(userId, 'investor_read', 'statements', {}, aal), door<{ investor: { id: string } }>(userId, 'investor_read', 'home', {}, aal)]);
  const mine = rows.filter((r) => r.return_month.startsWith(year)).sort((a, b) => a.return_month.localeCompare(b.return_month));
  const csv = ['Return Month,Opening Invested Amount,Days earning,Days in month,Return,Paid or reinvested,Payment Date,Status,Tax withheld',
    ...mine.map((r) => [r.return_month.slice(0, 7), dollars(r.opening_invested_cents), r.days_earning, r.days_in_month, dollars(r.return_cents),
      r.disposition === 'reinvest' ? 'Reinvested' : 'Paid', r.payment_date, r.status.replace(/_/g, ' '), dollars(r.withheld_tax_cents ?? 0)].join(','))].join('\r\n') + '\r\n';
  if (csvOnly) return new Response(csv, { headers: { ...PRIVATE, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="CarmaCars-returns-${year}.csv"` } });
  if (!mine.length) return new Response('No statements for that year', { status: 404, headers: PRIVATE });
  const files: Array<{ name: string; data: Uint8Array }> = [];
  for (const r of mine) {
    const f = await generatedFile('investor_statement', r.id, userId);
    if (f) files.push({ name: `${r.return_month.slice(0, 7)}-${f.fileName.replace(/[^\w.-]+/g, '-')}`, data: f.bytes });
  }
  if (Number(year) < new Date().getUTCFullYear()) {
    const y = await generatedFile('investor_year', `${home.investor.id}:${year}`, userId).catch(() => null);
    if (y) files.push({ name: `${year}-yearly-summary.pdf`, data: y.bytes });
  }
  files.push({ name: `${year}-returns.csv`, data: new TextEncoder().encode(csv) });
  return new Response(zip(files) as unknown as BodyInit, { headers: { ...PRIVATE, 'content-type': 'application/zip', 'content-disposition': `attachment; filename="CarmaCars-statements-${year}.zip"` } });
}

/** "Download as Excel" (migration 0420): a fresh .xlsx with the investor-safe tabs only and working formulas. */
export async function modelExcel(userId: string, reinvest: string | null, aal?: Aal): Promise<Response> {
  const m = await loadInvestorModel(userId, reinvestOf(reinvest), aal);
  const wb = investorWorkbook({ multiplier: multiplierOf(m.terms), rate: m.calc.rate, minimum: m.terms.min_cents / 100, lockupMonths: m.terms.lockup_months,
    amount: m.calc.amount, start: m.calc.start, reinvest: m.calc.reinvest, investorName: m.terms.legal_name, company: m.terms.company, dailyRateCents: m.terms.sheet_daily_rate_cents,
    mine: m.mine.rows.length || m.mine.investedCents ? m.mine : null, generatedOn: m.terms.today });
  return new Response(wb.bytes() as unknown as BodyInit, { headers: { ...PRIVATE, 'content-type': XLSX_TYPE, 'content-disposition': `attachment; filename="CarmaCars-investment-${m.terms.today}.xlsx"` } });
}

/** "Download as PDF": the investment, the schedule and how it works. */
export async function modelPdf(userId: string, reinvest: string | null, aal?: Aal): Promise<Response> {
  const m = await loadInvestorModel(userId, reinvestOf(reinvest), aal);
  const bytes = await investorModelPdf(m, multiplierOf(m.terms));
  return new Response(bytes as unknown as BodyInit, { headers: { ...PRIVATE, 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="CarmaCars-investment-${m.terms.today}.pdf"` } });
}
