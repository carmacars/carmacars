// The financial forecast an investor may read (REQ-311; the owner, Dec 23 2026: "Car count and costs too"), made from the
// Company model: the same months and years as the page, so a new download always carries the current figures. The fleet
// insurance premium stays private: it is inside one line with the other running costs, and the assumptions never state it.
// Admins only: an Admin reads it, then adds it under Investors > Documents. Pure: server/finance-model.ts makes the PDF.
import type { Block } from '../agreement/model.ts';
import type { Inputs, Model, ModelMonth } from './engine.ts';

const $ = (n: number) => `${n < -0.5 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-CA')}`;
const pct = (n: number) => `${+(n * 100).toFixed(1)}%`;
const month = (iso: string) => new Intl.DateTimeFormat('en-CA', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 7)}-15T12:00:00Z`));
const running = (m: ModelMonth) => m.opex.insurance + m.opex.software + m.opex.repairs + m.opex.other;

/** Why the forecast cannot be made yet, in words for the Admin; null when it can. */
export function forecastBlocked(model: Model, inputs: Inputs): string | null {
  if (!model.latestActual) return 'The forecast needs one complete month of actuals first.';
  if (inputs.insurancePremium === null) return 'Enter the fleet insurance premium in Assumptions first: without it the forecast shows too much profit.';
  return null;
}

export function investorForecastBlocks(model: Model, inputs: Inputs, on: string): Block[] {
  const ys = model.years, all = model.months;
  const of = (y: number) => all.filter((m) => m.year === y);
  const sum = (y: number, f: (m: ModelMonth) => number) => of(y).reduce((t, m) => t + f(m), 0);
  const next = all.filter((m) => m.kind === 'F').slice(0, 12);
  const line = (label: string, f: (y: number) => string) => [label, ...ys.map((y) => f(y.year))];
  const yr = (y: number) => ys.find((x) => x.year === y)!;
  const grow = (n: number) => (n === 0 ? 'no change' : `${n > 0 ? 'up' : 'down'} ${pct(Math.abs(n))}`);
  const blocks: Block[] = [
    { t: 'title', text: 'CarmaCars financial forecast' },
    { t: 'p', text: `Made on ${on}. It starts from our real results up to ${month(model.latestActual!)} and projects from there. Figures are in Canadian dollars, before HST, and are internal and unaudited.` },
    { t: 'p', text: 'This is a forecast, not a promise. Real results will differ, and may be much lower. What you earn is set by your signed agreement, not by this forecast. You could lose all of the money you invest.' },
    { t: 'h2', text: 'Five years at a glance' },
    { t: 'table', head: ['', ...ys.map((y) => `Year ${y.year}, to ${month(y.to)}`)], rows: [
      line('Cars at year end', (y) => String(Math.round(yr(y).carsEnd))),
      line('Rental income', (y) => $(yr(y).rental)),
      line('Fees and extras', (y) => $(yr(y).fees)),
      line('Paid to owners, partners and sales', (y) => $(-yr(y).paidOut)),
      line('Net revenue', (y) => $(yr(y).netRevenue)),
      line('Payment processing', (y) => $(-yr(y).processing)),
      line('Staff', (y) => $(-sum(y, (m) => m.opex.staff))),
      line('Marketing', (y) => $(-sum(y, (m) => m.opex.marketing))),
      line('Insurance, repairs, software and other', (y) => $(-sum(y, running))),
      line('Operating profit (EBITDA)', (y) => $(yr(y).ebitda)),
      line('Returns paid to investors', (y) => $(-yr(y).investorReturns)),
      line('Tax', (y) => $(-yr(y).tax)),
      line('Net income', (y) => $(yr(y).netIncome)),
      line('Cash at year end', (y) => $(yr(y).closingCash))
    ] },
    { t: 'h2', text: 'The next 12 months' },
    { t: 'table', head: ['Month', 'Cars', 'Rented', 'Net revenue', 'Costs', 'EBITDA', 'Cash at end'],
      rows: next.map((m) => [month(m.month), String(Math.round(m.cars)), pct(m.util), $(m.netRevenue), $(m.processing + m.opexTotal), $(m.ebitda), $(m.closingCash)]) },
    { t: 'p', text: model.breakEven ? `Operating profit stays above zero from ${month(model.breakEven)} in this forecast.` : 'Operating profit does not stay above zero within the five years of this forecast.' }
  ];
  if (model.cashLow && model.cashLow.cash < 0) blocks.push({ t: 'p', text: `Cash falls to ${$(model.cashLow.cash)} in ${month(model.cashLow.month)}. The company would need new money or lower costs before then.` });
  blocks.push({ t: 'h2', text: 'What we assume' }, { t: 'ul', items: [
    `Cars: ${Math.round(model.base.cars)} at the end of ${month(model.base.month!)}, then ${inputs.carsAddedPerMonth} more a month for ${inputs.addMonths} months. Cars of partner rental companies are not counted.`,
    `Time on rent: from ${pct(model.base.util)} of days to ${pct(inputs.utilTarget)} within ${inputs.utilRampMonths} months.`,
    `Rental income: ${$(model.base.ratePerDay)} a rented day, ${grow(inputs.rateGrowth)} each year.`,
    `Fees and extras: ${pct(model.base.feePct)} of rental income. We keep ${pct(model.base.companyKeepPct)} of rental income after owners, partners and sales are paid.`,
    `Payment processing: ${pct(inputs.processingPct)} of what renters pay. Costs: ${grow(inputs.costGrowth)} each year, plus planned hires.`,
    inputs.raises.length ? `New money from investors: ${$(inputs.raises.reduce((t, r) => t + r.amount, 0))} in total, with returns of ${pct(inputs.investorRate)} a year after ${inputs.lockupMonths} months.` : 'New money from investors: none.',
    `Tax: ${pct(inputs.taxRate)} of profit.`
  ] }, { t: 'p', text: 'A cost with no recorded amount in a past month uses the assumed amount for that month.' });
  return blocks;
}
