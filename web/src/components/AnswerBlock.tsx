import { SEO_WORDS } from '@/features/site-pages/seo-copy';
// The short answer at the top of a key page (docs/changes/2026-10-23-ai-search.md): one sentence on who, what, where,
// the price from and how to book, the facts as rows, and the day those facts last changed. People skim it; AI answer
// engines quote it. Every value comes from the database; a row without a value is left out, never filled in.
const fmt = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

export function AnswerBlock({ lead, rows, updated, title = SEO_WORDS.answerH, fold = false }: { /** REQ-1342: the rows open on a tap (they stay in the page for search and AI engines) */ fold?: boolean; lead: string; rows: Array<[string, string]>; updated?: string | null; title?: string }) {
  const body = <>
    {rows.length > 0 && <dl className="answer__facts">{rows.map(([k, v]) => <div key={k} data-long={v.length > 70 ? '' : undefined}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    {updated && /^\d{4}-\d{2}-\d{2}/.test(updated) && <p className="small muted">Updated <time dateTime={updated.slice(0, 10)}>{fmt(updated)}</time></p>}
  </>;
  return (
    <section className="section--tight answer" aria-labelledby="h-answer" data-testid="answer-block">
      <div className="wrap stack">
        <h2 className="d3" id="h-answer">{title}</h2>
        <p className="lead measure" data-testid="answer-lead">{lead}</p>
        {fold ? <div className="faq measure"><details><summary>{SEO_WORDS.answerMore}</summary><div className="faq__a">{body}</div></details></div> : body}
      </div>
    </section>
  );
}
