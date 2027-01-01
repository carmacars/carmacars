import './agents.css';
import Link from '@/components/Link';
import { Badge, Card, Tiles, t } from '@/features/admin/ui';
import { Disclosure } from '@/components/portal-ui';
import { REVIEW_KIND, REVIEW_ROLE, type Review } from './model';
import { NotWrong } from './NotWrong';

// REQ-1530 (7953): what the daily check found in the agents' messages and work: what is still open first, then the newest.
export function AgentReview({ data }: { data: Review }) {
  return (<>
    <Tiles items={[{ k: 'Messages in 7 days', v: data.messages }, { k: 'Conversations read', v: data.read }, { k: 'Problems found', v: data.problems }, { k: 'Promises still open', v: data.open, warn: data.open > 0 }]} />
    <Card title="Problems, newest 30 days" testId="ag-review">
      {data.rows.length ? (
        <ul className="ag-items">{/* order: open first, then newest, the database's */ data.rows.map((r) => (
          <li key={r.id} className="ag-item" data-testid="ag-finding" data-kind={r.kind}>
            <div className="ag-item__head"><strong>{REVIEW_KIND[r.kind]}</strong><Badge s={r.state === 'open' ? 'needs_review' : r.state === 'fixed' ? 'approved' : 'sent'}>{r.state === 'open' ? 'Open' : r.state === 'fixed' ? 'Kept late' : 'Found'}</Badge></div>
            {r.convo ? <Link prefetch={false} className="link ag-act__rec" href={`/admin/messages?c=${encodeURIComponent(r.convo)}`}>{r.who ?? 'Open the conversation'}</Link> : null}
            <p className="ag-text">{r.detail.replace(/^(offer|call|answer|news): (.)/, (_, _k, c: string) => c.toUpperCase())}</p>
            <div className="ag-note">{REVIEW_ROLE[r.role] ?? r.role} · {t(r.at)}</div>
            {r.said || r.lesson ? <Disclosure summary="Details" testId="ag-finding-details">{r.said ? <p className="ag-text">The agent wrote: {r.said}</p> : null}{r.lesson ? <p className="ag-text">New rule for the agent: {r.lesson}</p> : null}</Disclosure> : null}
            <NotWrong id={r.id} />
          </li>))}</ul>
      ) : <p className="adm-empty">No problem found.</p>}
    </Card>
  </>);
}
