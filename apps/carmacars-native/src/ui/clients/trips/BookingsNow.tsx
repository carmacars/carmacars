import { newestFirst } from '@/ui/clients/common/rules';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { color, font, radius, space, type } from '@/theme';
import { Card, Chip, Wrap } from '@/ui/kit';
import { usePortalAct } from '@/api/portal';
import { Act } from '../common/act';
import type { ClientComp, ClientCtx } from '../types';
import { CarFilterBar, useCarKeeps } from '../common/car-filter';
import { CarPhoto, Contact, Go, Head, Other } from './parts';
import {
  BILL_WORDS, KIND, billed, countdown, day, depositWords, filterOut, fuel, km, money, nextPay, planWords, when,
  type BillFilter, type Board, type Car, type FreeCar, type OutFilter, type Renter, type Rental
} from './pure/now-model';

// Bookings > Now (web/src/features/bookings-now/BookingsNow.tsx): the numbers at the top, the cars out, coming back,
// going out in 72 hours with what is ready, the money due in 7 days and the free cars. Fresh data every 30 seconds while
// the app is open (the website's route, through trips.bookingsNow); the countdowns move every 30 seconds. Toronto time.
const REFRESH_MS = 30_000;
type P = { initial: Board | null; at: number; src: string; base: string | null };

