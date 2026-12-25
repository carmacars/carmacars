import { useCallback, useEffect, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { usePortalAct } from '@/api/portal';
import { Act } from '../common/act';
import type { ClientCtx } from '../types';
import { CarPhoto, Contact, Go } from './parts';
import { when, type Car, type Renter } from '../../../../../../web/src/features/bookings-now/model.ts';

// What the live Bookings screens share (Now, Going out today): the refresh, the car line, the renter, the time and Mark
// picked up (web/src/features/bookings-now/live.tsx, parts.tsx and MarkPickedUp.tsx).
const REFRESH_MS = 30_000;

/** Fresh data every 30 seconds while the app is open (the website's route, through trips.bookingsNow). */
export function useLive<T>(src: string, first: T | null, at: number): { data: T | null; now: number; err: string } {
  const act = usePortalAct();
  const [data, setData] = useState<T | null>(first);
  const [now, setNow] = useState(at);
  const [err, setErr] = useState('');
  const [seen, setSeen] = useState(first);
  if (first !== seen) { setSeen(first); if (first) setData(first); }

  const refresh = useCallback(async () => {
    const q = Object.fromEntries(new URLSearchParams(src.split('?')[1] ?? ''));
    const r = await act<T>('fn', 'trips.bookingsNow', q).catch(() => ({ ok: false as const, code: 'net', message: 'Could not refresh' }));
    if (r.ok) { setData(r.data); setErr(''); setNow(Date.now()); } else setErr(r.message || 'Could not refresh');
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = first ? null : setTimeout(() => void refresh(), 0);
    const t = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, REFRESH_MS);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void refresh(); });
    return () => { if (k) clearTimeout(k); clearInterval(t); sub.remove(); };
  }, [refresh, first]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), REFRESH_MS); return () => clearInterval(t); }, []);
  return { data, now, err };
}

const dot = { width: 8, height: 8, borderRadius: 4, backgroundColor: color.ok };
export function LiveLine({ err, now }: { err: string; now: number }) {
  return (
    <View accessibilityLiveRegion="polite" testID="bn-live" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm }}>
      <View style={[dot, err ? { backgroundColor: color.quiet } : null]} />
      <Text style={[type.small, { flexShrink: 1 }]}>{err ? `Not refreshed: ${err}` : `Live, Toronto time. Updated ${when(new Date(now).toISOString(), now).replace('Today ', '')}`}</Text>
    </View>
  );
}

export const None = ({ children }: { children: string }) => <Text style={[type.body, { color: color.muted, marginBottom: space.md }]}>{children}</Text>;
export function Time({ big, small, late }: { big: string; small: string; late: boolean }) {
  return <View style={{ marginBottom: space.xs }}><Text style={[type.h3, late && { color: color.red }]}>{big}</Text><Text style={[type.small, late && { color: color.red }]}>{small}</Text></View>;
}
export function CarLine({ car, number, href, compact, ctx }: { car: Car; number: string; href: string | null; compact?: boolean; ctx: ClientCtx }) {
  const id = [car.code, car.plate].filter(Boolean).join(' · ');
  return (
    <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center', marginVertical: space.xs }}>
      {!compact ? <CarPhoto car={car} size={56} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{car.name}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
          <Text style={type.small}>{id}{id && number ? ' · ' : ''}</Text>
          {number ? href ? <Go label={number} href={href} ctx={ctx} /> : <Text style={type.small}>{number}</Text> : null}
        </View>
      </View>
    </View>
  );
}
export function Who({ r, booking, ctx }: { r: Renter | null; booking?: string | null; ctx: ClientCtx }) {
  if (!r) return <Text style={[type.body, { color: color.muted }]}>No renter</Text>;
  return <View style={{ gap: space.xs, marginVertical: space.xs }}><Text style={[type.body, { color: color.ink }]}>{r.name}</Text><Contact phone={r.phone} name={r.name} booking={booking} ctx={ctx} /></View>;
}

const markFields = (at: string) => [
  { name: 'at', label: 'Picked up at', type: 'datetime' as const, value: at, required: true, hint: 'The booked pickup time. Change it if the car left at another time.' },
  { name: 'odometer_km', label: 'Odometer (km), if known', type: 'number' as const },
  { name: 'fuel_pct', label: 'Fuel or charge (%), if known', type: 'number' as const },
  { name: 'reason', label: 'Why it was not recorded', type: 'text' as const, required: true, wide: true, value: 'Picked up; not recorded at the time' },
  { name: 'deposit_pending_reason', label: 'Deposit not taken yet: the car went owing it, because', type: 'text' as const, wide: true, hint: 'Leave empty when the deposit is taken. The renter is asked for it each morning.' },
  { name: 'deposit_waiver_reason', label: 'Admin: deposit not taken, waive it because', type: 'text' as const, wide: true, hint: 'Only when the deposit is not taken. An Admin only.' },
  { name: 'signature_override_reason', label: 'Admin: no renter signature on the check-in report, because', type: 'text' as const, wide: true, hint: 'An Admin only. Recorded on the booking.' }];
export function MarkPickedUp({ booking, number, at, refresh }: { booking: string; number: string; at: string; refresh: string[] }) {
  return <Act ops action="handover_record_now" payload={{ booking, kind: 'pickup' }} label="Mark picked up" variant="primary" title={`Mark ${number} picked up`}
    fields={markFields(at)} refresh={refresh} done="Marked picked up. Fleet has a task to add the photos and readings." testId={`bn-mark-${number}`} />;
}
