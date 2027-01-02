import './agents.css';
import { Badge, Card, Tiles } from '@/features/admin/ui';
import { Disclosure } from '@/components/portal-ui';
import { KnowledgeAdd, KnowledgeChange } from './KnowledgeChange';
import type { Knowledge, KnowledgeRow } from './model';

const FROM = { owner: 'From an owner', staff: 'From what our team said', admin: 'Added here' } as const;
const KnownRow = ({ r }: { r: KnowledgeRow }) => (
  <li className="ag-item" data-testid="ag-known" data-status={r.status}>
    <div className="ag-item__head"><strong>{r.ask}</strong>{r.taught_again ? <Badge s="needs_review">{`Said again ${r.taught_again} times`}</Badge> : null}{r.checked_ok === false ? <Badge s="failed">Last test wrong</Badge> : null}</div>
    {r.status === 'waits' ? <p className="ag-text">Now: {r.instead_of}</p> : null}
    <p className="ag-text">{r.status === 'waits' ? 'Our team said: ' : ''}{r.answer}</p>
    {r.status === 'waits' ? <KnowledgeChange row={r} /> : <Disclosure summary="Details">{r.checked_ok === false && r.checked_note ? <p className="ag-text">The agent answered: {r.checked_note}</p> : null}<p className="ag-note">{FROM[r.origin]}. {r.website ? 'Agents and the website say it.' : 'Only the agents say it.'}</p><KnowledgeChange row={r} /></Disclosure>}
  </li>);

// REQ-1561 (8013): what our team tells customers: every agent and the website's AI answer from it, and each step-in adds to it by itself.
export function AgentKnowledge({ data }: { data: Knowledge }) {
  const waits = data.rows.filter((r) => r.status === 'waits'), on = data.rows.filter((r) => r.status === 'active'), off = data.rows.filter((r) => r.status === 'off');
  const topics = [...new Set(on.map((r) => r.topic))];
  return (<>
    <Tiles items={[{ k: 'Answers known', v: on.length }, { k: 'Said again by a person', v: data.again, sub: '30 days', warn: data.again > 0 }, { k: 'Right in the last test', v: data.checked ? `${data.right} of ${data.checked}` : '–' }]} />
    {waits.length ? <Card title="Which answer is right?" testId="ag-known-waits"><ul className="ag-items">{/* order: the database's */ waits.map((r) => <KnownRow key={r.id} r={r} />)}</ul></Card> : null}
    <Card title="What the agents know" testId="ag-knowledge">
      {topics.map((t) => <Disclosure key={t} summary={`${t} (${on.filter((r) => r.topic === t).length})`}><ul className="ag-items">{/* order: oldest first, the database's */ on.filter((r) => r.topic === t).map((r) => <KnownRow key={r.id} r={r} />)}</ul></Disclosure>)}
      <Disclosure summary="Add an answer"><KnowledgeAdd /></Disclosure>
      {off.length ? <Disclosure summary={`Taken away (${off.length})`}><ul className="ag-items">{/* order: the database's */ off.map((r) => <KnownRow key={r.id} r={r} />)}</ul></Disclosure> : null}
    </Card>
  </>);
}