export const BookingsNow: ClientComp<P> = ({ p, ctx, kids }) => {
  const { initial: first, at, src, base } = p;
  const act = usePortalAct();
  const [b, setB] = useState<Board | null>(first);
  const [now, setNow] = useState(at);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<OutFilter>('all');
  const [bill, setBill] = useState<BillFilter>('all');
  const [seen, setSeen] = useState(first);
  if (first !== seen) { setSeen(first); if (first) setB(first); }

  const refresh = useCallback(async () => {
    const q = Object.fromEntries(new URLSearchParams(src.split('?')[1] ?? ''));
    const r = await act<Board>('fn', 'trips.bookingsNow', q).catch(() => ({ ok: false as const, code: 'net', message: 'Could not refresh' }));
    if (r.ok) { setB(r.data); setErr(''); setNow(Date.now()); } else setErr(r.message || 'Could not refresh');
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = first ? null : setTimeout(() => void refresh(), 0);
    const t = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, REFRESH_MS);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void refresh(); });
    return () => { if (k) clearTimeout(k); clearInterval(t); sub.remove(); };
  }, [refresh, first]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), REFRESH_MS); return () => clearInterval(t); }, []);

  // REQ-1356: one car filter for the whole board: every section and figure follows it
  const everyCar = useMemo(() => [...new Set(b ? [...b.out, ...b.back, ...b.going, ...(b.money ?? []), ...(b.stale ?? [])].map((r) => r.car.id).concat(b.cars.map((c) => c.id)) : [])], [b]);
  const keeps = useCarKeeps(ctx.path, everyCar);
  const kept = useMemo(() => new Set(everyCar.filter((_, i) => keeps(i))), [everyCar, keeps]);

  if (!b) return <Text accessibilityRole="alert" style={[type.body, { padding: space.lg }]}>{err || 'Loading the board...'}</Text>;
  const s = b.summary;
  const by = (rows: Rental[] | undefined) => (rows ?? []).filter((r) => billed(r, bill) && kept.has(r.car.id));
  const money7 = b.money ? by(b.money) : null;
  const out = filterOut(by(b.out), filter);
  const stale = by(b.stale);
  const outAll = by(b.out);
  const unrec = outAll.filter((r) => r.unrecorded).length, dueToday = outAll.filter((r) => r.due === 'today').length, overdue = outAll.filter((r) => r.due === 'overdue').length;
  const moneyCents = (money7 ?? []).reduce((n, r) => n + (r.pay?.next?.cents ?? 0), 0), moneyLate = (money7 ?? []).filter((r) => r.pay?.state === 'overdue').length;
  const href = (n: string) => (base ? `${base}/bookings/${encodeURIComponent(n)}` : null);
  const back = by(b.back), going = by(b.going);
  const backGroups: Array<[string, Rental[]]> = [['Overdue', back.filter((r) => r.due === 'overdue')], ['Today', back.filter((r) => r.due === 'today')], ['Tomorrow', back.filter((r) => r.due === 'tomorrow')]];
  const cars = b.cars.filter((c) => kept.has(c.id)), free = cars.filter((c) => c.state === 'free'), shop = cars.filter((c) => c.state === 'maintenance');
  const full = b.scope === 'full';
  const refreshPaths = base ? [`${base}/bookings`] : [];

  return (
    <View testID="bookings-now">
      <View accessibilityLabel="Now in numbers" style={st.sum}>
        <Tile label="Out now" n={outAll.length} note={unrec ? `${unrec} pickup${unrec === 1 ? '' : 's'} not recorded` : outAll.length ? `${outAll.length === 1 ? 'car' : 'cars'} on rent` : 'none on rent'} />
        <Tile label="Due back today" n={dueToday} note={dueToday ? 'see Coming back' : 'none today'} />
        <Tile label="Overdue" n={overdue} urgent={overdue > 0} note={overdue ? 'not back yet' : 'all on time'} />
        <Tile label="Going out" n={going.length} note="next 72 hours" />
        {money7 ? <Tile label="Payments due" n={money7.length} urgent={moneyLate > 0} note={`${money(moneyCents)} in 7 days${moneyLate ? `, ${moneyLate} overdue` : ''}`} /> : null}
        <Tile label="Free cars" n={free.length} note={shop.length ? `${shop.length} in the shop` : 'ready to rent'} />
      </View>
      <View accessibilityLabel="Bill to" style={{ marginTop: space.md }}>
        <Wrap style={{ alignItems: 'center' }}>
          <Text style={type.label}>Bill to</Text>
          {([['all', 'All'], ['renter', 'Renter'], ['insurer', 'Insurer']] as Array<[BillFilter, string]>).map(([k, l]) => <Chip key={k} label={l} on={bill === k} onPress={() => setBill(k)} testID={`bn-bill-${k}`} />)}
        </Wrap>
      </View>
      <View accessibilityLiveRegion="polite" testID="bn-live" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm }}>
        <View style={[st.dot, err ? { backgroundColor: color.quiet } : null]} />
        <Text style={[type.small, { flexShrink: 1 }]}>{err ? `Not refreshed: ${err}` : `Live, Toronto time. Updated ${when(new Date(now).toISOString(), now).replace('Today ', '')}`}</Text>
      </View>

      <CarFilterBar p={{ refs: everyCar }} ctx={ctx} kids={kids} />
      <View testID="bn-out">
        <Head title="Out now" count={outAll.length} />
        <View accessibilityLabel="Show" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }}>
          {([['all', 'All'], ['late', 'Overdue'], ['today', 'Due today'], ...(full ? [['pay', 'Payment due']] : [])] as Array<[OutFilter, string]>).map(([k, l]) => <Chip key={k} label={l} on={filter === k} onPress={() => setFilter(k)} testID={`bn-filter-${k}`} />)}
        </View>
        {out.length ? out.map((r) => <OutRow key={r.booking_id} r={r} now={now} href={href(r.number)} full={full} mark={full && !!base} refresh={refreshPaths} ctx={ctx} />)
          : <None>{b.out.length ? 'Nothing matches these filters.' : 'No car is out right now.'}</None>}
      </View>

      {stale.length > 0 ? (
        <View testID="bn-stale">
          <Head title="Ended, never closed" count={stale.length} note="Booked, no check-in recorded, and the car has gone out again since. Close records the pickup and the return at the booked times; add the photos later." />
          {newestFirst(stale, 'return_at').map((r) => (
            <Card key={r.booking_id} testID={`bn-stale-${r.number}`}>
              <Time big={day(r.return_at)} small={`${day(r.booked_pickup_at)} to ${day(r.return_at)}`} late={false} />
              <CarLine car={r.car} number={r.number} href={href(r.number)} ctx={ctx} />
              <Who r={r.renter} booking={r.number} ctx={ctx} />
              {full && base ? <Act ops action="booking_close_ended" payload={{ booking: r.booking_id }} label="Close" title={`Close ${r.number}`} testId={`bn-close-${r.number}`}
                refresh={refreshPaths} done="Closed: the pickup and the return are recorded. Fleet has a task for the photos." fields={closeFields} /> : null}
            </Card>))}
        </View>) : null}

      <View testID="bn-back">
        <Head title="Coming back" count={back.length} note="Overdue, today and tomorrow" />
        {back.length ? backGroups.filter(([, rows]) => rows.length).map(([g, rows]) => (
          <View key={g}>
            <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm, color: g === 'Overdue' ? color.red : color.ink }]}>{g}</Text>
            {rows.map((r) => {
              const c = countdown(r.return_at, now);
              return (
                <Card key={r.booking_id} testID={`bn-back-${r.number}`} style={c.late ? st.late : undefined}>
                  <Time big={when(r.return_at, now).replace(/^(Today|Tomorrow) /, '')} small={c.text} late={c.late} />
                  <CarLine car={r.car} number={r.number} href={href(r.number)} ctx={ctx} compact />
                  <Who r={r.renter} booking={r.number} ctx={ctx} />
                  <Tag label={r.return_kind === 'delivery' ? 'We collect' : r.return_kind === 'airport' ? 'Airport' : 'Drop-off'} />
                  {g !== 'Tomorrow' && !r.unrecorded ? <Returned booking={r.booking_id} number={r.number} refresh={refreshPaths} testId={`bn-back-returned-${r.number}`} ctx={ctx} /> : null}
                </Card>);
            })}
          </View>)) : <None>Nothing due back today or tomorrow.</None>}
      </View>

      <View testID="bn-going">
        <Head title="Going out" count={going.length} note="Confirmed pickups, next 72 hours" />
        {going.length ? going.map((r) => {
          const c = countdown(r.booked_pickup_at, now);
          return (
            <Card key={r.booking_id} testID={`bn-going-${r.number}`} style={c.late ? st.late : undefined}>
              <Time big={when(r.booked_pickup_at, now)} small={c.text} late={c.late} />
              <CarLine car={r.car} number={r.number} href={href(r.number)} ctx={ctx} compact />
              <Who r={r.renter} booking={r.number} ctx={ctx} />
              <Tag label={KIND[r.pickup_kind] ?? 'Pickup'} dark={r.pickup_kind === 'delivery'} hint={r.pickup_place ?? undefined} />
              {r.pickup_place ? <Text style={type.small} numberOfLines={2}>{r.pickup_place}</Text> : null}
              {r.ready ? <Readiness r={r} /> : null}
            </Card>);
        }) : <None>No pickups in the next 72 hours.</None>}
      </View>

      {money7 ? (
        <View testID="bn-money">
          <Head title="Money due" count={money7.length} note={<Text><Text style={{ fontFamily: font.semi, color: color.ink }}>{money(moneyCents)}</Text> overdue or due in 7 days</Text>} />
          {money7.length ? money7.map((r) => {
            const pn = nextPay(r.pay, now);
            return (
              <Card key={r.booking_id} testID={`bn-money-${r.number}`} style={pn.tone === 'red' ? st.late : undefined}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm, flexWrap: 'wrap' }}>
                  <Text style={[type.h2, { fontVariant: ['tabular-nums'] }]}>{pn.amount}</Text>
                  <Text style={[type.label, { color: TONE[pn.tone] }]}>{r.pay?.state === 'overdue' ? 'Overdue' : r.pay?.state === 'soon' ? 'Due soon' : 'Upcoming'}</Text>
                </View>
                <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{pn.label}</Text>
                <Text style={type.small}>{pn.sub || planWords(r.pay)}</Text>
                <Who r={r.renter} booking={r.number} ctx={ctx} />
                <CarLine car={r.car} number={r.number} href={href(r.number)} ctx={ctx} compact />
              </Card>);
          }) : <None>Nothing due in the next 7 days, nothing overdue.</None>}
        </View>) : null}

      <View testID="bn-free">
        <Head title="Free now" count={free.length} note={`${shop.length ? `${shop.length} in maintenance or cleaning` : 'Longest idle first'}${s.partner_cars ? `. Partners' cars on request: ${s.partner_cars}` : ''}`} />
        {cars.length ? [...free, ...shop].map((c) => <FreeTile key={c.id} c={c} now={now} base={base} ctx={ctx} />) : <None>{b.cars.length ? 'No free car matches the filter.' : 'Every car is out or booked.'}</None>}
      </View>
    </View>
  );
};

