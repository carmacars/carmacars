import { factStat, type BoardStat } from '@/features/seo/board';
import type { DepthChart } from '@/features/seo/depth';
import { VizChart } from '@/features/seo/viz/Viz';
import { dollars, type Dim, type Spec } from './content';
import type { MakePage, ModelPage } from './data';

// REQ-815: the "At a glance" tiles and the charts of the make, buying and search term pages, from the figures each page has
// already read (no read of its own). A figure the page does not have is left out.

export type MakeRow = { slug: string; name: string; models?: number };
type Models = MakePage['models'];
const span = (ys: number[]) => (Math.min(...ys) === Math.max(...ys) ? String(ys[0]) : `${Math.min(...ys)} to ${Math.max(...ys)}`);
const stat = (value: string, label: string, icon: BoardStat['icon'], unit?: string): BoardStat => ({ value, label, icon, ...(unit ? { unit } : {}) });
const isEv = (m: Models[number]) => m.fuels.includes('electric');

/** The index pages (/buy, /t/<term>): how many makes and models have a page. */
export function indexStats(makes: MakeRow[]): BoardStat[] {
  const models = makes.reduce((n, m) => n + (m.models ?? 0), 0);
  const top = [...makes].sort((a, b) => (b.models ?? 0) - (a.models ?? 0))[0];
  return makes.length ? [stat(String(makes.length), 'Makes', 'car'), ...(models ? [stat(models.toLocaleString('en-CA'), 'Models', 'fleet')] : []),
    ...(top?.models && makes.length > 1 ? [stat(String(top.models), `Most models: ${top.name}`, 'star')] : [])] : [];
}
export const makesChart = (makes: MakeRow[]): DepthChart => ({ caption: 'Models by make', bars: makes.filter((m) => m.models).sort((a, b) => b.models! - a.models!).slice(0, 10).map((m) => ({ label: m.name, value: m.models!, text: String(m.models) })) });

/** A make's models: how many, which years, the lowest fuel use, the electric and hybrid ones. */
export function makeStats(models: Models): BoardStat[] {
  if (!models.length) return [];
  const gas = models.filter((m) => m.l100_min !== null && !isEv(m)).sort((a, b) => Number(a.l100_min) - Number(b.l100_min))[0];
  const far = models.filter((m) => m.ev_range_max).sort((a, b) => b.ev_range_max! - a.ev_range_max!)[0];
  const evs = models.filter(isEv).length, hybrids = models.filter((m) => m.fuels.some((f) => f === 'hybrid' || f === 'plug_in_hybrid')).length;
  return [stat(String(models.length), 'Models', 'car'), stat(span(models.flatMap((m) => [m.first_year, m.last_year])), 'Years', 'calendar'),
    ...(gas ? [stat(Number(gas.l100_min).toFixed(1), `Lowest fuel use: ${gas.name}`, 'fuel', 'L/100 km')] : []),
    ...(far ? [stat(String(far.ev_range_max), `Longest electric range: ${far.name}`, 'plug', 'km')] : []),
    ...(evs ? [stat(String(evs), evs === 1 ? 'Electric model' : 'Electric models', 'plug')] : []),
    ...(hybrids ? [stat(String(hybrids), hybrids === 1 ? 'Model with a hybrid' : 'Models with a hybrid', 'drop')] : [])];
}
export const modelsChart = (models: Models): DepthChart => ({ caption: 'Lowest fuel use by model, L/100 km combined',
  bars: models.filter((m) => m.l100_min !== null && !isEv(m)).sort((a, b) => Number(a.l100_min) - Number(b.l100_min)).slice(0, 10).map((m) => ({ label: m.name, value: Number(m.l100_min), text: Number(m.l100_min).toFixed(1) })) });

/** A model's years: how many, which, the lowest fuel use of any. */
export function modelStats(years: ModelPage['years']): BoardStat[] {
  if (!years.length) return [];
  const best = years.filter((y) => y.l100_min !== null && y.kwh100_min === null).sort((a, b) => Number(a.l100_min) - Number(b.l100_min))[0];
  const far = years.filter((y) => y.ev_range_max).sort((a, b) => b.ev_range_max! - a.ev_range_max!)[0];
  return [...(years.length > 1 ? [stat(String(years.length), 'Model years', 'car')] : []), stat(span(years.map((y) => y.year)), years.length > 1 ? 'Years' : 'Model year', 'calendar'),
    ...(best ? [stat(Number(best.l100_min).toFixed(1), `Lowest fuel use: ${best.year}`, 'fuel', 'L/100 km')] : []),
    ...(far ? [stat(String(far.ev_range_max), `Longest electric range: ${far.year}`, 'plug', 'km')] : [])];
}
const inYears = <T extends { year: number }>(ys: T[]) => [...ys].sort((a, b) => a.year - b.year);
export const yearsChart = (years: ModelPage['years']): DepthChart => ({ caption: 'Fuel use by model year, L/100 km combined (lower is better)',
  bars: inYears(years.filter((y) => y.l100_min !== null && y.kwh100_min === null)).map((y) => ({ label: String(y.year), value: Number(y.l100_min), text: Number(y.l100_min).toFixed(1) })) });

/** What a detailer, a body shop or a buyer asks of one car: its size, what 100 km cost, what owners reported to NHTSA. */
export function carStats({ dims, sp, svc, complaints }: { dims: Dim[]; sp: Spec[]; svc: boolean; complaints: number | null }): BoardStat[] {
  const d = dims[0], cost = sp.find((s) => s.cost100 !== null);
  const m = (cm: number | null | undefined, label: string) => (svc && cm ? [stat((cm / 100).toFixed(2), label, 'gauge', 'm')] : []);
  return [...m(d?.width_cm, 'Width'), ...m(d?.height_cm, 'Height'), ...(svc && d?.curb_kg ? [stat(Math.round(d.curb_kg).toLocaleString('en-CA'), 'Curb weight', 'gauge', 'kg')] : []),
    ...(!svc && cost ? [stat(dollars(cost.cost100), 'Per 100 km at our prices', 'dollar')] : []),
    ...(complaints !== null ? [stat(complaints.toLocaleString('en-CA'), complaints === 1 ? 'Owner complaint to NHTSA' : 'Owner complaints to NHTSA', 'users')] : [])];
}
export const complaintsByYear = (ys: Array<{ year: number; complaints: number }>): DepthChart => ({ caption: 'Owner complaints by model year (lower is better)', bars: inYears(ys).map((y) => ({ label: String(y.year), value: y.complaints, text: y.complaints.toLocaleString('en-CA') })) });
export const complaintsByPart = (parts: Array<{ component: string; n: number }>): DepthChart => ({ caption: 'What owners complained about', bars: parts.slice(0, 8).map((k) => ({ label: k.component.charAt(0) + k.component.slice(1).toLowerCase(), value: k.n, text: k.n.toLocaleString('en-CA') })) });

/** A chart inside a vehicle page's own section: two bars at least, else there is nothing to compare. */
export function SectionChart({ c }: { c: DepthChart }) {
  return c.bars.length > 1 && <div className="vz"><VizChart c={c} /></div>;
}
export const headStats = (facts: Array<[string, string]>) => facts.filter(([, v]) => v).map(factStat);
