import './agents.css';
import Link from '@/components/Link';
import { Badge, Card, Table, Tiles, t } from '@/features/admin/ui';
import { Disclosure } from '@/components/portal-ui';
import { REVIEW_KIND, REVIEW_ROLE, STEP_IN, WROTE_CHANNEL, type Review, type Wrote } from './model';
import { NotWrong } from './NotWrong';

const WHO = [['code', 'Code'], ['site_ai', "Website's AI"], ['agents', 'Agents'], ['staff', 'Our staff'], ['keys', 'Admin key']] as const;
const cells = (w: Wrote) => Object.fromEntries(WHO.map(([k]) => [k, w[k]]));
const COLS = WHO.map(([key, label]) => ({ key, label, num: true }));
const day = (d: string) => new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const score = (n: number | null) => (n == null ? '–' : `${n} of 5`);

// REQ-1530 (7953), REQ-1556 (8007): who wrote to customers, why a person had to, and what the daily check found.
export function AgentReview({ data }: { data: Review }) {
  const steps = data.step_ins.reduce((n, s) => n + s.n, 0);
  return (<>
    <Tiles items={[{ k: 'A person stepped in, 7 days', v: steps, warn: steps > 0 }, { k: 'Useful', v: score(data.scores.useful), sub: `Tone ${score(data.scores.tone)}` }, { k: 'Leads to a booking', v: score(data.scores.closing) }, { k: 'Promises still open', v: data.open, warn: data.open > 0 }]} />
    <Card title="Who wrote to customers" testId="ag-wrote">
      <Table cols={[{ key: 'day', label: 'Day' }, ...COLS]} rowKey={(r) => String(r.day)} order="newest day first" limit={3} rows={data.wrote.days.map((d) => ({ day: day(d.day), ...cells(d) }))} />
      {steps ? <Disclosure summary={`Why a person stepped in (${steps})`} testId="ag-step-ins"><ul className="ag-items">{/* order: most first, the database's */ data.step_ins.map((s) => <li key={s.why} className="ag-item"><div className="ag-item__head"><strong>{STEP_IN[s.why] ?? s.why}</strong><Badge s="sent">{String(s.n)}</Badge></div>{s.fix ? <p className="ag-text">{s.fix}</p> : null}</li>)}</ul></Disclosure> : null}
      <Disclosure summary="By channel, 7 days"><Table cols={[{ key: 'channel', label: 'Channel' }, ...COLS]} rowKey={(r) => String(r.channel)} order="most first" rows={data.wrote.channels.map((c) => ({ channel: WROTE_CHANNEL[c.channel] ?? c.channel, ...cells(c) }))} /></Disclosure>
    </Card>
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
