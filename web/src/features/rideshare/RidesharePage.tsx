import Link from '@/components/Link';
import { PrintButton } from '@/features/incident-cards/PrintButton';
import { Letters } from './Letters';
import type { RideshareFacts } from './model';

// r35a (1303): the letters the renter made, as they see them (every staff function and an Admin). One page for both
// portals (REQ-790); base is /admin or /staff.
export async function RidesharePage({ n, base, ops }: { n: string; base: '/admin' | '/staff'; ops: <T>(op: string, p: Record<string, unknown>) => Promise<T> }) {
  const f = await ops<RideshareFacts>('rideshare_docs', { booking: n }).catch(() => null);
  return (
    <div className="stack" data-testid="staff-rideshare">
      <p className="rs-noprint"><Link prefetch={false} className="link" href={`${base}/bookings/${encodeURIComponent(n)}`}>Booking {n}</Link></p>
      <h1 className="d3 rs-noprint">Rideshare documents</h1>
      {!f || f.requests.length === 0 ? <p className="muted">The renter has not made rideshare documents for this booking.</p> : <>
        <p className="small rs-noprint">Made for {f.requests.map((r) => r.labels.join(', ')).join('; ')}. <PrintButton label="Print" /></p>
        <Letters f={f} />
      </>}
    </div>
  );
}
