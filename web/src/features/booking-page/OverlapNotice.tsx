import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { t } from '@/features/admin/ui';

/** REQ-800 (5732): another live booking on the same car at the same time, which an Admin allowed (the booking read's "overlaps"). */
export type BookingOverlap = { booking_number: string; status: string; pickup_at: string; return_at: string; override_here: boolean; override_there: boolean; reason: string | null; by: string | null; at: string | null };

/** Shown at the top of BOTH bookings: which booking it overlaps, who allowed it, when and why. */
export function OverlapNotice({ items, portal }: { items: BookingOverlap[]; portal: string }) {
  if (!items.length) return null;
  return (
    <div className="alert alert--warn" role="status" data-testid="booking-overlaps">
      {/* order: the overlapping bookings by time */ items.map((o) => (
        <p key={o.booking_number} className="small" data-testid="booking-overlap">
          Overlaps <Link prefetch={false} className="link" href={`${portal}/bookings/${encodeURIComponent(o.booking_number)}`}>#{o.booking_number}</Link> on this car ({t(o.pickup_at)} to {t(o.return_at)}).
          {' '}{o.override_here ? 'Allowed on this booking' : `Allowed on #${o.booking_number}`} by {o.by ?? 'an Admin'}{o.at ? ` on ${t(o.at)}` : ''}{o.reason ? `: ${o.reason}` : ''}
        </p>
      ))}
    </div>
  );
}

/** The Admin's switch: allow this booking to overlap another live booking on the car (with the reason), or take it off. */
export function OverlapAllow({ booking, on, refresh }: { booking: string; on: boolean; refresh: string[] }) {
  return on
    ? <Act ops action="booking_overlap_allow" payload={{ booking, on: false }} label="Remove the overlap override" confirm="Remove the overlap override? It is refused while the other booking still overlaps." title="Remove the overlap override" refresh={refresh}
        done="The overlap override is off." testId="overlap-allow-off" />
    : <Act ops action="booking_overlap_allow" payload={{ booking, on: true }} label="Allow an overlap on this car" title="Allow this booking to overlap another booking on the same car"
        fields={[{ name: 'reason', label: 'Why both bookings had the car at the same time', type: 'text', required: true, placeholder: 'Both renters used the car on Dec 3 (real overlap)' }]}
        refresh={refresh} done="Allowed: both bookings show the overlap and the reason." testId="overlap-allow" />;
}
