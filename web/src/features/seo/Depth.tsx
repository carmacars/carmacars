import { Faq } from '@/components/Faq';
import { SEO_WORDS as W } from '@/features/site-pages/seo-copy';
import { Ico } from './kit/icons';
import { LuggageFit } from './LuggageFit';
import { VizChart, VizChips, VizGauge, VizSources, VizSpecs, VizStats, VizSwatches, VizTimeline } from './viz/Viz';
import type { DepthSection, DepthText } from './depth';
import { depthBoard, glanceStats, type Board, type BoardCard, type BoardStat } from './board';

// The depth sections on a page (release 35, part M), rendered on the server with no client code.
// REQ-815 (the owner, Dec 6: the pages "look like just a bunch of FAQs ... make it more aesthetic"): a board of data cards
// instead of a list of folds. The page's key figures first ("At a glance": the score dial and the tiles every section marks
// as key), then one card per section: its icon and heading, its picture (stat tiles, the dial, a chart, swatches, dated rows,
// spec tiles), its first paragraph, and the rest of its text and any long table under "Read more" (in the page either way:
// search engines and screen readers read all of it). The questions are rendered here only when the page has no question
// list of its own. The sources are listed under the cards.
export function DepthSections({ d, look = 'hub', faq = false, glance = true }: { d: DepthText; look?: 'hub' | 'vehicle'; faq?: boolean;
  /** false where the page already shows its GlanceBand under the heading */
  glance?: boolean;
  /** kept for the callers of the fold layout; the board shows every card */
  open?: number }) {
  if (!d.sections.length) return null;
  const b = depthBoard(d);
  return (
    <div className="depth sk vz" data-testid="depth" data-depth-words={d.words}>
      {glance && <Glance items={b.glance} score={b.score} />}
      <div className="vz-board">{b.cards.map((c) => <DepthCard key={c.id} c={c} />)}</div>
      {faq && d.faq.length > 0 && <section className={look === 'hub' ? 'car-sec landing__sec' : 'vp-sec'} aria-labelledby="h-depth-faq"><h2 className={look === 'hub' ? 'd2' : 'd3'} id="h-depth-faq">Questions</h2><Faq items={d.faq} compact /></section>}
      {d.attributions.length > 0 && <VizSources items={d.attributions} />}
    </div>
  );
}

function Glance({ items, score = null, name }: { items: BoardStat[]; score?: Board['score']; name?: string }) {
  if (!items.length) return null;
  return (
    <section className="vz-glance" aria-label={name} aria-labelledby={name ? undefined : 'h-depth-glance'}>
      {!name && <h2 id="h-depth-glance">{W.glance}</h2>}
      <div className="vz-glance__grid">{score && <VizGauge {...score} />}<VizStats items={items} glance /></div>
    </section>
  );
}
/** The "At a glance" band right under a page's heading: the page's own figures, then the key ones of its depth sections (whose
 *  DepthSections then takes glance={false}). name: the band's label on a language page, which has no translated heading for it. */
export function GlanceBand({ stats = [], d, name }: { stats?: BoardStat[]; d?: DepthText | null; name?: string }) {
  const items = glanceStats(stats, d);
  return items.length > 0 && <div className="vz-top on-dark"><div className="wrap vz"><Glance items={items} name={name} /></div></div>;
}

function DepthCard({ c }: { c: BoardCard }) {
  const { s } = c;
  const id = `h-depth-${s.id}`;
  // "2022 Toyota RAV4: performance": the car's name small above, the topic big; the heading's text stays the same
  const head = c.pre ? <><span className="vz-card__pre">{c.pre}<span className="vh">: </span></span><span>{c.title}</span></> : <span>{c.title}</span>;
  return (
    <section className={`vz-card${c.wide ? ' vz-card--wide' : ''}`} aria-labelledby={id} data-depth-section={s.id}>
      <header className="vz-card__head">
        <span className="vz-card__ico" aria-hidden="true"><Ico name={c.icon} /></span>
        <h2 id={id}>{head}</h2>
      </header>
      {s.gauge && <VizGauge {...s.gauge} />}
      {s.stats && !s.glanceOnly && <VizStats items={s.stats} />}
      {c.specs.length > 0 && <VizSpecs rows={c.specs} />}
      {s.chart && <VizChart c={s.chart} />}
      {s.swatches && <VizSwatches items={s.swatches} />}
      {s.timeline && <VizTimeline items={s.timeline} />}
      {s.tool?.kind === 'luggage' && <LuggageFit litres={s.tool.litres} name={s.heading.replace(/: luggage space$/, '')} />}
      {c.table && !c.tableBelow && <DepthTable t={c.table} label={s.heading} />}
      {c.lead && <p className="vz-card__lead">{c.lead}</p>}
      {(c.more.length > 0 || c.tableBelow) && (
        <details className="vz-more">
          <summary>{c.more.length ? W.readMore : W.fullTable}</summary>
          <div className="vz-more__body">{c.more.map((p, k) => <p key={k}>{p}</p>)}{c.tableBelow && <DepthTable t={c.table!} label={s.heading} />}</div>
        </details>
      )}
      {s.links && s.links.length > 0 && <VizChips links={s.links} label={s.heading} />}
    </section>
  );
}
function DepthTable({ t, label }: { t: NonNullable<DepthSection['table']>; label: string }) {
  return (
    <div className="table-scroll vz-table" tabIndex={0} role="region" aria-label={label}>
      <table className="data data--min"><thead><tr>{t.head.map((x) => <th key={x} scope="col">{x}</th>)}</tr></thead>
        <tbody>{t.rows.map((r, n) => <tr key={n}>{r.map((x, k) => (k === 0 ? <th key={k} scope="row">{x}</th> : <td key={k} data-label={t.head[k] ?? ''}>{x}</td>))}</tr>)}</tbody></table>
    </div>
  );
}
