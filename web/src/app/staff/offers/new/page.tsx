import { GuideMeLink } from '@/features/guide-me/GuideMeLink';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { PageHead } from '@/features/admin/ui';
import { OfferComposer, type OcDraft } from '@/features/offers/OfferComposer';
import type { OfferLead } from '@/features/offers/model';
import { MyDrafts } from '@/features/supply/UnfinishedRentals';
import type { DraftRow } from '@/server/actions/supply';
import { door } from '@/server/door';
import { getSettings } from '@/lib/site';
import { ourAddress } from '@/features/portal/trip';
import type { OwnerDefaults } from '@/features/supply/OwnerChoice';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Send an offer', path: '/staff/offers/new', noindex: true, description: 'Send an offer to a customer without waiting for a request.' });

// Customer service and sales send an offer without a request (migration 0129): the rate sheet or a price typed with its
// reason, "I sourced this client" or "Entered for CarmaCars", open for 48 hours at most.
export default async function VaNewOffer({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user, aal } = await vaPage('/staff/offers/new', ['cs', 'sales']);
  const owner = await door<OwnerDefaults>(user.id, 'ops_read', 'owner_visibility_defaults', {}, aal).catch(() => null);
  const sp = await searchParams;
  const uuid = sp.draft && /^[0-9a-f-]{36}$/i.test(sp.draft) ? sp.draft : null;
  // REQ-1299: Send an offer from a lead (?lead=): only a lead this person may open
  const leadId = !uuid && sp.lead && /^[0-9a-f-]{36}$/i.test(sp.lead) ? sp.lead : null;
  const [lead, drafts, draft] = await Promise.all([leadId ? door<OfferLead | null>(user.id, 'ops_read', 'sales_lead', { id: leadId }, aal).then((l) => (l?.id ? { id: l.id, name: l.name, email: l.email, phone: l.phone } : null)).catch(() => null) : Promise.resolve(null),
    door<DraftRow[]>(user.id, 'ops_read', 'drafts', { kind: 'offer' }, aal).catch(() => [] as DraftRow[]),
    uuid ? door<{ id: string; data: OcDraft; status: string } | null>(user.id, 'ops_read', 'draft_get', { id: uuid }, aal) : Promise.resolve(null)]);
  const open = draft && draft.status === 'open' ? draft : null;
  return (<>
    <PageHead title="Send an offer" />
    <p className="small muted" style={{ maxWidth: '52rem' }}>For a customer on the phone, by text or in person: no request needed. Already agreed and paid? Use <Link prefetch={false} className="link" href="/staff/bookings/new">Add a rental</Link>.</p>
    <p className="gm-links"><GuideMeLink flow="create-offer" /></p>
    <p className="small" data-testid="open-customer-tablet"><Link prefetch={false} className="btn btn--ghost btn--sm" href="/kiosk">Customer tablet</Link></p>
    <p className="small muted">For a customer in the shop who wants to pick the car themselves: hand them the tablet.</p>
    <MyDrafts rows={drafts} base="/staff" current={open?.id} />
    {lead && <p className="small" data-testid="offer-from-lead">For the lead <Link prefetch={false} className="link" href={`/staff/sales-leads/${lead.id}`}>{lead.name ?? lead.email ?? 'opened'}</Link>.</p>}
    <OfferComposer key={open?.id ?? lead?.id ?? 'new'} lead={lead} base="/staff" initialCar={sp.car ?? null} initialFrom={sp.from ?? null} initialTo={sp.to ?? null} draft={open} owner={owner} ourAddr={ourAddress(await getSettings().catch(() => null))} />
  </>);
}
