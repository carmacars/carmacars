import Link from '@/components/Link';
import { Ico, isKitIcon } from '../kit/icons';
import type { DepthChart, DepthStat, DepthWhen } from '../depth';
import '@/styles/seo-viz.css';

// REQ-815 (the owner, Dec 6: "very organized and aesthetic icons and info and graphs and infographics with all of the data
// and the data points"): the picture blocks of the search pages. Server-rendered HTML, CSS and inline SVG, no client code
// and no chart library. Every block prints its figures as text too (a screen reader and a search engine read the same
// numbers a reader sees). Styles: src/styles/seo-viz.css.

const icon = (s: string | undefined) => (isKitIcon(s) ? s : 'sparkle');

/** Stat tiles: an icon, the figure big, its unit small, what it is under it; a thin meter when the figure has a scale. */
export function VizStats({ items, glance }: { items: DepthStat[]; glance?: boolean }) {
  if (!items.length) return null;
  return (
    <ul className={`vz-stats${glance ? ' vz-stats--glance' : ''}`} data-testid={glance ? 'viz-glance' : 'viz-stats'}>
      {items.map((x) => (
        <li key={`${x.label}|${x.value}`} className="vz-stat" data-text={!/^[$US]*[\d.,]+$/.test(x.value) ? 'yes' : undefined}>
          <span className="vz-stat__ico"><Ico name={icon(x.icon)} /></span>
          <span className="vz-stat__v"><b className="num">{x.value}</b>{x.unit && <small>{x.unit}</small>}</span>
          <span className="vz-stat__l">{x.label}</span>
          {typeof x.meter === 'number' && <span className="vz-meter" aria-hidden="true"><span style={{ '--w': `${Math.round(Math.max(0.04, Math.min(1, x.meter)) * 100)}%` } as React.CSSProperties} /></span>}
        </li>
      ))}
    </ul>
  );
}

/** A score dial: a ring filled to value / max, the value in the middle. Green from 7, black from 4, red under 4 (the number
 *  says it too). */
