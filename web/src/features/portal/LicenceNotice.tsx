import Link from '@/components/Link';
import { rpc } from '@/lib/db/repo';
import { bookingPath } from '@/features/portal/status';
import { acceptMissing } from '@/features/portal/verify-steps';
import type { LicenceStatus } from '@/features/handover/types';

// The driver's licence before the offer is accepted (migration 0130): front, back and the selfie, and the expiry after
// the return. Reused from an earlier booking while the licence is valid. The switch is in Program settings (on).
export interface LicenceState { required: boolean; selfie_required: boolean; drivers: Array<{ driver_id: string; role: string; name: string; licence: LicenceStatus }> }

export async function licenceState(bookingId: string, userId: string): Promise<LicenceState | null> {
  return (await rpc('server_licence_state', { p_booking: bookingId, p_by: userId }, { role: 'service_role' }).catch(() => null)) as unknown as LicenceState | null;
}

/** What the renter still has to send before accepting; null when nothing (or the switch is off). */
export function renterMissing(s: LicenceState | null): string[] | null {
  if (!s?.required) return null;
  const me = s.drivers.find((d) => d.role === 'renter');
  const left = me && !me.licence.complete ? acceptMissing(me.licence.missing) : [];
  return left.length ? left : null;
}

/** buttonBelow: the offer page's own answer button already opens the upload ("Upload your licence to accept"). */
export function LicenceNotice({ number, missing, when, buttonBelow = false }: { number: string; missing: string[] | null; when: 'request' | 'offer' | 'pay'; buttonBelow?: boolean }) {
  if (!missing?.length) return null;
  return (
    <section className="pt-card pt-card--next" aria-labelledby="pt-lic" data-testid="licence-needed">
      <h2 className="d4" id="pt-lic">{when === 'request' ? 'Optional now: send your driver\u2019s licence' : 'Upload your driver\u2019s licence'}</h2>
      <p>{when === 'request' ? 'No payment or ID is needed to send a request. If you send your licence now, the front and back and a selfie holding it, accepting the offer is faster.'
        : when === 'offer' ? 'Before you accept the offer: the front and back of your licence and a selfie holding it.'
        : 'Before you pay: the front and back of your licence and a selfie holding it.'}</p>
      <p className="small">Still needed: {missing.join(', ')}.</p>
      {!buttonBelow && <p><Link prefetch={false} className="btn btn--primary" href={bookingPath(number, 'verify')} data-testid="licence-upload-link" data-guide="licence-upload-link">Upload your licence</Link></p>}
    </section>
  );
}

/** The licence reader for the renter (release 31): each driver's details as read, whether confirmed; the main driver swap. */
export interface LicenceReadState { drivers: import('./MainDriver').ReadDriver[]; swap: { state: string; to_driver_id: string | null; from_driver_id: string } | null; primary_ontario: boolean }
export async function licenceReadState(bookingId: string, userId: string): Promise<LicenceReadState | null> {
  return (await rpc('renter_licence_read', { p_booking: bookingId, p_by: userId }, { role: 'service_role' }).catch(() => null)) as unknown as LicenceReadState | null;
}
