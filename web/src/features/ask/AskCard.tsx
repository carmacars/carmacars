import './ask.css';
import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { whenTo } from '@/lib/clock';
import { LATER, openWords, type Ask } from './model';

// One question of an agent (8011, REQ-1559), as a person answers it: who it is about, what happened, what the agent would do,
// the answers to tap, room to type another, and the exact record (REQ-1560). The full-screen page on the website, the page an
// alert opens and the phone app all draw this one part, with the portals' own Act buttons, so a tap works the same everywhere.
export function AskCard({ q, base, refresh, onRecord, titleId }: { q: Ask; base: '/admin' | '/staff'; refresh: string[]; /** the full-screen page steps aside while the record is open */ onRecord?: () => void; titleId?: string }) {
  return (
    <div className="ask" data-testid="ask-card">
      <p className="ask__who"><b>{q.agent ?? 'An agent'} needs your answer</b>{q.who ? <> about <b>{q.who}</b></> : null}</p>
      <h1 className="ask__title" id={titleId} tabIndex={titleId ? -1 : undefined}>{q.title}</h1>
      {q.body && <p className="ask__body">{q.body}</p>}
      {q.advice && <p className="ask__advice"><b>Recommended:</b> {q.advice}</p>}
      {q.needed_by && <p className="small muted">Needed by {whenTo(q.needed_by)}</p>}
      <div className="ask__answers">
        {q.options.map((o) => (
          <div key={o.key}>
            <Act ops action="ask_answer" payload={{ id: q.id, key: o.key }} label={o.label} variant={o.recommended ? 'primary' : 'ghost'} refresh={refresh} testId={`ask-${o.key}`} done="Sent. The agent gets on with it now." />
            {o.note && <p className="small muted">{o.note}</p>}
          </div>))}
        {q.allow_text && <Act ops action="ask_answer" payload={{ id: q.id }} label="Type an answer" title="Your answer" submitLabel="Send" fields={[{ name: 'text', label: 'What should the agent do?', type: 'textarea', required: true }]} refresh={refresh} testId="ask-text" done="Sent. The agent gets on with it now." />}
      </div>
      <p className="ask__links">
        {q.url && <Link prefetch={false} className="btn btn--ghost btn--sm" href={q.url} onClick={onRecord} data-testid="ask-open">{openWords(q.entity)}</Link>}
        {q.money_task_id && base === '/admin' && <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin?todo=${q.money_task_id}`} onClick={onRecord} data-testid="ask-money">Open the payment To do</Link>}
      </p>
      <div className="ask__later"><span className="small muted">Ask me again</span>
        {LATER.map(([k, label]) => <Act key={k} ops action="ask_later" payload={{ id: q.id, for: k }} label={label} variant="quiet" refresh={refresh} testId={`ask-later-${k}`} done="Put off for you. The others can still answer." />)}
      </div>
    </div>
  );
}
