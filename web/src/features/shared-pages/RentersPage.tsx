import { sqlOrder } from '@/lib/sort';
import { listSort } from '@/server/list-sorts';
import { IntentCard } from '@/features/intent/IntentCard';
import type { Intent } from '@/features/intent/model';
import Link from '@/components/Link';
import { DataIssuesCard } from '@/features/data-checks/DataIssuesCard';
import { Act } from '@/features/admin/Act';
import { Badge, Card, Kv, PageHead, Search, Table, d, t } from '@/features/admin/ui';
import { tabOf } from '@/features/admin/hubs';
import { Leads } from '@/app/admin/renters/Leads';
import type { PageCtx } from '@/features/shared-pages/context';
import { RenterNotes } from '@/features/caller/RenterNotes';
import type { NotesRead } from '@/features/caller/model';
import { ActivityLog } from '@/features/activity/ActivityLog';
import { activityQuery, readParams, type ActivityPage } from '@/features/activity/model';
import { bookingCan, portalBase } from '@/features/shared-pages/viewer';

// r31 "Simple": one Renters page for Admin and staff. An Admin sees every renter (and the Leads tab); staff find a renter
// (05-va.md section 4.4): there is no customer list for them, at least 3 characters, at most 10 names, every search
// logged, and a record outside its window (no live booking, 90 days after, no open task) opens for 24 hours with a
// reason, also logged. The database decides both (admin_list renters, va_read find_renter and renter).
type Row = { id: string; legal_name: string; email: string | null; mobile: string | null; identity_status: string; is_blocked: boolean; created_at: string };
type Found = { renter_id: string; legal_name: string; last_booking_number: string | null; in_window: boolean };
type View = { id: string; legal_name: string; email: string | null; mobile: string | null; identity_status: string; is_blocked: boolean; access_until: string | null;
  bookings: Array<{ booking_number: string; status: string; pickup_at: string; return_at: string; vehicle: string }> };

export async function RentersPage({ ctx, sp }: { ctx: PageCtx; sp: Record<string, string | undefined> }) {
  return ctx.viewer.role === 'admin' ? AdminRenters({ ctx, sp }) : FindRenter({ ctx, sp });
}

async function AdminRenters({ ctx, sp }: { ctx: PageCtx; sp: Record<string, string | undefined> }) {
  // r27: Renter leads is the Leads tab here (/admin/leads redirects)
  if (tabOf(['renters', 'leads'] as const, sp.tab) === 'leads') return <Leads ctx={ctx} sp={sp} />;
  const { list } = ctx;
  // r43: Newest first by default; the choice (address, or remembered) orders in SQL too (the list is capped at 200)
  const by = sqlOrder(await listSort(sp.sort, 'renters', ['newest', 'oldest', 'active', 'az']), { created: 'created_at', active: 'updated_at', name: 'legal_name' });
  const res = await list<Row>('renters', { q: sp.q, order: by.order, asc: by.asc, limit: 200 });
  return (
    <>
      <PageHead title="Renters" kicker={`${res.count} found`}>
        <Search action="/admin/renters" value={sp.q} placeholder="Name, email or phone" />
        <Link prefetch={false} className="btn btn--primary btn--sm" href="/admin/bookings/new">Add a rental</Link>
      </PageHead>
      {/* r48 FE (3197): what looks wrong on the records of renters with a booking in the last 90 days */}
      <DataIssuesCard userId={ctx.user.id} audience="renter" refresh="/admin/renters" />
      <Table<Row> list="renters" testId="renters" caption="Renters" rows={res.rows} empty={sp.q ? `No renter matches "${sp.q}". Search by part of the name, the email or the phone number.` : 'No renters yet. They appear here after their first booking request, or when you add a rental.'} cols={[
        { key: 'legal_name', label: 'Renter', render: (r) => <><Link prefetch={false} className="link" href={`/admin/renters/${r.id}`}>{r.legal_name}</Link> <Link prefetch={false} className="small link" href={`/admin/bookings?q=${encodeURIComponent(r.email ?? r.legal_name)}`}>bookings</Link></> },
        { key: 'email', label: 'Email' }, { key: 'mobile', label: 'Phone' },
        { key: 'identity_status', label: 'Identity', render: (r) => <Badge s={r.identity_status} /> },
        { key: 'is_blocked', label: 'Blocked', render: (r) => (r.is_blocked ? 'Yes' : 'No') },
        { key: 'created_at', label: 'Since', render: (r) => d(r.created_at) }
      ]} />
    </>
  );
}

