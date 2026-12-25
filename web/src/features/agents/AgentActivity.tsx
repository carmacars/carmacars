import './agents.css';
import Link from '@/components/Link';
import { Badge, Card, Filters, t } from '@/features/admin/ui';
import { Disclosure } from '@/components/portal-ui';
import { KINDS, activityBadge, changeLines, type Activity } from './activity';
import { UndoAction } from './UndoAction';

// REQ-1341 (7560): what every agent did, handed to a person or failed at, newest first, with a direct undo where one exists.
export function AgentActivity({ data, base, sp }: { data: Activity; base: string; sp: Record<string, string | undefined> }) {
  const keep = { agent: sp.agent, kind: sp.kind };
  const older = data.next ? `${base}&${new URLSearchParams(Object.entries({ ...keep, before: data.next }).filter((x): x is [string, string] => !!x[1]))}` : null;
  return (
    <Card title="Activity" testId="ag-activity">
      <Filters base={base} name="kind" value={sp.kind ?? ''} options={KINDS} sp={keep} />
      <Filters base={base} name="agent" value={sp.agent ?? ''} options={[['', 'Every agent'], ...data.roles]} sp={keep} />
      {data.rows.length ? (
        <ul className="ag-items">{/* order: newest first, the database's */ data.rows.map((r) => {
          const lines = changeLines(r.changes, t);
          const [tone, badge] = activityBadge(r);
          return (
            <li key={r.key} className="ag-item" data-testid="ag-act" data-kind={r.kind}>
              <div className="ag-item__head"><strong>{r.what}</strong><Badge s={tone}>{badge}</Badge></div>
              {r.record ? <Link prefetch={false} className="link ag-act__rec" href={r.record.path}>{r.record.label}</Link> : r.title ? <span className="ag-act__rec">{r.title}</span> : null}
              <div className="ag-note">{r.agent} · {t(r.at)}{r.undone ? ` · Undone by ${r.undone.by}, ${t(r.undone.at)}` : ''}</div>
              {r.error ? <p className="ag-warn ag-act__rec">{r.error}</p> : null}
              {lines.length || r.text ? <Disclosure summary="Details" testId="ag-act-details">{r.text ? <p className="ag-text">{r.text}</p> : null}{lines.map((x) => <p key={x} className="ag-text">{x}</p>)}</Disclosure> : null}
              {r.kind === 'person' && badge !== 'Handled' ? <Link prefetch={false} className="link" href="/admin">Open the To do list</Link> : null}
              {r.call && r.undo && !r.undone ? (r.undo.why ? <span className="ag-note" data-testid="ag-act-why">No undo: {r.undo.why.charAt(0).toLowerCase() + r.undo.why.slice(1)}</span> : <UndoAction call={r.call} what={r.what} />) : null}
              {r.to && r.kind === 'did' ? <span className="ag-note">No undo: already sent</span> : null}
            </li>);
        })}</ul>
      ) : <p className="adm-empty">Nothing here.</p>}
      {older || sp.before ? <div className="ag-actions">
        {sp.before ? <Link prefetch={false} className="btn btn--ghost btn--sm" href={`${base}&${new URLSearchParams(Object.entries(keep).filter((x): x is [string, string] => !!x[1]))}`}>Newest</Link> : null}
        {older ? <Link prefetch={false} className="btn btn--ghost btn--sm" href={older} data-testid="ag-act-older">Older</Link> : null}
      </div> : null}
    </Card>
  );
}
