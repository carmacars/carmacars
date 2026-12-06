import { Faq } from '@/components/Faq';
import { Ico, isKitIcon } from './kit/icons';
import { LuggageFit } from './LuggageFit';
import { VizChart, VizChips, VizGauge, VizSpecs, VizStats, VizSwatches, VizTimeline } from './viz/Viz';
import type { DepthSection, DepthStat, DepthText } from './depth';
import { SECTION_ICON } from './vehicle-sections';

// The depth sections on a page (release 35, part M), rendered on the server with no client code.
// REQ-815 (the owner, Dec 6: the pages "look like just a bunch of FAQs ... make it more aesthetic"): a board of data cards
// instead of a list of folds. The page's key figures first ("At a glance": the score dial and the tiles every section marks
// as key), then one card per section: its icon and heading, its picture (stat tiles, the dial, a chart, swatches, dated rows,
// spec tiles), its first paragraph, and the rest of its text and any long table under "Read more" (in the page either way:
// search engines and screen readers read all of it). The questions are rendered here only when the page has no question
// list of its own. The sources are listed under the cards.
export function DepthSections({ d, look = 'hub', faq = false }: { d: DepthText; look?: 'hub' | 'vehicle'; faq?: boolean;
  /** kept for the callers of the fold layout; the board shows every card */
  open?: number }) {
  if (!d.sections.length) return null;
  const seen = new Set<string>();
  const glance: DepthStat[] = [];
  for (const s of d.sections) for (const x of s.stats ?? []) {
    const k = `${x.label}|${x.value}`;
    if (x.key && !seen.has(k) && glance.length < 8) { seen.add(k); glance.push({ ...x, icon: x.icon ?? s.icon ?? SECTION_ICON[s.id] }); }
  }
  const score = d.sections.find((s) => s.gauge)?.gauge;
  return (
    <div className="depth sk vz" data-testid="depth" data-depth-words={d.words}>
      {(glance.length >= 3 || (score && glance.length)) && (
        <section className="vz-glance" aria-labelledby="h-depth-glance">
          <h2 id="h-depth-glance">At a glance</h2>
          <div className="vz-glance__grid">{score && <VizGauge {...score} />}<VizStats items={glance} glance /></div>
        </section>
      )}
      <div className="vz-board">{d.sections.map((s) => <Card key={s.id} s={s} />)}</div>
      {faq && d.faq.length > 0 && <section className={look === 'hub' ? 'car-sec landing__sec' : 'vp-sec'} aria-labelledby="h-depth-faq"><h2 className={look === 'hub' ? 'd2' : 'd3'} id="h-depth-faq">Questions</h2><Faq items={d.faq} compact /></section>}
      {d.attributions.length > 0 && <p className="vz-sources" data-testid="depth-sources">Sources: {d.attributions.join('; ')}.</p>}
    </div>
  );
}

/** A two-column table of short values is a list of label and value pairs: drawn as spec tiles. */
const isPairs = (t: DepthSection['table']) => !!t && t.head.length === 2 && t.rows.length <= 10 && t.rows.every((r) => (r[1] ?? '').length <= 70);

function Card({ s }: { s: DepthSection }) {
  const id = `h-depth-${s.id}`;
  // the place and hub pages' sections carry no icon of their own: the vehicle pages' icon for the same topic
  const ic = s.icon ?? SECTION_ICON[s.id];
  const icon = isKitIcon(ic) ? ic : 'sparkle';
  const pairs = isPairs(s.table);
  const covered = new Set((s.stats ?? []).map((x) => x.label.toLowerCase()));
  const specRows = pairs ? s.table!.rows.filter((r) => !covered.has(r[0]!.toLowerCase())) : [];
  const picture = !!(s.stats?.length || s.gauge || s.chart || s.swatches?.length || s.timeline?.length || specRows.length || s.tool);
  // a long table goes under "Read more" when the card already has a picture of the same figures; else it is the picture
  const table = s.table && !pairs ? s.table : null;
  const tableBelow = !!table && picture;
  const wide = !!(s.timeline?.length || (table && !tableBelow) || (s.chart && s.chart.bars.length > 6) || s.tool || (s.links?.length ?? 0) > 6 || (s.stats?.length ?? 0) > 4);
  const [lead, ...rest] = s.paras;
  // "2022 Toyota RAV4: performance": the car's name small above, the topic big; the heading's text stays the same
  const cut = s.heading.indexOf(': ');
  const head = cut > 0 ? <><span className="vz-card__pre">{s.heading.slice(0, cut)}<span className="vh">: </span></span><span>{s.heading.slice(cut + 2)}</span></> : <span>{s.heading}</span>;
  return (
    <section className={`vz-card${wide ? ' vz-card--wide' : ''}`} aria-labelledby={id} data-depth-section={s.id}>
      <header className="vz-card__head">
        <span className="vz-card__ico" aria-hidden="true"><Ico name={icon} /></span>
        <h2 id={id}>{head}</h2>
      </header>
      {s.gauge && <VizGauge {...s.gauge} />}
      {s.stats && <VizStats items={s.stats} />}
      {specRows.length > 0 && <VizSpecs rows={specRows} />}
      {s.chart && <VizChart c={s.chart} />}
      {s.swatches && <VizSwatches items={s.swatches} />}
      {s.timeline && <VizTimeline items={s.timeline} />}
      {s.tool?.kind === 'luggage' && <LuggageFit litres={s.tool.litres} name={s.heading.replace(/: luggage space$/, '')} />}
      {table && !tableBelow && <Table t={table} label={s.heading} />}
      {lead && <p className="vz-card__lead">{lead}</p>}
      {(rest.length > 0 || tableBelow) && (
        <details className="vz-more">
          <summary>{rest.length ? 'Read more' : 'See the full table'}</summary>
          <div className="vz-more__body">{rest.map((p, k) => <p key={k}>{p}</p>)}{tableBelow && <Table t={table!} label={s.heading} />}</div>
        </details>
      )}
      {s.links && s.links.length > 0 && <VizChips links={s.links} label={s.heading} />}
    </section>
  );
}

function Table({ t, label }: { t: NonNullable<DepthSection['table']>; label: string }) {
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
      <table className="data data--min"><thead><tr>{t.head.map((x) => <th key={x} scope="col">{x}</th>)}</tr></thead>
        <tbody>{t.rows.map((r, n) => <tr key={n}>{r.map((x, k) => (k === 0 ? <th key={k} scope="row">{x}</th> : <td key={k}>{x}</td>))}</tr>)}</tbody></table>
    </div>
  );
}