async function FindRenter({ ctx, sp }: { ctx: PageCtx; sp: Record<string, string | undefined> }) {
  const { read } = ctx;
  const q = (sp.q ?? '').trim();
  const [found, view] = await Promise.all([
    q.length >= 3 ? read<Found[]>('find_renter', { q }).catch(() => [] as Found[]) : Promise.resolve([] as Found[]),
    sp.id && /^[0-9a-f-]{36}$/.test(sp.id) ? read<View | null>('renter', { id: sp.id }).catch(() => null) : Promise.resolve(null)]);
  // r34 (0800): the renter's notes, as on the Admin's renter page (staff add, an Admin removes); r35 (0850): the renter's
  // Activity log, the same as the Admin's, with the note box above it
  const intent = view ? await ctx.ops<Intent | null>('intent', { renter: view.id }).catch(() => null) : null;
  const [notes, activity] = view ? await Promise.all([read<NotesRead>('renter_notes', { renter_id: view.id }).catch(() => null),
    read<ActivityPage>('renter_activity', { renter_id: view.id, ...readParams(activityQuery(sp)) }).catch(() => null)]) : [null, null];
  const portal = portalBase(ctx.viewer);
  const inbox = bookingCan(ctx.viewer).inbox ? `${portal}/visitors?view=chat` : null;
  const latest = view ? [...view.bookings].sort((a, b) => (a.pickup_at < b.pickup_at ? 1 : -1))[0] : undefined;
  return (<>
    <PageHead title="Find a renter" purpose="Search by name, email or booking number. Every search is logged, and a record outside its window opens for 24 hours with a reason."><Search action="/staff/renters" value={q} placeholder="Name, email or booking number" /></PageHead>
    {!q && !view && <p className="adm-empty" data-testid="renter-hint">Type at least 3 characters of a name, email or booking number, then press Enter. Press / to jump to the search box.</p>}
    {q && q.length < 3 && <p className="small muted">Type at least 3 characters.</p>}
    {q.length >= 3 && <Card title="Matches" testId="renter-matches"><Table order="renters found by the search" rows={found as unknown as Array<Record<string, unknown>>} empty="Nobody matches." cols={[
      { key: 'legal_name', label: 'Name' }, { key: 'last_booking_number', label: 'Last booking' },
      { key: 'act', label: '', render: (r) => r.in_window ? <Link prefetch={false} className="link" href={`/staff/renters?q=${encodeURIComponent(q)}&id=${String(r.renter_id)}`}>Open</Link>
        : <Act action="open_renter" payload={{ renter: r.renter_id }} label="Open with a reason" testId={`open-${String(r.renter_id)}`} go={`/staff/renters?q=${encodeURIComponent(q)}&id=${String(r.renter_id)}`}
            fields={[{ name: 'reason', label: 'Why you need this record (kept in the access log)', type: 'text', required: true }]} /> }]} /></Card>}
    {view && <Card title={view.legal_name} testId="renter-view" aside={view.is_blocked ? <Badge s="blocked">Blocked</Badge> : null}>
      <Kv rows={[['Email', view.email ?? ''], ['Mobile', view.mobile ?? ''], ['Identity', view.identity_status.replace(/_/g, ' ')], ['Access', view.access_until ? `opened until ${t(view.access_until)}` : 'in window']]} />
      <Table list="renter-bookings" rows={view.bookings as unknown as Array<Record<string, unknown>>} empty="No bookings." cols={[{ key: 'booking_number', label: 'Booking', render: (r) => <Link prefetch={false} className="link" href={`/staff/bookings/${encodeURIComponent(String(r.booking_number))}`}>{String(r.booking_number)}</Link> },
        { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }, { key: 'vehicle', label: 'Car' }, { key: 'pickup_at', label: 'Pickup', render: (r) => t(r.pickup_at) }]} />
    </Card>}
    {/* r35 part C (1506): the renter's intent signals */}
    {view && <IntentCard intent={intent} />}
    {view && <ActivityLog data={activity} base={`/staff/renters?id=${view.id}${q ? `&q=${encodeURIComponent(q)}` : ''}`} sp={sp} inbox={inbox} chatBase={inbox}
      emailHref={latest ? `${portal}/bookings/${encodeURIComponent(latest.booking_number)}?tab=activity#email` : null}
      phone={view.mobile} name={view.legal_name} booking={latest?.booking_number ?? null} canRemoveNotes={!!notes?.can_remove}>
      {notes && <div data-testid="renter-notes-card" data-guide="renter-notes-card"><RenterNotes renterId={view.id} initial={notes.notes} canRemove={notes.can_remove} formOnly /></div>}
    </ActivityLog>}
  </>);
}
