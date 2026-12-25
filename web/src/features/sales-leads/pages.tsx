import { newestFirst } from '@/lib/sort';
import { IntentCard } from '@/features/intent/IntentCard';
import type { Intent } from '@/features/intent/model';
import { notFound, redirect } from 'next/navigation';
import type { PageCtx } from '@/features/shared-pages/context';
import { PageHead, Table } from '@/features/admin/ui';
import { rpc } from '@/lib/db/repo';
import { clock, longDate, torontoParts } from '@/lib/dates';
import { isBusy, keptReader } from './busy';
import { RefreshIn } from '@/features/live/realtime/LiveRefresh';
import { LeadList } from './LeadList';
import { PhoneOrder, PhoneSlot, PhoneWork } from '@/features/phone/Work';
import { LeadPage } from './LeadPage';
import { LeadFollowUps, LeadsNotOpen, SalesDashboard, SalesTeam } from './SalesDashboard';
import { listSort } from '@/server/list-sorts';
import { LEAD_SORTS, listQuery, type CallTeam, type Dashboard, type LeadContext, type LeadDetail, type LeadList as Data, type LeadType } from './model';
import { leadsWithCars } from '@/server/lead-cars';
import { readCarChoice } from '@/features/car-picker/model';
import { wordsRef } from '@/features/car-picker/typed';

// REQ-993: the renter profile is open to an Admin and to every staff role that sells or serves (app/staff/renters), inside the same window rule
const canOpenRenter = (ctx: PageCtx) => ctx.viewer.role === 'admin' || (ctx.viewer.role === 'staff' && ['cs', 'finance', 'fleet', 'sales'].includes(ctx.viewer.fn));

/** Requests that did not go through (2670): refused or failed requests to book of the last 14 days that no later request
 *  closed, with the reason each person saw. Each one also has a Sales To-do. */
export interface RequestFailures { count: number; reasons: Array<{ code: string; reason: string; n: number }>;
  rows: Array<{ id: string; name: string | null; email: string | null; phone: string | null; car: string | null; pickup_at: string | null; return_at: string | null; code: string; reason: string; raw: string | null; unexpected: boolean; tries: number; last_at: string }> }
const when = (iso: string | null) => { if (!iso) return 'not set'; const t = torontoParts(iso); return `${longDate(t.date)}, ${clock(`${String(Math.floor(t.minutes / 60)).padStart(2, '0')}:${String(t.minutes % 60).padStart(2, '0')}`)}`; };
export function RequestFailuresCard({ d }: { d: RequestFailures | null }) {
  if (!d || !d.count) return null;
  const rows = d.rows.map((r) => ({ ...r, car_ref: wordsRef(r.car) }));
  return (
    <PhoneWork fold title="Requests that did not go through" icon="alert" count={d.count} hint="Last 14 days" testId="request-failures" rows={d.rows.map((r) => ({ id: r.id, name: r.name ?? '?', title: r.name ?? 'No name', sub: `${r.car || 'No car chosen'} · ${when(r.pickup_at)} to ${when(r.return_at)}`,
      note: [r.phone, r.email].filter(Boolean).join(' · ') || null, quote: r.reason, pills: [{ label: `${r.tries} ${r.tries === 1 ? 'try' : 'tries'}` }, { label: `Last ${when(r.last_at)}` }],
      act: <>{r.phone && <a className="btn btn--sm btn--ghost" href={`tel:${r.phone.replace(/[^\d+]/g, '')}`}>Call</a>}</> }))}>
    <details className="panel" data-testid="request-failures">
      <summary><b>Requests that did not go through: <span className="num" data-testid="request-failures-count">{d.count}</span></b> <span className="small muted">last 14 days, not sent since. Each one is a Sales To-do.</span></summary>
      <ul className="small" style={{ margin: 'var(--s-2) 0' }}>{d.reasons.map((r) => <li key={r.code}><b className="num">{r.n}</b> {r.reason}</li>)}</ul>
      <Table caption="Requests that did not go through" order="the newest try first" rowKey={(r) => r.id} rows={newestFirst(rows, 'last_at')} cols={[
        { key: 'name', label: 'Who', render: (r) => <span><b>{r.name ?? 'No name'}</b><br />{r.email}{r.email && r.phone ? ' ' : ''}{r.phone && <a className="link num" href={`tel:${r.phone.replace(/[^\d+]/g, '')}`}>{r.phone}</a>}</span> },
        { key: 'car', label: 'Car and dates', className: 'wrap', render: (r) => <span>{r.car || 'No car chosen'}<br /><span className="muted">{when(r.pickup_at)} to {when(r.return_at)}</span></span> },
        { key: 'reason', label: 'Reason shown to them', className: 'wrap', render: (r) => <span>{r.reason}{r.unexpected && r.raw ? <><br /><span className="muted">The system said: {r.raw}</span></> : null}</span> },
        { key: 'tries', label: 'Tries', num: true }, { key: 'last_at', label: 'Last try', render: (r) => when(r.last_at) },
      ]} />
    </details></PhoneWork>
  );
}

