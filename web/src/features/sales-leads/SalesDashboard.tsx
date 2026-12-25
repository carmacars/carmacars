import Link from '@/components/Link';
import './sales-leads.css';
import { Filters, t, Table } from '@/features/admin/ui';
import { PhoneTop } from '@/features/phone/Work';
import { minutes, pct, type CallTeam, type Dashboard, type Figures, type FollowUp } from './model';

const PERIODS: Array<['today' | 'week' | 'month', string]> = [['today', 'Today'], ['week', 'This week'], ['month', 'This month']];

/** At most four numbers show at once (`all`: the folded week and month hold the other two). */
function SalesDashboardTiles({ f, testId, all = false }: { f: Figures; testId: string; all?: boolean }) {
  const items: Array<[string, string]> = [['Leads claimed', String(f.claimed)], ['Won', String(f.won)], ['Close rate', pct(f.close_rate, f.claimed)],
    ['Contacted', pct(f.contacted_pct, f.claimed)], ...(all ? [['First contact in', minutes(f.first_contact_minutes)], ['Claims that ran out', String(f.expired)]] as Array<[string, string]> : [])];
  return <div className="sl-dash" data-testid={testId}>{items.map(([k, v]) => <div key={k} className="sl-dash__tile"><span className="small muted">{k}</span><b>{v}</b></div>)}</div>;
}

/** A salesperson's own numbers (their home and the lead list): claimed, won, close rate = won / claimed, contacted %,
 *  average time from claim to first contact, claims that ran out; today, this week, this month. */
export function SalesDashboard({ d, base }: { d: Dashboard; /** the lead list, when this is not already on it */ base?: string }) {
  const of = (f: Figures, k: string) => [{ key: `${k}c`, icon: 'users', value: f.claimed, label: 'Leads claimed' }, { key: `${k}w`, icon: 'star', value: f.won, label: 'Won' }, { key: `${k}r`, icon: 'chart', value: pct(f.close_rate, f.claimed), label: 'Close rate' }, { key: `${k}t`, icon: 'phone', value: pct(f.contacted_pct, f.claimed), label: 'Contacted' },
    { key: `${k}f`, icon: 'clock', value: minutes(f.first_contact_minutes), label: 'First contact in' }, { key: `${k}x`, icon: 'alert', value: f.expired, label: 'Claims that ran out' }];
  return (
    <PhoneTop section testId="sales-dashboard" lead="My leads" day={`${d.active} claimed now of ${d.max_active} · ${d.open_pool} open in the pool`} figures={of(d.today, 'd')} periods={[['Today', of(d.today, 'd')], ['This week', of(d.week, 'w')], ['This month', of(d.month, 'm')]]} menu={base ? [{ label: 'Open the lead list', href: base, icon: 'list' }] : []}>
    <section className="va-section pu-panel" aria-labelledby="sl-dash-h" data-testid="sales-dashboard">
      <div className="va-section__head"><h2 className="va-section__title" id="sl-dash-h">My leads</h2>
        <p className="va-section__note">{d.active} claimed now of {d.max_active} · {d.open_pool} open in the pool{base && <> · <Link prefetch={false} className="link" href={base}>Open the lead list</Link></>}</p></div>
      <h3 className="small">Today</h3><SalesDashboardTiles f={d.today} testId="sales-dash-today" />
      <details><summary className="small link">This week and this month</summary>
        {PERIODS.slice(1).map(([k, l]) => <div key={k} className="stack" style={{ gap: 'var(--s-2)', marginTop: 'var(--s-3)' }}><h3 className="small">{l}</h3><SalesDashboardTiles f={d[k]} testId={`sales-dash-${k}`} all /></div>)}</details>
    </section></PhoneTop>
  );
}

/** REQ-1299: the leads this person said they call back, the due ones first, each opening the lead. */
export function LeadFollowUps({ rows, base }: { rows: FollowUp[] | undefined; base: string }) {
  if (!rows?.length) return null;
  const due = rows.filter((r) => r.due).length;
  return (
    <section className="va-section pu-panel" aria-labelledby="sl-fu-h" data-testid="lead-follow-ups">
      <div className="va-section__head"><h2 className="va-section__title" id="sl-fu-h">Leads to call back</h2><p className="va-section__note">{due ? `${due} due now` : 'None due yet'}</p></div>
      <ul className="sl-fu">{/* order: To do: the first to call back first */ rows.map((r) => (
        <li key={r.lead} data-testid={`follow-up-${r.lead}`}><span className="sl-fu__who small"><b>{r.name}</b> <span className={r.due ? 'adm-late' : 'muted'}>{t(r.due_at)}</span>{r.note && <><br />{r.note}</>}</span>
          <Link prefetch={false} className={`btn btn--sm ${r.due ? 'btn--primary' : 'btn--ghost'}`} href={`${base}/${r.lead}`}>Open</Link></li>))}</ul>
    </section>
  );
}

/** REQ-1299: no lead shows before onboarding and the academy are done: say so, with where to finish them. */
export function LeadsNotOpen() {
  return (
    <div className="alert alert--info" role="status" data-testid="leads-not-open"><span className="alert__title">Leads open to you after your training</span>
      <span>Finish your onboarding and pass the academy. Then leads show here and you get the alerts. <Link prefetch={false} className="link" href="/staff/academy">Open the academy</Link> or <Link prefetch={false} className="link" href="/staff/welcome">your onboarding</Link>.</span></div>
  );
}

/** The Admin's team view: each person's numbers for the period and the leaderboard (won, then close rate). */
export function SalesTeam({ d, base, sp, calls }: { d: Dashboard; base: string; sp: Record<string, string | undefined>; calls?: CallTeam }) {
  const team = d.team ?? [];
  // r35 (0970): the minutes of connected calls made with the site's Call button this month, from my_call_minutes (an Admin gets the team)
  const mins = new Map((calls ?? []).map((c) => [c.user_id, c.month]));
  return (
    <section className="stack" data-testid="sales-team">
      <Filters base={base} name="period" value={d.period} sp={sp} options={PERIODS} />
      {team.length ? <Table caption="Sales leaderboard" testId="sales-leaderboard" order="most won first, then the close rate" carOf={false} rowKey={(r) => r.id} rows={team.map((r) => ({ ...r }))} cols={[
        { key: 'name', label: 'Person', render: (r) => `${r.rank}. ${r.name}` },
        { key: 'claimed', label: 'Claimed', num: true }, { key: 'won', label: 'Won', num: true },
        { key: 'close_rate', label: 'Close rate', num: true, render: (r) => pct(r.close_rate, r.claimed) },
        { key: 'contacted_pct', label: 'Contacted', num: true, render: (r) => pct(r.contacted_pct, r.claimed) },
        { key: 'first_contact_minutes', label: 'First contact', num: true, render: (r) => minutes(r.first_contact_minutes) },
        { key: 'expired', label: 'Ran out', num: true },
        { key: 'active', label: 'Holding now (of their cap)', num: true, render: (r) => <span data-testid={`sales-holding-${r.id}`}>{r.active}{r.cap ? ` of ${r.cap.cap}` : ''}</span> },
        ...(calls ? [{ key: 'calls', label: 'Call minutes, this month', num: true, render: (r: { id: string }) => <span data-testid={`sales-call-minutes-${r.id}`}>{(mins.get(r.id) ?? 0).toFixed(1)}</span> }] : []),
      ]} /> : <p className="small muted">Nobody in Sales has claimed a lead yet.</p>}
    </section>
  );
}
