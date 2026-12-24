import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { color, font, radius, space, type } from '@/theme';
import { Button, Notice, Small } from '@/ui/kit';
import { usePortalAct } from '@/api/portal';
import type { ClientComp } from '../types';
import { DateTime, Pick, Toggle } from './parts';
import { money } from './pure/format';

// Which cars are free for the customer's dates (web/src/features/admin/AvailabilityView.tsx), above the calendar. Pick the
// pickup and the return: every car is Available or Not available with the reason and the next free start; available
// cars first, filtered by class, seats and price a day. The website changes its address and the page reads again; the
// app reads the same database view through trips.availability.
export interface AvailReason { kind: string; label: string; booking: string | null; from: string | null; to: string | null }
export interface AvailCar { id: string; label: string; fleet_number: string | null; plate: string | null; class: string | null; seats: number | null;
  daily_rate_cents: number | null; listed: boolean; available: boolean; reasons: AvailReason[]; next_free: string | null }
export interface AvailData { from: string; to: string; cars: AvailCar[] }
type P = { data: AvailData | null; from: string; to: string; base: '/admin' | '/staff'; canOffer: boolean; error?: string | null };

const AVAIL_CLASSES = ['economy', 'standard', 'premium', 'suv', 'luxury', 'exotic'];
const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : '');
const BLOCKING = new Set(['booked', 'on_rent', 'placeholder', 'maintenance', 'blocked', 'out_of_service', 'exit']);

export const AvailabilityView: ClientComp<P> = ({ p, ctx }) => {
  const { from, to, base, canOffer } = p;
  const act = usePortalAct();
  const sp = new URLSearchParams(ctx.path.split('?')[1] ?? '');
  const [data, setData] = useState<AvailData | null>(p.data);
  const [error, setError] = useState<string | null>(p.error ?? null);
  const [pending, setPending] = useState(false);
  const [f, setF] = useState({ af: from, at: to, ac: sp.get('ac') ?? '', as: sp.get('as') ?? '', ap: sp.get('ap') ?? '' });
  const [onlyFree, setOnlyFree] = useState(sp.get('free') === '1');
  const go = async (next: typeof f) => {
    setF(next);
    if (!next.af || !next.at || next.at <= next.af) return;
    setPending(true);
    const r = await act<AvailData>('fn', 'trips.availability', Object.fromEntries(Object.entries(next).filter(([, v]) => v)));
    setPending(false);
    if (r.ok) { setData(r.data); setError(null); } else { setData(null); setError(r.message); }
  };
  const [all, setAll] = useState(false);
  const match = (data?.cars ?? []).filter((c) => !onlyFree || c.available);
  // as the website: a few cars first, so the calendar under the list is near
  const cars = all ? match : match.slice(0, 6);
  const free = (data?.cars ?? []).filter((c) => c.available).length;
  return (
    <View testID="availability" style={{ marginBottom: space.lg }}>
      <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>Which cars are free</Text>
      <DateTime label="Pickup" value={f.af} onChange={(v) => void go({ ...f, af: v })} testID="av-from" />
      <DateTime label="Return" value={f.at} min={f.af} onChange={(v) => void go({ ...f, at: v })} testID="av-to" />
      <Pick label="Class" value={f.ac} onChange={(v) => void go({ ...f, ac: v })} testID="av-class"
        options={[['', 'Every class'], ...AVAIL_CLASSES.map((c) => [c, c === 'suv' ? 'SUV' : c[0]!.toUpperCase() + c.slice(1)] as [string, string])]} />
      <Pick label="Seats at least" value={f.as} onChange={(v) => void go({ ...f, as: v })} testID="av-seats" options={[['', 'Any'], ...[4, 5, 7, 8].map((n) => [String(n), String(n)] as [string, string])]} />
      <Pick label="Price a day up to" value={f.ap} onChange={(v) => void go({ ...f, ap: v })} testID="av-price" options={[['', 'Any'], ...[60, 80, 100, 150, 200, 300].map((n) => [String(n * 100), money(n * 100)] as [string, string])]} />
      <Toggle label="Available only" on={onlyFree} onChange={setOnlyFree} testID="av-only-free" />
      {f.at && f.af && f.at <= f.af ? <Notice tone="warn">The return must be after the pickup.</Notice> : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Text accessibilityLiveRegion="polite" style={[type.small, { marginBottom: space.sm }]}>{pending ? 'Checking the fleet...' : data ? `${free} of ${data.cars.length} cars available for these dates.` : ''}</Text>
      <View accessibilityState={{ busy: pending }}>
        {cars.map((c) => {
          const holds = c.reasons.filter((r) => BLOCKING.has(r.kind));
          const notes = c.reasons.filter((r) => !BLOCKING.has(r.kind));
          return (
            <View key={c.id} testID="av-car" style={[st.car, c.available ? st.free : st.taken]}>
              <View style={[st.badge, { backgroundColor: c.available ? color.ok : color.line }]}><Text style={{ fontFamily: font.semi, fontSize: 12, color: c.available ? color.white : color.ink }}>{c.available ? 'Available' : 'Not available'}</Text></View>
              <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{c.label}</Text>
              <Small>{[c.fleet_number, c.class === 'suv' ? 'SUV' : c.class, c.seats ? `${c.seats} seats` : null, c.daily_rate_cents ? `${money(c.daily_rate_cents)} a day` : null, c.listed ? null : 'not on the website'].filter(Boolean).join(' · ')}</Small>
              {holds.map((r, i) => <Text key={`h${i}`} style={type.small}>{'•'} {r.label}{r.booking ? ` ${r.booking}` : ''}{r.from ? `: ${fmt(r.from)}${r.to ? ` to ${fmt(r.to)}` : ', open ended'}` : ''}</Text>)}
              {notes.map((r, i) => <Text key={`n${i}`} style={[type.small, { color: color.warn }]}>{'•'} {r.label}{r.booking ? ` ${r.booking}` : ''}</Text>)}
              {!c.available ? <Small style={{ marginTop: space.xs }}>{c.next_free ? <>Next free for the same length: <Text style={{ fontFamily: font.semi, color: color.ink }}>{fmt(c.next_free)}</Text></> : 'Not free in the next 120 days'}</Small> : null}
              {canOffer && c.available ? <Button label="Offer these dates" style={{ marginTop: space.sm }} testID="av-offer"
                onPress={() => ctx.open(`${base}/offers/new?car=${c.id}&from=${encodeURIComponent(f.af)}&to=${encodeURIComponent(f.at)}`)} /> : null}
            </View>);
        })}
        {match.length > 6 ? <Button label={all ? 'Show fewer cars' : `Show all ${match.length} cars`} variant="outline" testID="av-all" onPress={() => setAll(!all)} /> : null}
        {data && match.length === 0 ? <Text style={[type.body, { color: color.muted }]}>No car matches. Change the dates or the filters.</Text> : null}
      </View>
    </View>
  );
};

const st = StyleSheet.create({
  car: { borderRadius: radius.md, borderWidth: 1, padding: space.md, marginBottom: space.sm, gap: 2 },
  free: { borderColor: color.ok, backgroundColor: color.white },
  taken: { borderColor: color.line, backgroundColor: color.field },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill, marginBottom: space.xs }
});
