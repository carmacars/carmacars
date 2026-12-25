import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { myBooking } from '@/server/portal/data';
import { bookingPath } from '@/features/portal/status';
import { Back } from '@/features/portal/Blocks';
import { rpc } from '@/lib/db/repo';
import { PrintButton } from '@/components/PrintButton';
import { Letters } from '@/features/rideshare/Letters';
import { RideshareForm } from '@/features/rideshare/RideshareForm';
import { RIDESHARE_WAIT } from '@/features/rideshare/model';
import type { RideshareFacts } from '@/features/rideshare/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Rideshare documents', path: '/account/bookings', noindex: true, description: 'The documents a rideshare or delivery platform asks for, for this rental.' });

// r35a (1303): from the booking page's More menu: the renter picks the platforms and gets the rental agreement copy, the
// coverage letter and the vehicle letter (on the company letterhead, naming only the company). Our team is told.
export default async function RideshareDocs({ params }: { params: Promise<{ number: string }> }) {
  const { b, user } = await myBooking((await params).number, 'rideshare');
  const f = (await rpc('server_rideshare_docs', { p_by: user.id, p_booking: b.id }, { role: 'service_role' }).catch(() => null)) as unknown as RideshareFacts | null;
  return (
    <div className="stack" data-testid="renter-rideshare">
      <p className="rs-noprint"><Back href={bookingPath(b.booking_number)}>Booking {b.booking_number}</Back></p>
      <h1 className="d2 rs-noprint">Rideshare and delivery documents</h1>
      {!f || (!f.open && f.requests.length === 0) ? <p className="muted">These documents are made for a booked trip, from the offer you accepted until the return.</p> : <>
        <section className="pt-card stack rs-noprint">
          <p className="small">Driving for a rideshare or delivery platform? Pick the platforms and we make the documents they ask for; the insurance slip and safety certificate take {RIDESHARE_WAIT}.</p>
          {f.open && <RideshareForm number={b.booking_number} />}
        </section>
        {f.requests.length > 0 && <>
          <section className="pt-card stack rs-noprint" data-testid="rideshare-docs">
            <h2 className="d4">Your documents</h2>
            {f.requests.map((r) => (
              <div key={r.id} className="stack" data-testid="rideshare-request" data-status={r.status}>
                <p className="small"><strong>{r.labels.join(', ')}</strong>: {r.status === 'ready' ? 'the insurance slip and the safety certificate are ready.' : `our team is making the insurance slip and the safety certificate (${RIDESHARE_WAIT}). We email you when they are ready.`}</p>
                {r.status === 'ready' && r.files.length > 0 && <ul className="small">{r.files.map((x) => <li key={x.id}><Link prefetch={false} className="link" href={`/account/documents/${x.document_id}`} data-testid="rideshare-file">{x.label}</Link></li>)}</ul>}
              </div>
            ))}
            <ul className="small">
              <li>{f.agreement_document_id ? <Link prefetch={false} className="link" href={`/account/documents/${f.agreement_document_id}`} data-testid="rideshare-agreement">Rental agreement (copy)</Link> : 'Rental agreement: ready once you sign it'}</li>
              <li>Proof of insurance and coverage letter (below)</li>
              <li>Vehicle registration and ownership letter (below)</li>
            </ul>
            <p><PrintButton label="Print or save the letters as a PDF" testId="rideshare-print" /></p>
          </section>
          <Letters f={f} />
        </>}
      </>}
    </div>
  );
}
