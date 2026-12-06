import Link from '@/components/Link';
import { Faq } from '@/components/Faq';
import { KitFold } from './kit/Kit';
import { isKitIcon } from './kit/icons';
import { LuggageFit } from './LuggageFit';
import type { DepthChart, DepthText } from './depth';

// The depth sections on a page (release 35, part M): headings, paragraphs, a table and links, rendered on the server
// with no client code. Release 48: each section is a fold (its heading stays, the detail opens on a tap; the first is
// open), so a long page is a list of headings a reader scans instead of a wall of text. The text is in the page either
// way. The questions are rendered here only when the page has no question list of its own (the caller merges them
// otherwise, and puts them in the FAQPage JSON-LD). The sources are listed under the sections. REQ-678: a section's icon
// beside its heading, its chart (bars drawn with CSS, the values in the text and in a table for screen readers) and its tool.
export function DepthSections({ d, look = 'hub', faq = false, open = 1 }: { d: DepthText; look?: 'hub' | 'vehicle'; faq?: boolean; /** how many sections start open */ open?: number }) {
  if (!d.sections.length) return null;
  const sec = look === 'hub' ? 'car-sec landing__sec' : 'vp-sec';
  const h = look === 'hub' ? 'd2' : 'd3';
  return (
    <div className="depth sk" data-testid="depth" data-depth-words={d.words}>
      <div className="sk-folds">
        {d.sections.map((s, i) => (
          <KitFold key={s.id} id={`h-depth-${s.id}`} h={s.heading} open={i < open} attrs={{ 'data-depth-section': s.id }} icon={isKitIcon(s.icon) ? s.icon : undefined}>
            {s.paras.map((p, k) => <p key={k} className="measure">{p}</p>)}
            {s.chart && <Bars c={s.chart} />}
            {s.tool?.kind === 'luggage' && <LuggageFit litres={s.tool.litres} name={s.heading.replace(/: luggage space$/, '')} />}
            {s.table && (
              <div className="table-scroll" tabIndex={0} role="region" aria-label={s.heading}>
                <table className="data data--min"><thead><tr>{s.table.head.map((x) => <th key={x} scope="col">{x}</th>)}</tr></thead>
                  <tbody>{s.table.rows.map((r, n) => <tr key={n}>{r.map((x, k) => (k === 0 ? <th key={k} scope="row">{x}</th> : <td key={k}>{x}</td>))}</tr>)}</tbody></table>
              </div>
            )}
            {s.links && s.links.length > 0 && <nav aria-label={s.heading}><ul className="linklist landing__cols">{s.links.map((l) => <li key={l.href}><Link prefetch={false} className="link" href={l.href}>{l.label}</Link></li>)}</ul></nav>}
          </KitFold>
        ))}
      </div>
      {faq && d.faq.length > 0 && <section className={sec} aria-labelledby="h-depth-faq"><h2 className={h} id="h-depth-faq">Questions</h2><Faq items={d.faq} /></section>}
      {d.attributions.length > 0 && <p className="xs muted" data-testid="depth-sources" style={{ marginTop: 'var(--s-3)' }}>Sources: {d.attributions.join('; ')}.</p>}
    </div>
  );
}

/** A bar chart: each bar's length is its value over the scale's top (the chart's max, else the largest bar), its value printed beside it. */
function Bars({ c }: { c: DepthChart }) {
  const max = c.max ?? Math.max(...c.bars.map((b) => b.value), 0);
  if (!c.bars.length || max <= 0) return null;
  return (
    <figure className="sk-bars" data-testid="depth-chart">
      <figcaption className="small muted">{c.caption}</figcaption>
      <ul>{c.bars.map((b) => (
        <li key={b.label}><span className="sk-bars__label">{b.label}</span>
          <span className="sk-bars__track" aria-hidden="true"><span className="sk-bars__fill" style={{ '--w': `${Math.max(2, Math.round((100 * b.value) / max))}%` } as React.CSSProperties} /></span>
          <span className="sk-bars__value">{b.text}</span></li>))}</ul>
    </figure>
  );
}
