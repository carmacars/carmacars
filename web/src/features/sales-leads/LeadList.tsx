import Link from '@/components/Link';
import './sales-leads.css';
import { ListFilters } from '@/features/list-filters/ListFilters';
import { chipHref } from '@/features/list-filters/model';
import { $ } from '@/features/admin/ui';
import { LeadActions, NextLead } from './LeadActions';
import { PhoneValue } from './LeadPhone';
import { ClaimPace } from './ClaimPace';
import { LEAD_SORTS, age, BULK_FORM, bulkFilter, holdWords, leadHref, stateOf, TYPE_LABEL, STATUS_CHIPS, type LeadList as Data, type LeadRow, type LeadType } from './model';
import { BulkAssign } from './BulkAssign';
import { RenterToggle } from './RenterToggle';
import { SourceBadge } from './LeadSource';
import { PhoneFold } from '@/features/phone/Phone';
import { PhoneOnly } from '@/features/phone/Only';
import { PhoneOrder, PhoneSlot, PhoneTop, PhoneWork, type WorkRow } from '@/features/phone/Work';
import { heatWords, trafficBadge } from './model';
import { SORT_LABEL, type SortKey } from '@/lib/sort';
import { LeadHeat } from './LeadHeat';
import { CarFilterBar } from '@/features/car-picker/CarFilter';

/** The lead cards (phone-friendly: one column at 375, two or three on wider screens). */
export function LeadCards({ rows, base, admin, people, testId = 'lead-cards', pick = false, renterLink = true }: { renterLink?: boolean; rows: LeadRow[]; base: string; admin: boolean; people: Data['people']; testId?: string; /** 2411: a tick box for the bulk bar */ pick?: boolean }) {
  const portal = base.startsWith('/admin') ? '/admin' : '/staff';
  const now = new Date().getTime();
  if (!rows.length) return <p className="small muted" data-testid={`${testId}-empty`}>No leads here.</p>;
  // the app's rows: who, from where and how long ago, their words, one line of buttons, the rest behind "..."
  const phone = (r: LeadRow): WorkRow => ({ id: r.id, name: r.name ?? r.phone ?? r.email ?? '?', title: r.name ?? r.phone ?? r.email ?? 'No name', href: leadHref(base, r.id), testId: 'lead-card', right: r.value_cents ? $(r.value_cents) : null,
    sub: [r.source, age(r.created_at), r.vehicle && `${r.vehicle}${r.fits ? ` (fits: ${r.fits})` : ''}`].filter(Boolean).join(' · '), note: [[r.phone, r.email].filter(Boolean).join(' · ') || 'No phone or email', heatWords(r), holdWords(r.hold).text].filter(Boolean).join('\n'), quote: r.excerpt || null,
    pills: [{ label: stateOf(r), tone: r.new ? 'red' : 'grey' }, { label: TYPE_LABEL[r.type] }, ...(r.live ? [{ label: 'Live', tone: 'red' as const }] : r.hot ? [{ label: 'Hot', tone: 'warn' as const }] : []), ...(r.traffic ? [{ label: trafficBadge(r.traffic) }] : []),
      ...((r.dups ?? 0) > 0 ? [{ label: `${r.dups} possible duplicate${r.dups === 1 ? '' : 's'}: merge`, tone: 'warn' as const }] : []), ...(r.assigned_name ? [{ label: `Assigned to ${r.assigned_name}${r.admin_assigned ? ' by an Admin' : ''}` }] : [])],
    act: <LeadActions lead={r} admin={admin} people={people} compact base={base} now={now} />, more: <RenterToggle lead={r.id} portal={portal} renterLink={renterLink} />,
    pick: pick ? <label className="sl-pick"><input type="checkbox" form={BULK_FORM} name="ids" value={r.id} data-testid="lead-pick" /><span className="vh">Choose {r.name ?? 'this lead'}</span></label> : null });
  return (
    <PhoneWork testId={testId} rows={rows.map(phone)}>
    <ul className="sl-cards" data-testid={testId}>
      {/* order: sorted in SQL by the chosen sort (leads) */ /* cars: the server read only the leads the car filter keeps (server/lead-cars.ts) */ rows.map((r) => (
        <li key={r.id} className={`sl-card pu-panel${r.hot ? ' sl-card--hot' : ''}`} data-testid="lead-card" data-lead={r.id}>
          <div className="sl-card__head">
            <span className="row" style={{ gap: 'var(--s-1)', minWidth: 0 }}>
              {pick && <label className="sl-pick"><input type="checkbox" form={BULK_FORM} name="ids" value={r.id} data-testid="lead-pick" /><span className="vh">Choose {r.name ?? 'this lead'}</span></label>}
              <Link prefetch={false} className="link sl-card__name" href={leadHref(base, r.id)}>{r.name ?? r.phone ?? r.email ?? 'No name'}</Link>
            </span>
            <span className="row" style={{ gap: 'var(--s-1)', flexWrap: 'wrap' }}>
              <span className="badge badge--outline">{TYPE_LABEL[r.type]}</span>
              <span className={`badge ${r.new ? 'badge--red' : 'badge--outline'}`}>{stateOf(r)}</span>
            </span>
          </div>
          <LeadHeat hot={r.hot} live={r.live ?? false} reasons={r.reasons ?? []} />
          <p className="small sl-card__src"><b data-testid="lead-source">{r.source}</b> · {age(r.created_at)}{r.vehicle ? ` · ${r.vehicle}` : ''}{r.fits && <span data-testid="lead-fits"> (fits: {r.fits})</span>}{r.value_cents ? ` · ${$(r.value_cents)}` : ''}</p>
          {/* 3230: where they came from (ChatGPT, Google search and its terms ...) and a duplicate to merge */}
          {(r.traffic || (r.dups ?? 0) > 0) && <p className="small sl-card__src row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}><SourceBadge t={r.traffic} />{r.traffic?.landing && <span className="muted sl-card__landing" data-testid="lead-landing">First page {r.traffic.landing}</span>}
            {(r.dups ?? 0) > 0 && <Link prefetch={false} className="sl-src sl-src--dup" href={`${base}/${r.id}`} data-testid="lead-dups">{r.dups} possible duplicate{r.dups === 1 ? '' : 's'}: merge</Link>}</p>}
          <p className="small sl-card__contact">{r.phone || r.email ? <>{r.phone && <PhoneValue phone={r.phone} />}{r.phone && r.email ? ' ' : ''}<span>{r.email}</span></> : <span className="muted">No phone or email</span>}</p>
          {r.excerpt && <p className="small muted sl-card__text">{r.excerpt}</p>}
          {holdWords(r.hold).text && <p className="small" data-testid="lead-hold">{holdWords(r.hold).text}</p>}
          {r.assigned_name && <p className="small" data-testid="lead-assigned">Assigned to {r.assigned_name}{r.admin_assigned ? ' by an Admin' : ''}</p>}
          <LeadActions lead={r} admin={admin} people={people} compact base={base} now={now} />
          <RenterToggle lead={r.id} portal={portal} renterLink={renterLink} />
        </li>))}
    </ul></PhoneWork>
  );
}

