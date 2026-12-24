import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { Act } from '@/features/admin/Act';
import { TicketSteps, type TicketFlow } from '@/features/tolls/TicketSteps';
import { $, Badge, Card, Kv, PageHead, t, d, label } from '@/features/admin/ui';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Notice', path: '/staff/tolls', noindex: true, description: 'Dispute or pay, then charge, for one notice.' });
type R = Record<string, unknown>;

// One notice for Finance (REQ-1040): the dispute-first steps with every link, then the match and the charge. Paying the issuer stays with an Admin.
export default async function VaToll({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { read } = await vaPage(`/staff/tolls/${id}`, ['finance']);
  const n = await read<(R & { flow?: TicketFlow | null }) | null>('toll', { id, prefix: '/staff' });
  if (!n) notFound();
  const Rf = [`/staff/tolls/${id}`, '/staff/tolls'];
  return (<>
    <PageHead kicker={<Link prefetch={false} className="link" href="/staff/tolls">Tolls and tickets</Link>} title={<>{label(n.kind)} {String(n.notice_number ?? '')} <Badge s={String(n.status)} /></>}>
      <Act action="toll_rematch" payload={{ id }} label="Match again" refresh={Rf} />
      {n.matched_to === 'renter' && !!n.booking_id && !n.charged_at && (n.flow?.can_charge ?? true) && <Act action="toll_charge" payload={{ ids: [id] }} label="Charge the renter" variant="primary" testId="toll-charge"
        confirm="Charge this notice and its administration fee. The deposit is used first; anything above it is billed to the renter." refresh={Rf} />}
    </PageHead>
    <div className="adm-cols adm-cols--main">
      <div className="stack"><TicketSteps id={id} flow={n.flow} refresh={Rf} /></div>
      <Card title="Notice"><Kv rows={[['Issued by', String(n.authority ?? '')], ['Plate', String(n.plate ?? '')], ['When', t(n.occurred_at)], ['Place', String(n.place ?? '')], ['Amount', $(n.amount_cents)], ['Administration fee', $(n.admin_fee_cents)],
        ['Due', d(n.due_on)], ['Matched to', `${label(n.matched_to)} ${String(n.booking_number ?? '')}`], ['Disputed', String(n.dispute_reason ?? '')]]} />
        {n.booking_number ? <p><Link prefetch={false} className="link" href={`/staff/bookings/${encodeURIComponent(String(n.booking_number))}`}>{String(n.booking_number)}</Link></p> : null}</Card>
    </div>
  </>);
}
