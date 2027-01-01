'use client';
import { stop } from '@/lib/clock';
import { useEffect, useState } from 'react';
import Link from '@/components/Link';
import { when } from '@/features/agreement/model';
import { offersRead } from '@/server/actions/offers';
import { addressWords, licenceWords, profileFlags, type ProfileDriver, type RenterProfile } from './profile-fill';

// r45 (2860): staff pick an existing renter on Send an offer or Add a rental and see what is on file (the licence, the
// home address, the drivers named before), with what is out of date flagged to ask the renter about. The booking takes
// the renter's record; onDrivers (Add a rental) fills its additional drivers from the ones on file in one tap.
const todayIso = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export function RenterOnFile({ renterId, returnIso, onDrivers, base, testId = 'renter-on-file', separate, onSeparate }: { separate?: boolean; onSeparate?: (v: boolean) => void; base?: string; renterId: string | null; returnIso?: string | null; onDrivers?: (d: ProfileDriver[]) => void; testId?: string }) {
  const [p, setP] = useState<RenterProfile | null>(null);
  useEffect(() => {
    let live = true;
    if (!renterId) { queueMicrotask(() => { if (live) setP(null); }); return () => { live = false; }; }
    offersRead<RenterProfile>('renter_profile_fill', { renter: renterId }).then((r) => { if (live) setP(r.ok ? r.data : null); }).catch(() => undefined);
    return () => { live = false; };
  }, [renterId]);
  if (!p || p.renter_id !== renterId) return null;
  const flags = profileFlags(p, { todayIso: todayIso(), returnIso: returnIso?.slice(0, 10) || null, staff: true });
  const open = p.open_requests ?? [];
  if (!p.licence && !p.address && !p.drivers.length && !open.length) return null;
  return (
    <div className="small stack" data-testid={testId} style={{ gap: 'var(--s-1)' }}>
      {base && /* order: the request already open */ open.map((o) => <span key={o.booking_number} className="alert alert--warn" data-testid={`${testId}-request`}>
        <span>They already have a request: {o.booking_number}, {o.car ?? 'car'}, {when(o.pickup_at)} to {stop(when(o.return_at))} <Link prefetch={false} className="link" href={`${base}/bookings/${o.booking_number}?tab=review`}>Open it</Link></span></span>)}
      {/* REQ-1529: the offer changes the open request; a second car is said, never guessed */ onSeparate && open.length > 0 && <label className="check"><input type="checkbox" checked={!!separate} onChange={(e) => onSeparate(e.target.checked)} data-testid={`${testId}-separate`} /> <span>A second rental. Leave this off to change the request they have.</span></label>}
      {p.licence && <span>Licence on file: {licenceWords(p.licence, true)}</span>}
      {p.address && <span>Home address: {addressWords(p.address)}</span>}
      {p.drivers.length > 0 && <span>Drivers named before: {p.drivers.map((x) => x.full_name).join(', ')}{onDrivers && <> <button type="button" className="btn btn--quiet btn--sm" onClick={() => onDrivers(p.drivers)} data-testid={`${testId}-drivers`}>Add them</button></>}</span>}
      {flags.map((f) => <span key={f.key} className="error" data-testid={`${testId}-stale-${f.key}`}>{f.message}</span>)}
    </div>
  );
}