/** The car filter over every lead of the list (REQ-1356): the cars they ask about, and the ones whose car is not recognized. */
const LeadCarBar = ({ d }: { d: Data }) => (d.car_refs ? <div className="adm-sortbar"><CarFilterBar refs={d.car_refs} /></div> : null);

/** The one Sales lead list (Admin, Sales and customer service; the same on the staff portal): filters, search, priority sort,
 *  Next lead, and the lead cards. `type` fixes the lead type (Owners > Leads). */
export function LeadList({ d, base, listBase, sp, type, renterLink = true, sort = 'newest' }: { /** the order the page read the list in */ sort?: SortKey; d: Data; base: string; listBase: string; sp: Record<string, string | undefined>; type?: LeadType; renterLink?: boolean }) {
  const page = Math.max(1, Number(sp.page ?? '1') || 1);
  const pages = Math.max(1, Math.ceil(d.count / 50));
  const pageHref = (n: number) => { const q = new URLSearchParams(Object.entries({ ...sp, page: String(n) }).filter(([, v]) => v) as Array<[string, string]>); const [p, own = ''] = listBase.split('?'); for (const [k, v] of new URLSearchParams(own)) q.set(k, v); return `${p}?${q.toString()}`; };
  const pace = <ClaimPace held={d.mine_active} max={d.max_active} nextAt={d.next_claim_at ?? null} cooldown={d.claim_cooldown_minutes ?? 0} paced={d.paced ?? !d.admin} winsToNext={d.cap?.wins_to_next ?? null} />;
  const types = !type && <nav className="adm-filters" aria-label="Lead type" data-testid="lead-type-chips">{([['', 'All'], ['renter', 'Renters'], ['owner', 'Owners'], ['partner', 'Partners']] as const).map(([v, l]) =>
        <Link prefetch={false} scroll={false} key={v || 'all'} href={chipHref(listBase, sp, 'type', v)} aria-current={(sp.type ?? '') === v ? 'page' : undefined}>{l}</Link>)}</nav>;
  const bulk = d.admin && <BulkAssign people={d.assignees ?? []} filter={{ ...bulkFilter(sp, type), ...(d.car_ids ? { ids: d.car_ids } : {}) }} count={d.count} />;
  return (
    <div className="stack" data-testid="sales-leads"><PhoneOrder>
      <PhoneSlot at={1}><PhoneOnly><PhoneTop testId="leads-top" lead={`${d.count} lead${d.count === 1 ? '' : 's'}`} day={d.mine_active ? `You hold ${d.mine_active}` : SORT_LABEL[sort]} act={<NextLead base={base} type={type} />} />{!d.admin && pace}</PhoneOnly></PhoneSlot>
      <PhoneSlot at={2}><PhoneOnly><ListFilters id="sales-leads-phone" base={listBase} sp={sp} search={{ placeholder: 'Name, phone, email or words' }} chips={{ name: 'status', label: 'Status', options: STATUS_CHIPS }} kept={['sort', 'type', 'source', 'age', 'assigned', 'mine']} testId="leads-find" />
        <PhoneFold title={d.admin ? 'Order, type and bulk assign' : 'Order and type'} hint={[SORT_LABEL[sort], sp.type && !type ? TYPE_LABEL[sp.type as LeadType] : null].filter(Boolean).join(', ')} icon="list">{types}<LeadCarBar d={d} />
          <ListFilters id="sales-leads-order" base={listBase} sp={sp} sort={{ list: 'leads', options: LEAD_SORTS }} testId="leads-order" />{bulk}</PhoneFold></PhoneOnly></PhoneSlot>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        <p className="small" data-testid="lead-count">{d.count} lead{d.count === 1 ? '' : 's'} · {pace}</p>
        <NextLead base={base} type={type} />
      </div>
      {/* REQ-152 (Nov 28): the owner-only and renter-only lists are these chips (Owners > Leads was a second page of this list) */}
      {types}
      <ListFilters id={`sales-leads${type ? `-${type}` : ''}`} base={listBase} sp={sp} search={{ placeholder: 'Name, phone, email or words' }}
        chips={{ name: 'status', label: 'Status', options: STATUS_CHIPS }}
        sort={{ list: 'leads', options: LEAD_SORTS }} kept={['type', 'source', 'age', 'assigned', 'mine']} />
      <LeadCarBar d={d} />
      {bulk}
      <PhoneSlot at={3}><LeadCards rows={d.rows} base={base} admin={d.admin} people={d.people} pick={d.admin} renterLink={renterLink} />
      {pages > 1 && <nav className="row small" style={{ gap: 'var(--s-2)' }} aria-label="Pages">
        {page > 1 && <Link prefetch={false} className="link" href={pageHref(page - 1)}>Newer page</Link>}<span>Page {page} of {pages}</span>
        {page < pages && <Link prefetch={false} className="link" href={pageHref(page + 1)}>Next page</Link>}</nav>}</PhoneSlot>
    </PhoneOrder></div>
  );
}

/** The sources the Renter leads page shows in their own lists. */
export const SHOWN_BELOW = ['Expired offer', 'Discount game claim'];
/** Renter leads, new first (r35): the open renter leads from every source except the expired offers and the game leads,
 *  which the page shows below, folded. */
export function NewRenterLeads({ d, base, listHref }: { d: Data; base: string; listHref: string }) {
  const rows = d.rows.filter((r) => !SHOWN_BELOW.includes(r.source));
  return (
    <section className="stack" aria-labelledby="nrl-h" data-testid="new-renter-leads">
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        <h2 className="d4" id="nrl-h">New leads ({rows.length})</h2>
        <span className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}><NextLead base={base} type="renter" /><Link prefetch={false} className="btn btn--ghost btn--sm" href={listHref}>Every lead</Link></span>
      </div>
      <LeadCarBar d={d} />
      <LeadCards rows={rows} base={base} admin={d.admin} people={d.people} testId="new-renter-lead-cards" />
    </section>
  );
}
