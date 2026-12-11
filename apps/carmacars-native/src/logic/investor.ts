// The investor portal's words and pure rules, read from the website's own copies in web/src/features/app-words (REQ-844:
// one copy, so the website's pages and these screens say and compute the same). No React here.
export * from '../../../../web/src/features/app-words/investor.ts';
export * from '../../../../web/src/features/app-words/investor-pitch.ts';
// both files name a MODEL: the page words win, the deck's slide is PITCH_MODEL
export { MODEL } from '../../../../web/src/features/app-words/investor.ts';
export { MODEL as PITCH_MODEL } from '../../../../web/src/features/app-words/investor-pitch.ts';
export * from '../../../../web/src/features/app-words/investor-returns.ts';
export * from '../../../../web/src/features/app-words/investor-plan.ts';
export * from '../../../../web/src/features/app-words/investor-calc.ts';
export { compact, growth, trendBars, type DeckSearch } from '../../../../web/src/features/app-words/investor-search.ts';
export { headline, figure, change, monthWords, bars as tractionBars, type DeckTraction, type TractionMetric } from '../../../../web/src/features/app-words/investor-traction.ts';
export { AREAS, filterUpdates, type Area, type Update } from '../../../../web/src/features/app-words/investor-updates.ts';
export type { LibraryItem, LibraryKind } from '../../../../web/src/features/app-words/investor-library.ts';
export type { GuideBlock } from '../../../../web/src/features/app-words/investor-guide.ts';
export type { MineSummary, MineRow } from '../../../../web/src/features/investor-model/mine.ts';

/** The terms the Live sheets read (server/investor-model.ts ModelTerms). */
export interface ModelTerms { legal_name: string; min_cents: number; lockup_months: number; payment_day: number; offer_bps: number; multiplier: number | string | null; company: string | null; sheet_daily_rate_cents?: number | null; today: string }
/** The company's multiplier when one is set (server/investor-model.ts multiplierOf). */
export const multiplierOf = (t: Pick<ModelTerms, 'multiplier'>) => { const n = Number(t.multiplier); return Number.isFinite(n) && n > 0 ? n : null; };

/** Month words as the investor pages write them: "November 2026". */
export const monthYear = (s: string) => new Intl.DateTimeFormat('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${s.slice(0, 10)}T12:00:00Z`));
/** Money as the website writes it (lib/format.ts money): with the cents when asked or when there are any. */
export function cents(n: number | null | undefined, withCents = true): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  const c = Math.abs(Math.round(n));
  const whole = Math.floor(c / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${n < 0 ? '−$' : '$'}${whole}${withCents || c % 100 ? `.${String(c % 100).padStart(2, '0')}` : ''}`;
}
const W_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const W_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A date as the investor pages write it (agreement/model.ts when(x, false)): "Mon, Nov 2, 2026", in Toronto. A calendar
 *  day (YYYY-MM-DD) is that day. */
export function day(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d).map((x) => [x.type, x.value]));
  const y = Number(p.year), m = Number(p.month), dd = Number(p.day);
  return `${W_DAY[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]}, ${W_MON[m - 1]} ${dd}, ${y}`;
}
/** The site's paths of the investor's downloads that the app opens through a five-minute link (investor.fileLink). */
export const FILE_PATHS = {
  statement: (id: string) => `/files/investor_statement/${id}`,
  yearly: (key: string) => `/files/investor_year/${key}`,
  yearZip: (y: string) => `/investor/statements/year/${y}`,
  yearCsv: (y: string) => `/investor/statements/year/${y}?format=csv`,
  document: (id: string) => `/investor/documents/${id}`,
  library: (id: string) => `/investor/documents/library/${id}`,
  model: (kind: 'excel' | 'pdf', reinvest: boolean | undefined) => `/investor/model/${kind}${reinvest !== undefined ? `?reinvest=${reinvest ? 1 : 0}` : ''}`,
  guide: '/guide-pdf/investor',
  /** a document sent to sign, or its signed copy (app/sign-document/[id]) */
  signDoc: (id: string) => `/sign-document/${id}`
} as const;
