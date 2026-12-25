import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { CarPic, PhonePill } from '../../../../../../web/src/features/phone/Phone.tsx';
import type { WorkRow } from '../../../../../../web/src/features/phone/Work.tsx';
import { color, font, space, textSize, type } from '@/theme';
import { IconFacts } from '@/ui/book/facts';
import { Icon, type IconName } from '@/ui/icons';
import { Button, Chip, Wrap } from '@/ui/kit';
import { useWindow } from '@/ui/layout';
import { GAP, Nothing, RAISED, SectionHead } from '@/ui/look';
import { rowLook } from '@/ui/screen/place';
import { usePortalAct } from '@/api/portal';
import { Act } from '../common/act';
import { PhoneWork } from '../phone/work';
import type { ClientComp, ClientCtx } from '../types';
import { Contact, Go, Other, usePhotoUrl } from './parts';
import {
  BILL_WORDS, KIND, billed, countdown, day, depositWords, filterOut, fuel, km, money, nextPay, photoPath, planWords, when,
  type BillFilter, type Board, type Car, type FreeCar, type OutFilter, type Rental
} from './pure/now-model';

// Bookings > Now (web/src/features/bookings-now/BookingsNow.tsx). REQ-1323: the website's five lists one at a time: a strip
// of counts (out, coming back, going out, money due, free) picks the list under it, and each rental is one row with its
// car on the stage, who has it, when it is due and what is wrong; the readings, the plan and the deposit open under
// "Details". Fresh data every 30 seconds while the app is open (the website's route, through trips.bookingsNow); the
// countdowns move every 30 seconds. Toronto time.
const REFRESH_MS = 30_000;
type P = { initial: Board | null; at: number; src: string; base: string | null; pics?: Record<string, CarPic> };
type View_ = 'out' | 'back' | 'going' | 'money' | 'free';
type RowOf = { act?: ReactNode; more?: ReactNode; pills: PhonePill[]; note?: string | null; testId: string; urgent?: boolean };

