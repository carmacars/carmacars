import { localRedirect } from '@/lib/http/local-redirect';
import { assertAdmin } from '@/server/admin/data';
import { investorForecastPdf, loadFinanceModel } from '@/server/finance-model';
import { forecastBlocked } from '@/features/finance-model/investor-forecast';

// "Investor forecast (PDF)" on Admin > Money > Company model (REQ-311): the forecast an Admin reads, then adds under
// Investors > Documents. Admins only, here and in the database (admin_read finance_model).
export const dynamic = 'force-dynamic';

export async function GET() {
  let admin;
  try { admin = await assertAdmin(); } catch { return localRedirect('/admin/no-access', 302); }
  const m = await loadFinanceModel(admin.id);
  if (forecastBlocked(m.model, m.inputs)) return localRedirect('/admin/money/model?tab=assumptions', 302);
  return new Response(await investorForecastPdf(m) as unknown as BodyInit, { headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="CarmaCars-financial-forecast-${m.read.today}.pdf"`,
    'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' } });
}