const TONE: Record<'red' | 'dark' | 'ok' | 'quiet', string> = { red: color.redPressed, dark: color.ink, ok: color.ok, quiet: color.muted };

function Tile({ label, n, note, urgent }: { label: string; n: number; note: string; urgent?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${n}. ${urgent ? 'Needs you: ' : ''}${note}`} style={[st.tile, urgent && st.urgent]}>
      <Text style={st.tileK} numberOfLines={2}>{label}</Text>
      <Text style={[st.tileN, n === 0 && { color: '#6E6E73' }, urgent && { color: '#FF453A' }]}>{n}</Text>
      <Text style={[st.tileK, { fontFamily: font.text, fontSize: 12 }, urgent && { color: '#FF6961' }]}>{note}</Text>
    </View>
  );
}
const None = ({ children }: { children: string }) => <Text style={[type.body, { color: color.muted, marginBottom: space.md }]}>{children}</Text>;
function Time({ big, small, late }: { big: string; small: string; late: boolean }) {
  return <View style={{ marginBottom: space.xs }}><Text style={[type.h3, late && { color: color.red }]}>{big}</Text><Text style={[type.small, late && { color: color.red }]}>{small}</Text></View>;
}
function Tag({ label, dark, hint }: { label: string; dark?: boolean; hint?: string }) {
  return <View accessible accessibilityLabel={hint ? `${label}: ${hint}` : label} style={[st.tag, dark && { backgroundColor: color.black }]}><Text style={{ fontFamily: font.semi, fontSize: 12, color: dark ? color.white : color.ink }}>{label}</Text></View>;
}
function CarLine({ car, number, href, compact, ctx }: { car: Car; number: string; href: string | null; compact?: boolean; ctx: ClientCtx }) {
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
function Who({ r, booking, ctx }: { r: Renter | null; booking?: string | null; ctx: ClientCtx }) {
  if (!r) return <Text style={[type.body, { color: color.muted }]}>No renter</Text>;
  return <View style={{ gap: space.xs, marginVertical: space.xs }}><Text style={[type.body, { color: color.ink }]}>{r.name}</Text><Contact phone={r.phone} name={r.name} booking={booking} ctx={ctx} /></View>;
}
function Returned({ booking, number, refresh, testId, ctx }: { booking: string; number: string; refresh: string[]; testId: string; ctx: ClientCtx }) {
  return <Other id="features/handover/ReturnedButton.tsx#ReturnedButton" ctx={ctx} p={{ booking, number, refresh, testId }}
    fallback={<Go label="Returned" href={`${ctx.path.startsWith('/staff') ? '/staff' : '/admin'}/bookings/${encodeURIComponent(number)}`} ctx={ctx} testID={testId} />} />;
}

function Tick({ ok, label, state }: { ok: boolean; label: string; state?: 'wait' | 'later' }) {
  const words = ok ? 'done' : state === 'wait' ? 'scheduled' : state === 'later' ? 'at handover' : 'missing';
  const c = ok ? color.ok : state ? color.warn : color.red;
  return (
    <View accessible accessibilityLabel={`${label}: ${words}`} style={st.tick}>
      <View style={[st.tickDot, { backgroundColor: c }]} />
      <Text style={{ fontFamily: font.medium, fontSize: 13, color: ok ? color.muted : color.ink }}>{label}</Text>
    </View>
  );
}
function Readiness({ r }: { r: Rental }) {
  const x = r.ready!;
  return (
    <View accessibilityLabel={`Ready for ${r.number}`} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.sm }}>
      <Tick ok={x.licence} label="Licence" />
      <Tick ok={x.agreement} label="Signed" />
      {x.paid !== undefined ? <Tick ok={x.paid} label="Paid" /> : null}
      <Tick ok={x.deposit === 'yes'} label="Deposit" state={x.deposit === 'scheduled' ? 'wait' : undefined} />
      <Tick ok={x.photos} label="Photos" state={!x.photos ? 'later' : undefined} />
    </View>
  );
}

const closeFields = [
  { name: 'reason', label: 'What happened', type: 'text' as const, required: true, wide: true, value: 'Ended, never closed: the rental took place' },
  { name: 'deposit_waiver_reason', label: 'Admin: deposit not taken, waive it because', type: 'text' as const, wide: true, hint: 'Only when the deposit is not taken. An Admin only.' },
  { name: 'signature_override_reason', label: 'Admin: no renter signature on the check-in report, because', type: 'text' as const, wide: true, hint: 'An Admin only. Recorded on the booking.' }];
const markFields = (at: string) => [
  { name: 'at', label: 'Picked up at', type: 'datetime' as const, value: at, required: true, hint: 'The booked pickup time. Change it if the car left at another time.' },
  { name: 'odometer_km', label: 'Odometer (km), if known', type: 'number' as const },
  { name: 'fuel_pct', label: 'Fuel or charge (%), if known', type: 'number' as const },
  { name: 'reason', label: 'Why it was not recorded', type: 'text' as const, required: true, wide: true, value: 'Picked up; not recorded at the time' },
  { name: 'deposit_pending_reason', label: 'Deposit not taken yet: the car went owing it, because', type: 'text' as const, wide: true, hint: 'Leave empty when the deposit is taken. The renter is asked for it each morning.' },
  { name: 'deposit_waiver_reason', label: 'Admin: deposit not taken, waive it because', type: 'text' as const, wide: true, hint: 'Only when the deposit is not taken. An Admin only.' },
  { name: 'signature_override_reason', label: 'Admin: no renter signature on the check-in report, because', type: 'text' as const, wide: true, hint: 'An Admin only. Recorded on the booking.' }];

function OutRow({ r, now, href, full, mark, refresh, ctx }: { r: Rental; now: number; href: string | null; full: boolean; mark: boolean; refresh: string[]; ctx: ClientCtx }) {
  const c = countdown(r.return_at, now);
  const pn = nextPay(r.pay, now);
  const dep = depositWords(r.deposit);
  return (
    <Card testID={`bn-out-${r.number}`} style={r.due === 'overdue' ? st.late : r.due === 'today' ? { borderColor: color.ink, borderWidth: 1.5 } : undefined}>
      <CarLine car={r.car} number={r.number} href={href} ctx={ctx} />
      <Who r={r.renter} booking={r.number} ctx={ctx} />
      {r.unrecorded ? (
        <View style={{ gap: space.sm }}>
          <Text testID={`bn-unrecorded-${r.number}`} style={[type.small, st.flag]}>Out (pickup not recorded) since {when(r.booked_pickup_at, now)}</Text>
          {mark ? <Act ops action="handover_record_now" payload={{ booking: r.booking_id, kind: 'pickup' }} label="Mark picked up" variant="primary" title={`Mark ${r.number} picked up`}
            fields={markFields(r.booked_pickup_at)} refresh={refresh} done="Marked picked up. Fleet has a task to add the photos and readings." testId={`bn-mark-${r.number}`} /> : null}
        </View>)
        : <Text style={type.small}>Out {when(r.pickup_at, now)}{r.backdated ? ' · entered after pickup' : ''}</Text>}
      <View style={st.cell}>
        <Text style={st.k}>Due back</Text>
        <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{when(r.return_at, now)}</Text>
        <View style={[st.pill, c.late ? { backgroundColor: color.red } : r.due === 'today' ? { backgroundColor: color.black } : null]}>
          <Text style={{ fontFamily: font.semi, fontSize: 12, color: c.late || r.due === 'today' ? color.white : color.ink }}>{c.late ? `Overdue ${c.text.replace(' late', '')}` : `Due ${c.text}`}</Text>
        </View>
      </View>
      {full ? <View style={st.cell}>
        <Text style={st.k}>Next payment</Text>
        <Text style={type.body}>{pn.amount ? <Text style={{ fontFamily: font.semi, color: color.ink }}>{pn.amount} </Text> : null}<Text style={{ color: TONE[pn.tone], fontFamily: font.medium }}>{pn.label}</Text></Text>
        <Text style={type.small}>{planWords(r.pay)}{pn.sub ? ` · ${pn.sub}` : ''}{r.bill_to && r.bill_to !== 'renter' && r.pay?.plan !== 'insurer' ? ` · ${BILL_WORDS[r.bill_to]}` : ''}</Text>
      </View> : null}
      {full ? <View style={st.cell}><Text style={st.k}>Deposit</Text><Text style={[type.body, !dep.ok && { color: color.red }]}>{dep.text}</Text></View> : null}
      <View style={st.cell}>
        <Text style={st.k}>Out at</Text>
        <Text style={type.body}>{[km(r.km_out), fuel(r.fuel_out) && `fuel ${fuel(r.fuel_out)}`].filter(Boolean).join(' · ') || 'not recorded'}</Text>
        {!r.unrecorded && (r.due === 'overdue' || r.due === 'today') ? <Returned booking={r.booking_id} number={r.number} refresh={refresh} testId={`bn-returned-${r.number}`} ctx={ctx} /> : null}
      </View>
    </Card>
  );
}

function FreeTile({ c, now, base, ctx }: { c: FreeCar; now: number; base: string | null; ctx: ClientCtx }) {
  const shop = c.state === 'maintenance';
  const why = c.why === 'out_of_service' ? 'Out of service' : c.why === 'cleaning' ? 'Cleaning' : c.why === 'repair' ? 'Repair' : c.why === 'service' ? 'Service' : 'In the shop';
  return (
    <Card testID={`bn-car-${c.code ?? c.id}`} style={[{ flexDirection: 'row', gap: space.md }, shop && { backgroundColor: color.field }]}>
      <CarPhoto car={c} size={96} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{c.name}</Text>
        <Text style={type.small}>{[c.code, c.plate].filter(Boolean).join(' · ')}</Text>
        {shop ? <Text style={[type.label, { color: color.ink }]}>{why}{c.until ? ` until ${day(c.until)}` : ''}</Text>
          : <Text style={[type.label, { color: color.ok }]}>{c.idle_days === null ? 'Never rented yet' : c.idle_days === 0 ? 'Back today' : `Idle ${c.idle_days} day${c.idle_days === 1 ? '' : 's'}`}</Text>}
        {c.next ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}><Text style={type.small}>Next out {when(c.next.pickup_at, now)}{base ? ' · ' : ''}</Text>
          {base ? <Go label={c.next.number} href={`${base}/bookings/${encodeURIComponent(c.next.number)}`} ctx={ctx} /> : null}</View> : null}
      </View>
    </Card>
  );
}

const st = StyleSheet.create({
  // REQ-1116 (Abbas Dec 12 20:51Z: look like the website): the site's black panel of tiles (bookings-now.css .bn-sum), two a
  // row, a red top line on a tile that needs you
  sum: { flexDirection: 'row', flexWrap: 'wrap', gap: 1, padding: 1, backgroundColor: color.black, borderRadius: radius.lg, overflow: 'hidden' },
  tile: { flexBasis: '48%', flexGrow: 1, padding: 12, minHeight: 100, backgroundColor: '#1A1A1A', gap: 2 },
  urgent: { borderTopWidth: 3, borderTopColor: color.red, backgroundColor: '#2A1214' },
  tileK: { fontFamily: font.semi, fontSize: 13, color: '#A1A1A6' },
  tileN: { fontFamily: font.display, fontSize: 32, lineHeight: 36, color: color.white, fontVariant: ['tabular-nums'] },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.ok },
  late: { borderColor: color.red, borderWidth: 1.5 },
  tag: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: color.track, marginTop: space.xs },
  tick: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingRight: 8, paddingVertical: 2 },
  tickDot: { width: 7, height: 7, borderRadius: 4 },
  cell: { marginTop: space.sm, gap: 2 },
  k: { fontFamily: font.semi, fontSize: 12, color: color.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: color.track },
  flag: { color: color.redPressed, fontFamily: font.semi }
});
