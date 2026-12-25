import { SortBar, SortedItems } from '@/components/portal-ui/SortedList';
import { pageMeta } from '@/features/seo/meta';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { when } from '@/features/agreement/model';
import Link from '@/components/Link';
import { myBookings, myDocuments, requireUser } from '@/server/portal/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Your documents', path: '/account/documents', noindex: true, description: 'Your rental agreements, receipts, statements and uploads.' });

const KIND: Record<string, string> = { rental_agreement: 'Rental agreement', receipt: 'Receipt', renter_statement: 'Statement', condition_report: 'Condition Report', coverage_proof: 'Proof of coverage', id_front: 'Licence, front', id_back: 'Licence, back', face: 'Selfie' };
const ID = ['id_front', 'id_back', 'face', 'face_photo'];

export default async function Documents() {
  const user = await requireUser('/account/documents');
  const [docs, trips] = await Promise.all([myDocuments(user), myBookings(user).catch(() => [])]);
  // the photo report of each rental checked in (0130): the check-in and check-out photos, times, kilometres and fuel
  const reports = trips.filter((b) => ['on_rent', 'returned', 'closed'].includes(b.status));
  return (
    <>
      <ChromePageHeader title="Your documents" purpose="Your rental agreements, receipts, statements and the photos you uploaded." />
      {reports.length > 0 && (
        <section className="pt-card" aria-labelledby="pt-reports" data-testid="photo-reports">
          <h2 className="d4" id="pt-reports">Photo reports</h2>
          <ul className="pt-list">{reports.map((b) => <li key={b.booking_number} className="pt-card__head"><span>Check-in and check-out, booking {b.booking_number}</span><Link prefetch={false} className="link" href={`/account/bookings/${encodeURIComponent(b.booking_number)}/condition-report`}>View</Link></li>)}</ul>
        </section>
      )}
      {!docs.length ? reports.length > 0 ? null : <div className="pt-empty"><p className="d4">No documents yet.</p><p className="muted">Agreements, receipts and statements appear here once you book.</p></div> : (
        <><SortBar list="renter-documents" rows={docs} /><div className="table-scroll pt-card" tabIndex={0} role="region" aria-label="Documents">
          <table className="data adm-table--cards" role="table">
            <thead role="rowgroup"><tr role="row"><th scope="col">Document</th><th scope="col">Booking</th><th scope="col">Date</th><th scope="col"><span className="vh">Open</span></th></tr></thead>
            <tbody role="rowgroup"><SortedItems list="renter-documents" rows={docs}>{(d) => (
              <tr key={d.id} role="row">
                <th scope="row" role="rowheader" data-label="Document">{d.kind === 'rental_agreement' && d.title?.startsWith('Blind Spot') ? d.title : KIND[d.kind] ?? d.title}{ID.includes(d.kind) && d.purge_after && <span className="xs muted"><br />Deleted after {when(d.purge_after, false)}</span>}</th>
                <td role="cell" data-label="Booking">{d.booking_number ?? ''}</td>
                <td role="cell" data-label="Date">{when(d.created_at, false)}</td>
                <td role="cell" data-label="Open">{d.purged ? <span className="muted small">Deleted</span> : <a className="link" href={`/account/documents/${d.id}`}>{ID.includes(d.kind) ? 'View' : 'Download'}</a>}</td>
              </tr>
            )}</SortedItems></tbody>
          </table>
        </div></>
      )}
    </>
  );
}