export const BookingsNow: ClientComp<P> = ({ p, ctx }) => {
  const { initial: first, at, src, base, pics = {} } = p;
  const act = usePortalAct();
  const [b, setB] = useState<Board | null>(first);
  const [now, setNow] = useState(at);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<OutFilter>('all');
  const [bill, setBill] = useState<BillFilter>('all');
  const [view, setView] = useState<View_>('out');
  const [sift, setSift] = useState(false);
  const photo = usePhotoUrl();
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

  if (!b) return <Text accessibilityRole="alert" style={[type.body, { padding: space.lg }]}>{err || 'Loading the board...'}</Text>;
  const s = b.summary;
  const by = (rows: Rental[] | undefined) => (rows ?? []).filter((r) => billed(r, bill));
  const money7 = b.money ? by(b.money) : null;
  const out = filterOut(by(b.out), filter);
  const stale = by(b.stale);
  const outAll = by(b.out);
  const unrec = outAll.filter((r) => r.unrecorded).length, dueToday = outAll.filter((r) => r.due === 'today').length, overdue = outAll.filter((r) => r.due === 'overdue').length;
  const moneyCents = (money7 ?? []).reduce((n, r) => n + (r.pay?.next?.cents ?? 0), 0), moneyLate = (money7 ?? []).filter((r) => r.pay?.state === 'overdue').length;
  const href = (n: string) => (base ? `${base}/bookings/${encodeURIComponent(n)}` : null);
  const back = by(b.back), going = by(b.going);
  const unrecorded = unrec ? `${unrec} pickup${unrec === 1 ? '' : 's'} not recorded` : null;
  const backGroups: Array<[string, Rental[]]> = [['Overdue', back.filter((r) => r.due === 'overdue')], ['Today', back.filter((r) => r.due === 'today')], ['Tomorrow', back.filter((r) => r.due === 'tomorrow')]];
  const free = b.cars.filter((c) => c.state === 'free'), shop = b.cars.filter((c) => c.state === 'maintenance');
  const full = b.scope === 'full';
  const refreshPaths = base ? [`${base}/bookings`] : [];

  const picFor = (car: Car): CarPic | null => {
    const path = photoPath(car.photo, 400);
    return pics[car.id] ?? (path ? { cut: null, photo: photo(path) } : null);
  };
  const row = (r: Rental, x: RowOf): WorkRow => ({ id: r.booking_id, title: r.car.name, sub: [r.renter?.name ?? 'No renter', r.number].join(' \u00b7 '), note: x.note, href: href(r.number), pic: picFor(r.car), pills: x.pills, urgent: x.urgent, testId: x.testId,
    act: <RowFoot more={x.more} r={r} ctx={ctx}>{x.act}</RowFoot> });
  const payPill = (r: Rental): PhonePill[] => {
    const pn = nextPay(r.pay, now);
    return full && r.pay && pn.amount && (r.pay.state === 'overdue' || r.pay.state === 'soon') ? [{ label: r.pay.state === 'overdue' ? `${pn.amount} overdue` : `${pn.amount} due ${pn.label.replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())}`, tone: r.pay.state === 'overdue' ? 'red' : 'grey' }] : [];
  };
  const duePill = (r: Rental): PhonePill => { const c = countdown(r.return_at, now); return { label: c.late ? `Overdue ${c.text.replace(' late', '')}` : `Due ${c.text}`, tone: c.late ? 'red' : r.due === 'today' ? 'ink' : 'grey' }; };
  const facts = (r: Rental) => {
    const pn = nextPay(r.pay, now), dep = depositWords(r.deposit), seenOut = [km(r.km_out), fuel(r.fuel_out) && `fuel ${fuel(r.fuel_out)}`].filter(Boolean).join(', ');
    return <IconFacts facts={[
      { icon: 'key', label: r.unrecorded ? 'Booked pickup' : r.backdated ? 'Out, entered after pickup' : 'Out', value: when(r.unrecorded ? r.booked_pickup_at : r.pickup_at, now) },
      { icon: 'calendar', label: 'Due back', value: when(r.return_at, now) },
      ...(full ? [{ icon: 'wallet', label: `Next payment${pn.sub ? `, ${pn.sub.toLowerCase()}` : ''}`, value: [pn.amount, pn.label].filter(Boolean).join(' ') || 'None' },
        { icon: 'file', label: r.bill_to && r.bill_to !== 'renter' && r.pay?.plan !== 'insurer' ? `Plan, ${BILL_WORDS[r.bill_to]}` : 'Plan', value: planWords(r.pay) || 'None' }, { icon: 'shield', label: 'Deposit', value: dep.text }] : []),
      { icon: 'speed', label: 'Out at', value: seenOut || 'not recorded' },
      ...(r.car.code || r.car.plate ? [{ icon: 'car', label: 'Car', value: [r.car.code, r.car.plate].filter(Boolean).join(', ') }] : [])]} />;
  };

  const tabs: Array<{ k: View_; icon: IconName; n: number; label: string; note: string; urgent?: boolean }> = [
    { k: 'out', icon: 'key', n: outAll.length, label: 'Out now', note: unrecorded ?? 'on rent', urgent: unrec > 0 },
    { k: 'back', icon: 'swap', n: back.length, label: 'Back soon', note: `${dueToday} due back today, ${overdue} overdue`, urgent: overdue > 0 },
    { k: 'going', icon: 'calendar', n: going.length, label: 'Going out', note: 'next 72 hours' },
    ...(money7 ? [{ k: 'money' as const, icon: 'wallet' as const, n: money7.length, label: 'Payments', note: `${money(moneyCents)} in 7 days${moneyLate ? `, ${moneyLate} overdue` : ''}`, urgent: moneyLate > 0 }] : []),
    { k: 'free', icon: 'car', n: s.free, label: 'Free cars', note: s.maintenance ? `${s.maintenance} in the shop` : 'ready to rent' }];
  const list = (rows: WorkRow[], icon: IconName, none: string) => <PhoneWork ctx={ctx} p={{ rows, empty: { icon, title: none } }} />;
  const filtered = filter !== 'all' || bill !== 'all';

  return (
    <View testID="bookings-now" style={{ gap: GAP }}>
      <Counts tabs={tabs} at={view} pick={setView} />
      {err ? <Text accessibilityLiveRegion="polite" testID="bn-live" style={[type.small, { color: color.redPressed }]}>Not refreshed: {err}</Text> : null}

      {view === 'out' ? (
        <View testID="bn-out">
          <SectionHead title="Out now" count={out.length} action={filtered ? 'Filtered' : 'Filter'} actionID="bn-sift" onAction={() => setSift(!sift)} style={{ marginTop: 4 }} />
          {sift ? <View style={[RAISED, { padding: 12, gap: 10, marginBottom: GAP }]}>
            <View accessibilityLabel="Show"><Wrap>{([['all', 'All'], ['late', 'Overdue'], ['today', 'Due today'], ...(full ? [['pay', 'Payment due']] : [])] as Array<[OutFilter, string]>).map(([k, l]) => <Chip key={k} label={l} on={filter === k} onPress={() => setFilter(k)} testID={`bn-filter-${k}`} />)}</Wrap></View>
            <View accessibilityLabel="Bill to" style={{ gap: 6 }}><Text style={type.label}>Bill to</Text>
              <Wrap>{([['all', 'All'], ['renter', 'Renter'], ['insurer', 'Insurer']] as Array<[BillFilter, string]>).map(([k, l]) => <Chip key={k} label={l} on={bill === k} onPress={() => setBill(k)} testID={`bn-bill-${k}`} />)}</Wrap></View>
          </View> : null}
          {list(out.map((r) => row(r, { testId: `bn-out-${r.number}`, urgent: r.due === 'overdue',
            pills: [...(r.unrecorded ? [{ label: 'Pickup not recorded', tone: 'red' as const }] : []), duePill(r), ...payPill(r), ...(full && !depositWords(r.deposit).ok ? [{ label: `Deposit ${depositWords(r.deposit).text}`, tone: 'warn' as const }] : [])],
            more: <>{facts(r)}{r.unrecorded ? <Text testID={`bn-unrecorded-${r.number}`} style={[type.small, { color: color.redPressed }]}>Out (pickup not recorded) since {when(r.booked_pickup_at, now)}</Text> : null}</>,
            act: r.unrecorded ? (full && base ? <Act ops action="handover_record_now" payload={{ booking: r.booking_id, kind: 'pickup' }} label="Mark picked up" variant="primary" title={`Mark ${r.number} picked up`}
              fields={markFields(r.booked_pickup_at)} refresh={refreshPaths} done="Marked picked up. Fleet has a task to add the photos and readings." testId={`bn-mark-${r.number}`} /> : null)
              : r.due === 'overdue' || r.due === 'today' ? <Returned booking={r.booking_id} number={r.number} refresh={refreshPaths} testId={`bn-returned-${r.number}`} ctx={ctx} /> : null })),
          'key', b.out.length ? 'Nothing matches these filters.' : 'No car is out right now.')}
          {stale.length > 0 ? (
            <View testID="bn-stale" style={{ marginTop: GAP }}>
              <SectionHead title="Ended, never closed" count={stale.length} style={{ marginBottom: 4 }} />
              <Text style={[type.small, { marginBottom: 10 }]}>The car has gone out again since. Close records the pickup and the return at the booked times.</Text>
              {list(stale.map((r) => row(r, { testId: `bn-stale-${r.number}`, pills: [], note: `${day(r.booked_pickup_at)} to ${day(r.return_at)}`,
                act: full && base ? <Act ops action="booking_close_ended" payload={{ booking: r.booking_id }} label="Close" title={`Close ${r.number}`} testId={`bn-close-${r.number}`}
                  refresh={refreshPaths} done="Closed: the pickup and the return are recorded. Fleet has a task for the photos." fields={closeFields} /> : null })), 'check', '')}
            </View>) : null}
        </View>) : null}

      {view === 'back' ? (
        <View testID="bn-back">
          {back.length ? backGroups.filter(([, rows]) => rows.length).map(([g, rows]) => (
            <View key={g}>
              <SectionHead title={g} count={rows.length} style={{ marginTop: 4 }} />
              {list(rows.map((r) => row(r, { testId: `bn-back-${r.number}`, urgent: g === 'Overdue', note: `${when(r.return_at, now)}, ${r.return_kind === 'delivery' ? 'we collect' : r.return_kind === 'airport' ? 'airport' : 'drop-off'}`, pills: [duePill(r)], more: facts(r),
                act: g !== 'Tomorrow' && !r.unrecorded ? <Returned booking={r.booking_id} number={r.number} refresh={refreshPaths} testId={`bn-back-returned-${r.number}`} ctx={ctx} /> : null })), 'swap', '')}
            </View>)) : <View style={RAISED}><Nothing icon="swap" title="Nothing due back today or tomorrow." /></View>}
        </View>) : null}

      {view === 'going' ? (
        <View testID="bn-going">
          <SectionHead title="Next 72 hours" count={going.length} style={{ marginTop: 4 }} />
          {list(going.map((r) => {
            const c = countdown(r.booked_pickup_at, now);
            return row(r, { testId: `bn-going-${r.number}`, urgent: c.late, note: [when(r.booked_pickup_at, now), r.pickup_place].filter(Boolean).join('\n'), pills: [{ label: c.late ? c.text : `Out ${c.text}`, tone: c.late ? 'red' : 'ink' }, { label: KIND[r.pickup_kind] ?? 'Pickup' }],
              more: r.ready ? <Readiness r={r} /> : null });
          }), 'calendar', 'No pickups in the next 72 hours.')}
        </View>) : null}

      {view === 'money' && money7 ? (
        <View testID="bn-money">
          <SectionHead title={`${money(moneyCents)} due`} style={{ marginTop: 4, marginBottom: 2 }} />
          <Text style={[type.small, { marginBottom: 10 }]}>Overdue or due in 7 days</Text>
          {list(money7.map((r) => {
            const pn = nextPay(r.pay, now), late = r.pay?.state === 'overdue';
            return { ...row(r, { testId: `bn-money-${r.number}`, urgent: late, pills: [{ label: late ? pn.label : r.pay?.state === 'soon' ? 'Due soon' : 'Upcoming', tone: late ? 'red' : r.pay?.state === 'soon' ? 'ink' : 'grey' }], note: [late ? null : pn.label, pn.sub || planWords(r.pay)].filter(Boolean).join(', ') }), right: pn.amount };
          }), 'wallet', 'Nothing due in the next 7 days, nothing overdue.')}
        </View>) : null}

      {view === 'free' ? (
        <View testID="bn-free">
          <SectionHead title="Free now" count={free.length} style={{ marginTop: 4, marginBottom: s.partner_cars ? 2 : 10 }} />
          {s.partner_cars ? <Text style={[type.small, { marginBottom: 10 }]}>Partners' cars on request: {s.partner_cars}</Text> : null}
          {list([...free, ...shop].map((c) => freeRow(c, now, base, picFor(c), ctx)), 'car', 'Every car is out or booked.')}
        </View>) : null}

      {err ? null : <View accessibilityLiveRegion="polite" testID="bn-live" style={st.live}><View style={st.dot} /><Text style={st.liveT}>Live, Toronto time. Updated {when(new Date(now).toISOString(), now).replace('Today ', '')}</Text></View>}
    </View>
  );
};

const SHORT: Record<View_, string> = { out: 'Out', back: 'Back', going: 'Going', money: 'Money', free: 'Free' };
/** The counts, each a button for its list: the number and one word, the chosen one black. Large words scroll sideways. */
function Counts({ tabs, at, pick }: { tabs: Array<{ k: View_; icon: IconName; n: number; label: string; note: string; urgent?: boolean }>; at: View_; pick: (v: View_) => void }) {
  const { fontScale, width } = useWindow();
  const wide = width >= 640, tight = !wide && (fontScale > 1.05 || width < 390);
  const tiles = tabs.map((t) => {
    const on = t.k === at;
    return (
      <Pressable key={t.k} testID={`bn-tab-${t.k}`} onPress={() => pick(t.k)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={`${t.label}: ${t.n}. ${t.urgent ? 'Needs you: ' : ''}${t.note}`}
        style={({ pressed }) => [RAISED, st.count, tight ? { minWidth: 84 * Math.max(1, fontScale) } : { flex: 1 }, on && { backgroundColor: color.black }, pressed && !on && { backgroundColor: color.field }]}>
        <Icon name={t.icon} size={20} tint={on ? color.white : t.urgent ? color.red : color.groupedText} />
        <Text style={[st.countN, { color: on ? color.white : t.n ? color.ink : color.quiet }]}>{t.n}</Text>
        <Text style={[st.countL, on && { color: color.onDarkStrong }]}>{SHORT[t.k]}</Text>
        {t.urgent ? <View style={st.mark} /> : null}
      </Pressable>);
  });
  return <View accessibilityLabel="Now in numbers" accessibilityRole="tablist">{tight ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.lg }} contentContainerStyle={{ gap: 8, paddingHorizontal: space.lg, paddingBottom: 14 }}>{tiles}</ScrollView> : <View style={{ flexDirection: 'row', gap: 8 }}>{tiles}</View>}</View>;
}