// REQ-716: the person's last good list while the database is busy (busy.ts)
const leadsRead = keptReader<Data>();
const KEPT_RETRY_MS = 20_000;
const timeOf = (ms: number) => { const m = torontoParts(new Date(ms).toISOString()).minutes; return clock(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); };

/** The one Sales lead list, the same for an Admin and staff (r35): the page's base decides the portal. The Admin's copy has
 *  the team tab (the leaderboard); staff see their own numbers on top. `type` fixes the lead type (Owners > Leads). */
export async function SalesLeadsPage({ ctx, sp, base, listBase, type, title, purpose }: { ctx: PageCtx; sp: Record<string, string | undefined>; base: string; listBase?: string; type?: LeadType; title: string; purpose: string }) {
  const admin = ctx.viewer.role === 'admin';
  if (admin && sp.tab === 'team') {
    const [d, calls] = await Promise.all([ctx.read<Dashboard>('sales_dashboard', { period: sp.period }),
      ctx.read<{ team: CallTeam | null }>('my_call_minutes').then((c) => c.team ?? []).catch(() => undefined)]);
    return <><PageHead title="Sales team" purpose="Each person's leads claimed and won, best first." /><SalesTeam d={d} base={`${base}?tab=team`} sp={sp} calls={calls} /></>;
  }
  const q = { ...listQuery(sp, type), sort: await listSort(sp.sort, 'leads', LEAD_SORTS) };
  const [list, dash, failures] = await Promise.all([leadsRead(`${ctx.user?.id ?? ''}:${JSON.stringify([q, readCarChoice((n) => sp[n])])}`, () => leadsWithCars((p) => ctx.read<Data>('sales_leads', p), ctx.user?.id ?? '', q, sp)).catch((e: unknown) => ({ e })), admin || type ? Promise.resolve(null) : ctx.read<Dashboard>('sales_dashboard').catch(() => null),
    // 2670: the Admin's count of requests to book that did not go through, with the reasons
    admin && !type && ctx.user ? (rpc('server_request_failures', { p_by: ctx.user.id }, { role: 'service_role' }) as unknown as Promise<RequestFailures>).catch(() => null) : Promise.resolve(null)]);
  // REQ-1299: a person still in training is refused the list: the page says why instead of failing
  if ('e' in list) {
    const own = dash ?? (admin ? null : await ctx.read<Dashboard>('sales_dashboard').catch(() => null));
    if (own?.leads_open !== false) throw list.e;
    return <><PageHead title={title} purpose={purpose} /><LeadsNotOpen /></>;
  }
  const { data: d, keptAt } = list;
  return (
    <>
      <PageHead title={title} purpose={purpose} />
      <div className="stack">
        <PhoneOrder><PhoneSlot at={1.5}><LeadFollowUps rows={dash?.follow_ups} base={base} /></PhoneSlot>
        <PhoneSlot at={0}>{keptAt !== null && <p className="panel small" role="status" data-testid="leads-kept">The list is from {timeOf(keptAt)}. The system was busy, so this page tries again in {KEPT_RETRY_MS / 1000} seconds.<RefreshIn ms={KEPT_RETRY_MS} /></p>}</PhoneSlot>
        <PhoneSlot at={4}><RequestFailuresCard d={failures} /></PhoneSlot>
        <LeadList d={d} base={base} listBase={listBase ?? base} sp={sp} type={type} sort={q.sort} renterLink={canOpenRenter(ctx)} />
        <PhoneSlot at={5}>{dash && <SalesDashboard d={dash} />}</PhoneSlot></PhoneOrder>
      </div>
    </>
  );
}

/** One lead's page (where every new-lead alert goes). */
export async function SalesLeadPage({ ctx, id, base, chatBase }: { ctx: PageCtx; id: string; base: string; chatBase: string }) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  // BR-460: the three reads start together (they were one after the other: about 5 s of a starved pool's time). Only a lead
  // that is not there (or not theirs) is a 404; a busy database is an error the portal shows with Try again.
  // r35 part C (1506): the lead's intent signals; r40 (2411): the whole person behind the lead (the database decides how much)
  const [d, intent, context] = await Promise.all([
    ctx.read<LeadDetail & { moved?: boolean }>('sales_lead', { id }).catch((e: unknown) => { if (isBusy(e)) throw e; return null; }),
    ctx.ops<Intent | null>('intent', { lead: id }).catch(() => null),
    ctx.read<LeadContext>('lead_context', { lead: id }).catch(() => null)]);
  if (!d) notFound();
  // 3230: a lead that was merged opens the lead it was merged into (an alert's link, a bookmark)
  if (d.moved && d.merged_into) redirect(`${base}/${d.merged_into}`);
  return <LeadPage d={d} intent={<IntentCard intent={intent} />} base={base} chatHref={d.chat_id ? `${chatBase}?view=chat&id=${d.chat_id}` : null} context={context} renterLink={canOpenRenter(ctx)} />;
}
