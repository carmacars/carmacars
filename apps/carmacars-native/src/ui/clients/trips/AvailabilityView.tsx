import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { CarPic } from '../../../../../../web/src/features/phone/Phone.tsx';
import type { WorkRow } from '../../../../../../web/src/features/phone/Work.tsx';
import { space, type } from '@/theme';
import { Button, Chip, Notice, Wrap } from '@/ui/kit';
import { FoldCard } from '@/ui/look';
import { rowLook } from '@/ui/screen/place';
import { PhoneWork } from '../phone/work';
import { usePortalAct } from '@/api/portal';
import type { ClientComp } from '../types';
import { useCarList } from '../common/car-filter';
import { DateTime, Pick } from './parts';
import { money } from './pure/format';

// Which cars are free for the customer's dates (web/src/features/admin/AvailabilityView.tsx), above the calendar. Pick the
// pickup and the return: every car is Available or Not available with the reason and the next free start; available
// cars first, filtered by class, seats and price a day. The website changes its address and the page reads again; the
// app reads the same database view through trips.availability.
export interface AvailReason { kind: string; label: string; booking: string | null; from: string | null; to: string | null }
export interface AvailCar { id: string; label: string; fleet_number: string | null; plate: string | null; class: string | null; seats: number | null;
  daily_rate_cents: number | null; listed: boolean; available: boolean; reasons: AvailReason[]; next_free: string | null }
export interface AvailData { from: string; to: string; cars: AvailCar[] }
type P = { data: AvailData | null; from: string; to: string; base: '/admin' | '/staff'; canOffer: boolean; error?: string | null; pics?: Record<string, CarPic> };

const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : '');
const BLOCKING = new Set(['booked', 'on_rent', 'placeholder', 'maintenance', 'blocked', 'out_of_service', 'exit']);

export const AvailabilityView: ClientComp<P> = ({ p, ctx }) => {
  const { from, to, base, canOffer } = p;
  const act = usePortalAct();
  const sp = new URLSearchParams(ctx.path.split('?')[1] ?? '');
  const [data, setData] = useState<AvailData | null>(p.data);
  const [error, setError] = useState<string | null>(p.error ?? null);
  const [pending, setPending] = useState(false);
  const [f, setF] = useState({ af: from, at: to, as: sp.get('as') ?? '', ap: sp.get('ap') ?? '' });
  const [onlyFree, setOnlyFree] = useState(sp.get('free') === '1');
  const [sift, setSift] = useState(false);
  const go = async (next: typeof f) => {
    setF(next);
    if (!next.af || !next.at || next.at <= next.af) return;
    setPending(true);
    const r = await act<AvailData>('fn', 'trips.availability', Object.fromEntries(Object.entries(next).filter(([, v]) => v)));
    setPending(false);
    if (r.ok) { setData(r.data); setError(null); } else { setData(null); setError(r.message); }
  };
  const { bar, rows: list } = useCarList(useMemo(() => (data?.cars ?? []).map((car) => ({ vehicle_id: car.id, car })), [data])); // REQ-1356
  const [all, setAll] = useState(false);
  const kept = list.map((r) => r.car);
  const match = kept.filter((c) => !onlyFree || c.available);
  // as the website: a few cars first, so the calendar under the list is near
  const cars = all ? match : match.slice(0, 6);
  const free = kept.filter((c) => c.available).length;
  const klass = (c: string | null) => (c === 'suv' ? 'SUV' : c ? c.charAt(0).toUpperCase() + c.slice(1) : null);
  // REQ-1323: the cars as rows with their pictures; what holds a car in one line under it, its one action a quiet button.
  const rows: WorkRow[] = cars.map((c) => {
    const holds = c.reasons.filter((r) => BLOCKING.has(r.kind)), notes = c.reasons.filter((r) => !BLOCKING.has(r.kind));
    return { id: c.id, testId: 'av-car', title: c.label, sub: [c.fleet_number, klass(c.class), c.seats ? `${c.seats} seats` : null, c.listed ? null : 'not on the website'].filter(Boolean).join(' \u00b7 '), pic: p.pics?.[c.id] ?? null,
      right: c.daily_rate_cents ? money(c.daily_rate_cents) : null, rightSub: c.daily_rate_cents ? 'a day' : null,
      note: [...holds.map((r) => `${r.label}${r.booking ? ` ${r.booking}` : ''}${r.from ? `: ${fmt(r.from)}${r.to ? ` to ${fmt(r.to)}` : ', open ended'}` : ''}`), ...(c.available ? [] : [c.next_free ? `Next available for the same length: ${fmt(c.next_free)}` : 'Not available in the next 120 days'])].join('\n') || null,
      pills: [{ label: c.available ? 'Available' : 'Not available', tone: c.available ? 'ok' as const : 'grey' as const }, ...notes.map((r) => ({ label: `${r.label}${r.booking ? ` ${r.booking}` : ''}`, tone: 'warn' as const }))],
      act: canOffer && c.available ? <Button {...rowLook('row', false)} label="Offer these dates" testID="av-offer"
        onPress={() => ctx.open(`${base}/offers/new?car=${c.id}&from=${encodeURIComponent(f.af)}&to=${encodeURIComponent(f.at)}`)} /> : undefined };
  });
  const chosen = [f.as, f.ap].filter(Boolean).length;
  return (
    <FoldCard testID="availability" icon="key" title="Which cars are available" sub={data ? `${free} of ${kept.length} for these dates` : 'Pick the pickup and the return'} start={!!(sp.get('af') || sp.get('at'))}>
      <DateTime label="Pickup" value={f.af} onChange={(v) => void go({ ...f, af: v })} testID="av-from" />
      <DateTime label="Return" value={f.at} min={f.af} onChange={(v) => void go({ ...f, at: v })} testID="av-to" />
      <Wrap>
        <Chip label="Available only" on={onlyFree} onPress={() => setOnlyFree(!onlyFree)} testID="av-only-free" />
        <Chip label={chosen ? `Filters (${chosen})` : 'Filters'} on={sift || chosen > 0} onPress={() => setSift(!sift)} testID="av-sift" />
      </Wrap>
      {sift ? <View style={{ marginTop: space.md }}>
        <Pick label="Seats at least" value={f.as} onChange={(v) => void go({ ...f, as: v })} testID="av-seats" options={[['', 'Any'], ...[4, 5, 7, 8].map((n) => [String(n), String(n)] as [string, string])]} />
        <Pick label="Price a day up to" value={f.ap} onChange={(v) => void go({ ...f, ap: v })} testID="av-price" options={[['', 'Any'], ...[60, 80, 100, 150, 200, 300].map((n) => [String(n * 100), money(n * 100)] as [string, string])]} />
      </View> : null}
      {f.at && f.af && f.at <= f.af ? <Notice tone="warn">The return must be after the pickup.</Notice> : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Text accessibilityLiveRegion="polite" style={[type.small, { marginVertical: space.sm }]}>{pending ? 'Checking the fleet...' : data ? `${free} of ${kept.length} cars available for these dates.` : ''}</Text>
      {bar}
      <View accessibilityState={{ busy: pending }}>
        <PhoneWork ctx={ctx} p={{ rows, empty: data ? { icon: 'car', title: 'No car matches. Change the dates or the filters.' } : null }} kids={null} />
        {match.length > 6 ? <Button label={all ? 'Show fewer cars' : `Show all ${match.length} cars`} variant="outline" testID="av-all" onPress={() => setAll(!all)} /> : null}
      </View>
    </FoldCard>
  );
};
