// REQ-815's data board as data (REQ-844): what DepthSections draws on the website and the app draws natively (the mobile
// API's 'board' block). The page's key figures first ("At a glance": the score dial and the tiles every section marks as key),
// then one card per section: its icon, its heading (the car's name small above the topic), its picture (stat tiles, the dial,
// a chart, swatches, dated rows, spec tiles, a table), its first paragraph, the rest under "Read more", its links; then the
// sources by label. Pure; relative imports only.
import { isKitIcon, paintColour, type KitIcon } from '../design/seo-kit.ts';
import type { DepthChart, DepthSection, DepthStat, DepthText, DepthWhen } from './depth.ts';
import { SECTION_ICON } from './vehicle-sections.ts';

export type BoardStat = DepthStat & { icon: KitIcon };
export interface BoardCard {
  s: DepthSection; id: string; icon: KitIcon; pre: string | null; title: string;
  stats: BoardStat[]; specs: string[][]; chart: DepthChart | null; swatches: Array<{ name: string; code?: string; colour: string | null }>; timeline: DepthWhen[];
  table: DepthSection['table'] | null; tableBelow: boolean; wide: boolean; lead: string | null; more: string[];
}
export interface Board { glance: BoardStat[]; score: DepthSection['gauge'] | null; cards: BoardCard[]; sources: Array<[string, string[]]> }

const icon = (s: string | undefined): KitIcon => (isKitIcon(s) ? s : 'sparkle');
/** A two-column table of short values is a list of label and value pairs: drawn as spec tiles. */
const isPairs = (t: DepthSection['table']) => !!t && t.head.length === 2 && t.rows.length <= 10 && t.rows.every((r) => (r[1] ?? '').length <= 70);
/** A chart of model years draws as columns (a trend reads left to right), anything else as ranked bars. */
export const isYears = (c: DepthChart) => c.bars.length >= 4 && c.bars.every((b) => /^\d{4}$/.test(b.label));
/** A bar's length, a share of the chart's top (at least 3%, so a small figure still shows). */
export const barShare = (v: number, max: number) => Math.max(3, Math.round((100 * v) / max));
/** A column chart marks its lowest year when lower is better. */
export const bestBar = (c: DepthChart, v: number) => v === Math.min(...c.bars.map((b) => b.value)) && /lower/i.test(c.caption);
/** A stat tile's meter, 4% to 100%. */
export const meterShare = (m: number) => Math.round(Math.max(0.04, Math.min(1, m)) * 100);

export function boardCard(s: DepthSection): BoardCard {
  // the place and hub pages' sections carry no icon of their own: the vehicle pages' icon for the same topic
  const ic = icon(s.icon ?? SECTION_ICON[s.id]);
  const pairs = isPairs(s.table);
  const covered = new Set((s.stats ?? []).map((x) => x.label.toLowerCase()));
  const specs = pairs ? s.table!.rows.filter((r) => !covered.has(r[0]!.toLowerCase())) : [];
  const picture = !!(s.stats?.length || s.gauge || s.chart || s.swatches?.length || s.timeline?.length || specs.length || s.tool);
  // a long table goes under "Read more" when the card already has a picture of the same figures; else it is the picture
  const table = s.table && !pairs ? s.table : null;
  const [lead, ...more] = s.paras;
  // "2022 Toyota RAV4: performance": the car's name small above, the topic big
  const cut = s.heading.indexOf(': ');
  return { s, id: s.id, icon: ic, pre: cut > 0 ? s.heading.slice(0, cut) : null, title: cut > 0 ? s.heading.slice(cut + 2) : s.heading,
    stats: (s.stats ?? []).map((x) => ({ ...x, icon: icon(x.icon) })), specs, chart: s.chart && s.chart.bars.length ? s.chart : null,
    swatches: (s.swatches ?? []).map((x) => ({ ...x, colour: paintColour(x.name) })), timeline: s.timeline ?? [],
    table, tableBelow: !!table && picture,
    wide: !!(s.timeline?.length || (table && !picture) || (s.chart && s.chart.bars.length > 6) || s.tool || (s.links?.length ?? 0) > 6 || (s.stats?.length ?? 0) > 4),
    lead: lead ?? null, more };
}

