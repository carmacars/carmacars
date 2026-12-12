import { realUser } from '@/server/portal/data';
import { door } from '@/server/door';
import { rateReportCsv, rateReportFileName, type RateReport } from '@/features/insurance/rates';
import { rateReportPdf } from '@/features/insurance/rates-pdf';

// REQ-975 (6568): Insurance replacements, authorized vs billed, as CSV or PDF, for whoever works insurance replacements
// (an Admin, Finance or customer service: the database checks who). GET ?format=csv|pdf&insurer=&from=&to=&above=1
export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  const user = await realUser();
  if (!user) return new Response('Not found', { status: 404 });
  const q = new URL(req.url).searchParams;
  const format = q.get('format') === 'pdf' ? 'pdf' : 'csv';
  const insurer = q.get('insurer'), from = q.get('from'), to = q.get('to');
  try {
    const r = await door<RateReport>(user.id, 'ops_read', 'insurer_rate_report', {
      insurer: insurer && UUID.test(insurer) ? insurer : null, from: from && DAY.test(from) ? from : null, to: to && DAY.test(to) ? to : null, above: q.get('above') === '1' });
    const headers = { 'cache-control': 'no-store', 'content-disposition': `attachment; filename="${rateReportFileName(r.today, format)}"` };
    if (format === 'pdf') return new Response(await rateReportPdf(r) as unknown as BodyInit, { headers: { ...headers, 'content-type': 'application/pdf' } });
    return new Response(rateReportCsv(r), { headers: { ...headers, 'content-type': 'text/csv; charset=utf-8' } });
  } catch { return new Response('Not found', { status: 404 }); }
}