/** Under a row: its one action, Call and Text, and Details, which opens the rest in place. */
function RowFoot({ r, more, ctx, children }: { r: Rental; more?: ReactNode; ctx: ClientCtx; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flex: 1, minWidth: '100%', gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        {children}
        {more ? <Button {...rowLook('row', false)} label={open ? 'Less' : 'Details'} hint={`${open ? 'Close' : 'Open'} the details of ${r.number}`} onPress={() => setOpen(!open)} testID={`bn-more-${r.number}`} /> : null}
        <View style={{ flex: 1 }} />
        {r.renter ? <Contact phone={r.renter.phone} name={r.renter.name} booking={r.number} ctx={ctx} /> : null}
      </View>
      {open ? more : null}
    </View>
  );
}
function Returned({ booking, number, refresh, testId, ctx }: { booking: string; number: string; refresh: string[]; testId: string; ctx: ClientCtx }) {
  return <Other id="features/handover/ReturnedButton.tsx#ReturnedButton" ctx={ctx} p={{ booking, number, refresh, testId }}
    fallback={<Go label="Returned" href={`${ctx.path.startsWith('/staff') ? '/staff' : '/admin'}/bookings/${encodeURIComponent(number)}`} ctx={ctx} testID={testId} />} />;
}

function Readiness({ r }: { r: Rental }) {
  const x = r.ready!;
  const ticks: Array<[string, boolean, 'wait' | 'later' | undefined]> = [['Licence', x.licence, undefined], ['Signed', x.agreement, undefined], ...(x.paid !== undefined ? [['Paid', x.paid, undefined] as [string, boolean, undefined]] : []),
    ['Deposit', x.deposit === 'yes', x.deposit === 'scheduled' ? 'wait' : undefined], ['Photos', x.photos, x.photos ? undefined : 'later']];
  return (
    <View accessibilityLabel={`Ready for ${r.number}`}>
      {ticks.map(([label, ok, state], i) => {
        const words = ok ? 'done' : state === 'wait' ? 'scheduled' : state === 'later' ? 'at handover' : 'missing';
        const tint = ok ? color.ok : state ? color.warn : color.red;
        return (
          <View key={label} accessible accessibilityLabel={`${label}: ${words}`} style={[st.tick, i > 0 && st.hair]}>
            <Icon name={ok ? 'check' : state ? 'clock' : 'alert'} size={20} tint={tint} />
            <Text style={st.tickT}>{label}</Text><Text style={[type.small, { color: ok ? color.groupedText : tint }]}>{words}</Text>
          </View>);
      })}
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

function freeRow(c: FreeCar, now: number, base: string | null, pic: CarPic | null, ctx: ClientCtx): WorkRow {
  const shop = c.state === 'maintenance';
  const why = c.why === 'out_of_service' ? 'Out of service' : c.why === 'cleaning' ? 'Cleaning' : c.why === 'repair' ? 'Repair' : c.why === 'service' ? 'Service' : 'In the shop';
  return { id: c.id, title: c.name, sub: [c.code, c.plate].filter(Boolean).join(' \u00b7 ') || null, pic, testId: `bn-car-${c.code ?? c.id}`, note: c.next ? `Next out ${when(c.next.pickup_at, now)}` : null,
    pills: [shop ? { label: `${why}${c.until ? ` until ${day(c.until)}` : ''}`, tone: 'warn' } : { label: c.idle_days === null ? 'Never rented yet' : c.idle_days === 0 ? 'Back today' : `Idle ${c.idle_days} day${c.idle_days === 1 ? '' : 's'}`, tone: 'ok' }],
    act: c.next && base ? <Go label={c.next.number} href={`${base}/bookings/${encodeURIComponent(c.next.number)}`} ctx={ctx} /> : undefined };
}

const st = StyleSheet.create({
  count: { paddingVertical: 12, paddingHorizontal: 6, alignItems: 'center', gap: 2 },
  countN: { fontFamily: font.displayHeavy, fontSize: textSize.figure, lineHeight: 29, letterSpacing: -0.4, fontVariant: ['tabular-nums'], marginTop: 4 },
  countL: { fontFamily: font.semi, fontSize: 12, lineHeight: 16, color: color.groupedText, textAlign: 'center' },
  mark: { position: 'absolute', top: 10, right: 10, width: 8, height: 8, borderRadius: 4, backgroundColor: color.red },
  live: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingTop: 4 },
  liveT: { fontFamily: font.text, fontSize: 13, lineHeight: 18, color: color.groupedText, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: color.ok },
  tick: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  tickT: { fontFamily: font.semi, fontSize: textSize.sub, lineHeight: 20, color: color.ink, flex: 1 },
  hair: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hair }
});