/** The sources under a board. A source given as a web address prints as its site name (nhtsa.gov), never the raw address: a
 *  long address is one unbreakable word and pushed the page past the screen edge on phones (Dec 6, REQ-815). One line per
 *  label, sites in order, repeats dropped. */
export function boardSources(items: string[]): Array<[string, string[]]> {
  const by = new Map<string, string[]>();
  for (const raw of items) {
    const m = /^([^:]{1,60}):\s*(.+)$/.exec(raw.trim());
    const labelled = m?.[1] && m[2] && !/^https?$/i.test(m[1]) ? { label: m[1].trim(), text: m[2].trim() } : null;
    const label = labelled?.label ?? 'Data';
    const text = labelled?.text ?? raw.trim();
    let shown = text;
    if (/^https?:\/\//i.test(text)) { try { shown = new URL(text).hostname.replace(/^www\./, ''); } catch { /* not an address: keep the text */ } }
    const list = by.get(label) ?? by.set(label, []).get(label)!;
    if (!list.includes(shown)) list.push(shown);
  }
  return [...by];
}

/** The tiles the sections mark as key, each once, 8 at most. */
function keyStats(d: DepthText): BoardStat[] {
  const seen = new Set<string>();
  const out: BoardStat[] = [];
  for (const s of d.sections) for (const x of s.stats ?? []) {
    const k = `${x.label}|${x.value}`;
    if (x.key && !seen.has(k) && out.length < 8) { seen.add(k); out.push({ ...x, icon: icon(x.icon ?? s.icon ?? SECTION_ICON[s.id]) }); }
  }
  return out;
}

/** A page's label and value ("From us", "10 km") as a tile: the figure, its unit, an icon for what it is. Words stay whole. */
export function factStat([label, value]: readonly [string, string]): BoardStat {
  const m = /^(from )?([$US]*\d[\d.,]*)(?: (.+))?$/.exec(value);
  const named = ([[/deliver/i, 'truck'], [/airport/i, 'plane'], [/venue/i, 'pin'], [/^when$|years?$/i, 'calendar'], [/^from us$/i, 'route'], [/handover/i, 'key'], [/combined/i, 'fuel'],
    [/recall/i, 'shield'], [/length/i, 'route'], [/body|cars|models|for sale/i, 'car']] as Array<[RegExp, KitIcon]>).find(([r]) => r.test(label))?.[1];
  const ic: KitIcon = named ?? (/\$/.test(value) ? 'dollar' : /\d{4}/.test(value) ? 'calendar' : 'pin');
  return m ? { value: m[2]!, ...(m[3] ? { unit: m[3] } : {}), label: m[1] ? `${label}, from` : label, icon: ic } : { value, label, icon: ic };
}
/** The page's own figures first, then its sections' key tiles; a figure both give (10 km and 9.9 km from us, a price a day) shows once. */
export function glanceStats(page: BoardStat[], d?: DepthText | null): BoardStat[] {
  const keys = d ? keyStats(d) : [];
  if (!page.length && keys.length < 3) return [];
  const same = (a: BoardStat, b: BoardStat) => a.label === b.label || (!!a.unit && a.unit === b.unit && a.icon === b.icon);
  return [...page, ...keys.filter((k) => !page.some((p) => same(p, k)))].slice(0, 8);
}

export function depthBoard(d: DepthText): Board {
  const glance = keyStats(d);
  const score = d.sections.find((s) => s.gauge)?.gauge ?? null;
  return { glance: glance.length >= 3 || (score && glance.length) ? glance : [], score: glance.length >= 3 || (score && glance.length) ? score : null,
    cards: d.sections.map(boardCard), sources: boardSources(d.attributions) };
}