export function VizGauge({ value, max, label }: { value: number; max: number; label: string }) {
  const r = 52, c = 2 * Math.PI * r;
  const share = Math.max(0, Math.min(1, value / max));
  const band = value / max >= 0.7 ? 'good' : value / max >= 0.4 ? 'mid' : 'low';
  return (
    <figure className="vz-gauge" data-band={band} data-testid="viz-gauge">
      <svg viewBox="0 0 128 128" aria-hidden="true" focusable="false">
        <circle cx="64" cy="64" r={r} className="vz-gauge__track" />
        <circle cx="64" cy="64" r={r} className="vz-gauge__fill" strokeDasharray={`${(share * c).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 64 64)" />
      </svg>
      <span className="vz-gauge__n"><b className="num">{Math.round(value * 10) / 10}</b><small>of {max}</small></span>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

const isYears = (c: DepthChart) => c.bars.length >= 4 && c.bars.every((b) => /^\d{4}$/.test(b.label));

/** A chart: model years as columns (a trend reads left to right), anything else as ranked bars. */
export function VizChart({ c }: { c: DepthChart }) {
  const max = c.max ?? Math.max(...c.bars.map((b) => b.value), 0);
  if (!c.bars.length || max <= 0) return null;
  const w = (v: number) => `${Math.max(3, Math.round((100 * v) / max))}%`;
  if (isYears(c)) {
    const lo = Math.min(...c.bars.map((b) => b.value));
    return (
      <figure className="vz-cols" data-testid="depth-chart">
        <figcaption>{c.caption}</figcaption>
        <div className="vz-cols__scroll" tabIndex={0} role="region" aria-label={c.caption}>
          <ol style={{ '--n': c.bars.length } as React.CSSProperties}>{c.bars.map((b) => (
            <li key={b.label} data-best={b.value === lo && /lower/i.test(c.caption) ? 'yes' : undefined}>
              <span className="vz-cols__v num">{b.text}</span>
              <span className="vz-cols__bar" style={{ '--h': w(b.value) } as React.CSSProperties} aria-hidden="true" />
              <span className="vz-cols__x num">{b.label}</span>
            </li>))}</ol>
        </div>
      </figure>
    );
  }
  return (
    <figure className="vz-bars" data-testid="depth-chart">
      <figcaption>{c.caption}</figcaption>
      <ul>{c.bars.map((b) => (
        <li key={b.label}><span className="vz-bars__label">{b.label}</span>
          <span className="vz-bars__track" aria-hidden="true"><span className="vz-bars__fill" style={{ '--w': w(b.value) } as React.CSSProperties} /></span>
          <span className="vz-bars__value num">{b.text}</span></li>))}</ul>
    </figure>
  );
}

// a paint name to a colour to draw: the most specific word first; a name with no colour word gets a neutral chip
const PAINT: Array<[RegExp, string]> = [
  [/burgundy|maroon|wine|merlot/i, '#6d1a24'], [/navy|midnight blue|deep blue|abyss/i, '#1b2a4a'], [/sky|aqua|teal|turquoise|cyan|lagoon/i, '#3d9ab8'],
  [/white|pearl|ivory|snow|glacier|frost|alpine|chalk/i, '#f3f3f1'], [/black|ebony|onyx|obsidian|jet|raven/i, '#141414'],
  [/silver|platinum|steel|chrome|sterling|celestial/i, '#c3c6cb'], [/gr[ae]y|graphite|gunmetal|charcoal|magnetic|titanium|slate|ash|storm|cement/i, '#686d75'],
  [/red|ruby|crimson|scarlet|cherry|flame|rosso/i, '#b3121f'], [/blue|sapphire|cobalt|ocean|azure|indigo/i, '#1f4e9c'],
  [/green|emerald|olive|forest|army|moss|jade|lime/i, '#2f6b3f'], [/brown|bronze|copper|mocha|espresso|chestnut|cocoa|caramel/i, '#6b4a2f'],
  [/beige|sand|champagne|cream|tan|khaki|desert|dune|almond/i, '#d6c5a1'], [/gold/i, '#c9a23f'], [/orange|sunset|tangerine|amber/i, '#e0701e'],
  [/yellow/i, '#e3c622'], [/purple|violet|plum|lavender|amethyst/i, '#5b3a7a']
];
export const paintColour = (name: string) => PAINT.find(([re]) => re.test(name))?.[1] ?? null;

/** Paint swatches: a chip of the colour (drawn from its name), the name, the paint code. */
export function VizSwatches({ items }: { items: Array<{ name: string; code?: string }> }) {
  if (!items.length) return null;
  return (
    <ul className="vz-swatches" data-testid="viz-swatches">
      {items.map((x) => { const c = paintColour(x.name); return (
        <li key={`${x.name}|${x.code ?? ''}`}><span className="vz-swatch" data-none={c ? undefined : 'yes'} style={c ? ({ '--c': c } as React.CSSProperties) : undefined} aria-hidden="true" />
          <span><b>{x.name}</b>{x.code && <small>{x.code}</small>}</span></li>); })}
    </ul>
  );
}

/** Dated rows (events, recall campaigns): the date as a chip, what it is, where or what part. */
export function VizTimeline({ items }: { items: DepthWhen[] }) {
  if (!items.length) return null;
  return (
    <ol className="vz-time" data-testid="viz-timeline">
      {items.map((x, i) => <li key={`${x.title}|${i}`}>{x.when && <span className="vz-time__when num">{x.when}</span>}<b>{x.href ? <Link prefetch={false} className="link" href={x.href}>{x.title}</Link> : x.title}</b>{x.sub && <span className="vz-time__sub">{x.sub}</span>}</li>)}
    </ol>
  );
}

/** Label and value pairs as spec tiles (a two-column table of a section). */
export function VizSpecs({ rows }: { rows: string[][] }) {
  if (!rows.length) return null;
  return <dl className="vz-specs" data-testid="viz-specs">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

/** Links as chips. */
export function VizChips({ links, label }: { links: Array<{ href: string; label: string }>; label: string }) {
  if (!links.length) return null;
  const chip = (l: { href: string; label: string }) => <li key={l.href}><Link prefetch={false} href={l.href}>{l.label}<Ico name="arrow" /></Link></li>;
  // a long list shows 8 and keeps the rest one tap away (in the page either way)
  return <nav aria-label={label}><ul className="vz-chips">{links.slice(0, 8).map(chip)}</ul>
    {links.length > 10 && <details className="vz-more"><summary>All {links.length}</summary><ul className="vz-chips">{links.slice(8).map(chip)}</ul></details>}
    {links.length > 8 && links.length <= 10 && <ul className="vz-chips">{links.slice(8).map(chip)}</ul>}</nav>;
}

/** The sources under a board. A source given as a web address prints as its site name (nhtsa.gov), never the raw address: a
 *  long address is one unbreakable word and pushed the page past the screen edge on phones (Dec 6, REQ-815). One line per
 *  label, sites in order, repeats dropped. */
export function VizSources({ items }: { items: string[] }) {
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
  return (
    <dl className="vz-sources" data-testid="depth-sources">
      <dt className="vz-sources__title">Sources</dt>
      {[...by].map(([label, list]) => <dd key={label}><b>{label}:</b> {list.join(', ')}</dd>)}
    </dl>
  );
}
