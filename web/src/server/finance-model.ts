import 'server-only';
import { door } from '@/server/door';
import { readInputs, runModel, type ActualMonth, type Inputs, type InvestorOnFile, type Model } from '@/features/finance-model/engine';
import { agreementPdf } from '@/features/agreement/pdf';
import { investorForecastBlocks } from '@/features/finance-model/investor-forecast';
import { longDate } from '@/features/deck/returns';

// Admin > Money > Company model (migration 0420): one read (admin_read finance_model, Admins only in the database), the
// actuals the hourly job stored, the saved assumptions, the investors on file; the forecast runs here, in a few
// milliseconds, from those rows. Nothing is aggregated on a page view.
export interface FinanceRead {
  actuals: ActualMonth[]; computed_at: string | null; inputs: unknown; updated_at: string | null; updated_by: string | null; investors: InvestorOnFile[];
  terms: { min_cents: number; lockup_months: number; payment_day: number; offer_bps: number | null; multiplier: number | string | null }; company: string | null; today: string;
}
export interface FinanceModel { read: FinanceRead; inputs: Inputs; model: Model }

export async function loadFinanceModel(adminId: string): Promise<FinanceModel> {
  const read = await door<FinanceRead>(adminId, 'admin_read', 'finance_model');
  const inputs = readInputs(read.inputs);
  return { read, inputs, model: runModel(read.actuals, inputs, read.investors) };
}

/** The investor forecast as a PDF (REQ-311), with the investor sheets' renderer. */
export function investorForecastPdf({ read, inputs, model }: FinanceModel): Promise<Uint8Array> {
  return agreementPdf(investorForecastBlocks(model, inputs, longDate(read.today)), { title: 'CarmaCars financial forecast', createdAt: new Date(`${read.today}T12:00:00Z`), brand: true, logo: null,
    footer: 'CarmaCars. Financial forecast. Internal, unaudited figures; not a promise of any result.' });
}
