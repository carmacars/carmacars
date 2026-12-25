import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { COLOR } from '@/shared';
import { TOUCH, color, font, radius, space, textSize, type } from '@/theme';
import { Button, Field, Notice, Pair, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { usePortalAct } from '@/api/portal';
import { getFlag, setFlag } from '@/native';
import type { ClientComp, ClientCtx } from '../types';
import { CarPhoto, DateTime, Pick, Sheet, Toggle } from './parts';
import { BAR, lane, rowHeight, stack, topOf } from './pure/calendar-stack';
import { availability, barLabel, busyKind, holdEnds, holding, holdWords, OWNER_TRIP, takes, VIEWS } from './pure/calendar-label';
import { AVAIL_FILTERS, GROUPS, GROUP_H, JOB_H, NO_FILTER, chipWords, filterCount, groupCars, isCleaningJob, jobLabel, jobRows, jobsOf, options, passes, rowsOf, topsOf,
  type AvailFilter, type FleetFilter, type GroupBy, type JobEntry } from './pure/calendar-fleet';
import { agreementWhen as when, instantOfTorontoInput as fromLocalInput, money, torontoInputOf as toLocalInput } from './pure/format';
import { when as nowWords, type Car } from './pure/now-model';
import { CarPick } from '../common/car-pick';
import { FoldCard, RAISED } from '@/ui/look';
import { Icon, type IconName } from '@/ui/icons';
import { useWindow } from '@/ui/layout';

// The fleet calendar (web/src/features/admin/MasterCalendar.tsx and CalendarSidePanel.tsx, CalendarFleetBar.tsx): cars
// down, days across, a grid that scrolls sideways with the car column kept. Bookings are bars by status, blocks hatched,
// Turo trips teal, the end-of-trip jobs as chips under the bars. Press and hold a booking, then drag it to move it (up or
// down to another car) or drag its right edge to resize; VoiceOver and TalkBack get the website's keyboard moves as
// actions (30 minutes each). The database previews the change (calendar_preview) and applies it on confirm (calendar_apply).
export interface Entry { type: string; id: string; booking_id: string | null; booking_number: string | null; booking_type: string | null; status: string | null; state: string | null;
  starts_at: string; ends_at: string | null; blocks: boolean | null; blocking: boolean | null; bill_to: string | null; provisional: boolean | null; insurer: string | null;
  renter: string | null; reason: string | null; note: string | null; assignee: string | null; detail: string | null; placeholder?: boolean; clash?: string[]; hold_until?: string | null;
  returned_at?: string | null; cleaned_at?: string | null; for_booking?: string | null; done_at?: string | null; job?: string | null }
export interface Veh { id: string; label: string; plate: string | null; fleet_number: string | null; status: string; class: string | null; owner: string | null; mode: string | null; supply_type?: string | null; entries: Entry[] }
export interface CalData { from: string; to: string; now: string; vehicles: Veh[] }
type Preview = { action: string; refusal: string | null; renter_must_approve: boolean; offer_must_be_resent: boolean; available: boolean; difference_cents: number | null;
  old: { pickup_at: string; return_at: string; total_cents: number; vehicle_id: string }; new: { pickup_at: string; return_at: string; total_cents: number; vehicle_id: string } | null; conflicts: unknown[] };
type Move = { entry: Entry; vehicle: string; start: number; end: number };
type Sel = { entry?: Entry; job?: JobEntry; vehicle?: Veh; at?: number };
type P = { initial: CalData; vehicleId?: string; defaultView?: string; vehicleLinks?: boolean; cars?: Record<string, Car>; initialAgenda?: boolean };

const DAY = 86_400_000;
const SNAP = 30 * 60_000;
const DRAGGABLE = ['requested', 'offered', 'pending_payment', 'confirmed', 'on_rent'];
const NAME_W = 164; // REQ-1039: a car name in two lines and its code in one, never cut with "..."
const NAME_MIN_H = 84; // the name cell (photo, name, code, availability, its window) fits a quiet car's row
const HEAD_H = 52;
const snap = (ms: number) => Math.round(ms / SNAP) * SNAP;
const torontoMidnight = (d: Date) => { const s = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); return new Date(`${s}T00:00:00`); };
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayHead = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(iso));
const hm = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)).replace(/\s?a\.m\./, ' am').replace(/\s?p\.m\./, ' pm');
const WORDS: Record<string, string> = { requested: 'Request', offered: 'Offer', pending_payment: 'Booked, payment due', confirmed: 'Booked', on_rent: 'Out', returned: 'Returned', closed: 'Closed' };
const kindOf = (e: Entry) => isCleaningJob(e) ? 'Post-trip cleaning' : e.type === 'booking' ? (e.placeholder ? 'Placeholder' : WORDS[e.status ?? ''] ?? (e.status ?? '').replace(/_/g, ' ')) : e.type === 'block' ? 'Block' : e.type === 'turo_trip' ? 'Turo' : e.type.replace(/_/g, ' ');
const text = (e: Entry) => e.type === 'block' ? `${(e.reason ?? '').replace(/_/g, ' ')}${e.note ? `: ${e.note}` : ''}`
  : e.type === 'booking' && e.booking_type === 'owner' ? `${OWNER_TRIP}${e.booking_number ? ` ${e.booking_number}` : ''}`
  : e.type === 'booking' ? `${e.renter?.split(' ').pop() ?? ''} ${e.status === 'requested' ? 'request' : e.status === 'offered' ? 'offer' : e.status === 'pending_payment' ? 'booked, payment due' : e.booking_number ?? ''}${e.placeholder ? ' placeholder' : e.blocks === false ? ' not blocking' : ''}${e.insurer ? ' insurer' : ''}`
  : e.type === 'turo_trip' ? 'Turo' : e.detail ?? e.type.replace(/_/g, ' ');

// The bar colours of web/src/features/admin/master-calendar.css (--cal-*): the site's tokens, and its own calendar tints.
const C = COLOR;
const CAL = {
  line: C['grey-200'], weekend: C['grey-50'],
  busy: { out: '#F9D9DB', booked: '#E4E4E4', maint: '#D9E7F6', block: '#ECE6D8', turo: '#D5ECE8' },
  freeBg: '#E3F5E8', freeFg: '#0B5D27', offerBg: '#FFF1C7', offerFg: '#4A3300', offerBd: color.warnLine,
  maintBg: '#E3EEFA', maintFg: '#1D3F66', maintBd: '#2F5F93', turo: '#0F7B6C', checkoutBg: '#FDECEE', checkoutFg: '#8A1420'
} as const;
/** A bar's fill, edge and text (master-calendar.css .mcal__item.is-*). */
function look(e: Entry, now: number): { box: ViewStyle; fg: string } {
  if (e.type === 'block') return ['service', 'repair', 'cleaning'].includes(e.reason ?? '') ? { box: { backgroundColor: CAL.maintBg, borderColor: CAL.maintBd }, fg: CAL.maintFg }
    : { box: { backgroundColor: C['grey-100'], borderColor: C['grey-500'], borderStyle: 'dashed' }, fg: C['grey-800'] };
  if (e.type === 'turo_trip') return { box: { backgroundColor: CAL.turo, borderColor: CAL.turo }, fg: C.white };
  if (e.type === 'vehicle_move') return { box: { backgroundColor: C['grey-600'], borderColor: C['grey-600'] }, fg: C.white };
  let box: ViewStyle; let fg: string;
  switch (e.status) {
    case 'on_rent': box = { backgroundColor: C['red-600'], borderColor: C['red-600'] }; fg = C.white; break;
    case 'confirmed': box = { backgroundColor: C['grey-950'], borderColor: C['grey-950'] }; fg = C.white; break;
    case 'returned': box = { backgroundColor: C['grey-600'], borderColor: C['grey-600'] }; fg = C.white; break;
    case 'closed': box = { backgroundColor: C['grey-100'], borderColor: C['grey-300'] }; fg = C['grey-700']; break;
    case 'requested': box = { backgroundColor: C['grey-100'], borderColor: C['grey-600'], borderStyle: 'dashed' }; fg = C['grey-950']; break;
    default: box = { backgroundColor: CAL.offerBg, borderColor: CAL.offerBd, ...(e.status === 'pending_payment' ? { borderLeftWidth: 4 } : null) }; fg = CAL.offerFg;
  }
  if (e.placeholder) { box = { backgroundColor: C.white, borderColor: C['grey-500'], borderStyle: 'dashed' }; fg = C['grey-700']; }
  else if (['confirmed', 'on_rent'].includes(e.status ?? '') && e.blocks === false) { box = { backgroundColor: C.white, borderWidth: 2, borderColor: e.status === 'on_rent' ? C['red-600'] : C['grey-950'] }; fg = e.status === 'on_rent' ? C['red-700'] : C['grey-950']; }
  if (e.clash?.length) box = { ...box, outlineColor: C['red-600'], outlineWidth: 2, outlineStyle: 'solid' } as ViewStyle;
  if (e.status === 'on_rent' && e.ends_at && new Date(e.ends_at).getTime() < now) box = { ...box, borderRightWidth: 4, borderRightColor: C['red-700'] };
  if (holdEnds(e) !== null && !holding(e, now)) box = { ...box, opacity: 0.5, borderStyle: 'dashed' };
  return { box, fg };
}
const jobLook = (kind: string, done: boolean): { box: ViewStyle; fg: string } => {
  const m = kind === 'checkout' ? { bg: CAL.checkoutBg, fg: CAL.checkoutFg } : kind === 'cleaning' ? { bg: CAL.maintBg, fg: CAL.maintFg } : kind === 'pickup' ? { bg: CAL.freeBg, fg: CAL.freeFg } : { bg: C.white, fg: C['grey-950'] };
  return { box: { backgroundColor: done ? C.white : m.bg, borderColor: m.fg, borderStyle: done ? 'dashed' : 'solid' }, fg: m.fg };
};
const AVAIL_LOOK: Record<string, { bg: string; fg: string }> = { free: { bg: CAL.freeBg, fg: CAL.freeFg }, out: { bg: C['red-50'], fg: C['red-700'] }, busy: { bg: C['grey-100'], fg: C['grey-700'] }, off: { bg: C['grey-100'], fg: C['grey-700'] } };
const haptic = () => { if (Platform.OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined); };

export const MasterCalendar: ClientComp<P> = ({ p, ctx }) => {
  const { initial, vehicleId, defaultView = 'two', vehicleLinks = true, cars = {}, initialAgenda = false } = p;
  const act = usePortalAct();
  const doorBase = ctx.path.startsWith('/staff') ? '/staff' : '/admin';
  const sp = new URLSearchParams(ctx.path.split('?')[1] ?? '');
  const [data, setData] = useState(initial);
  const [view, setView] = useState(sp.get('view') ?? defaultView);
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [onlyNonBlocking, setOnlyNonBlocking] = useState(sp.get('nb') === '1');
  const [onlyInsurer, setOnlyInsurer] = useState(sp.get('ins') === '1');
  const [onlyFree, setOnlyFree] = useState(sp.get('free') === '1');
  const [supply, setSupply] = useState(sp.get('supply') ?? '');
  const [filter, setFilter] = useState<FleetFilter>(() => ({ status: sp.get('status') ?? '', cls: sp.get('class') ?? '', owner: sp.get('owner') ?? '', avail: (sp.get('avail') ?? '') as AvailFilter }));
  const [groupBy, setGroupByState] = useState<GroupBy>((sp.get('group') as GroupBy | null) ?? 'none');
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const [agenda, setAgenda] = useState(initialAgenda);
  const [sel, setSel] = useState<Sel | null>(null);
  const [move, setMove] = useState<Move | null>(null);
  const [confirm, setConfirm] = useState<{ move: Move; preview: Preview | null; error?: string } | null>(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const { fontScale, width } = useWindow();
  const nameH = Math.round(NAME_MIN_H * Math.min(1.5, Math.max(1, fontScale))); // the name cell grows with the words
  const moveRef = useRef(move); moveRef.current = move;
  const { days, dw } = VIEWS[view] ?? VIEWS.two!;
  const from = new Date(data.from).getTime();
  const now = new Date(data.now).getTime();
  const pxPerMs = dw / DAY;

  // the grouping chosen last time, and the groups left folded (this phone only; the link's ?group= wins)
  useEffect(() => {
    void getFlag('cal-fleet').then((raw) => {
      try {
        const k = JSON.parse(raw ?? 'null') as { by?: GroupBy; folded?: string[] } | null;
        if (!k) return;
        if (k.by && !sp.get('group')) setGroupByState(k.by);
        if (Array.isArray(k.folded)) setFolded(new Set(k.folded));
      } catch { /* nothing kept */ }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = (by: GroupBy, f: ReadonlySet<string>) => void setFlag('cal-fleet', JSON.stringify({ by, folded: [...f] }));
  const setGroupBy = (by: GroupBy) => { const f = new Set<string>(); setGroupByState(by); setFolded(f); keep(by, f); };
  const fold = (key: string) => setFolded((old) => { const f = new Set(old); if (f.has(key)) f.delete(key); else f.add(key); keep(groupBy, f); return f; });

  const load = async (startAt: Date, v = view) => {
    const f = torontoMidnight(startAt); const t = new Date(f.getTime() + (VIEWS[v] ?? VIEWS.two!).days * DAY);
    setPending(true);
    const r = await act<CalData>('preview', 'calendar', { from: f.toISOString(), to: t.toISOString(), vehicle: vehicleId ?? '' });
    setPending(false);
    if (r.ok) { setData(r.data); setProblem(null); } else setProblem(r.message);
  };
  const shift = (n: number) => void load(new Date(from + n * DAY));

  const dayList = useMemo(() => Array.from({ length: days }, (_, i) => { const d = new Date(from); d.setDate(d.getDate() + i); return d; }), [from, days]);
  const todayStart = torontoMidnight(new Date(now)).getTime();
  const avail = useMemo(() => {
    const ranges = dayList.map((d) => { const e = new Date(d); e.setDate(e.getDate() + 1); return [d.getTime(), e.getTime()] as [number, number]; });
    return new Map(data.vehicles.map((v) => [v.id, availability(v, now, ranges, todayStart)]));
  }, [data, dayList, now, todayStart]);
  const matching = useMemo(() => data.vehicles.filter((v) => {
    const s = q.trim().toLowerCase();
    const hit = !s || [v.label, v.plate, v.fleet_number].some((x) => x?.toLowerCase().includes(s)) || v.entries.some((e) => [e.booking_number, e.renter].some((x) => x?.toLowerCase().includes(s)));
    const nb = !onlyNonBlocking || v.entries.some((e) => e.type === 'booking' && e.blocks === false);
    const ins = !onlyInsurer || v.entries.some((e) => e.bill_to && e.bill_to !== 'renter');
    const sup = !supply || (v.supply_type ?? 'program_owner') === supply;
    return hit && nb && ins && sup && passes(v, avail.get(v.id), filter);
  }), [data, q, onlyNonBlocking, onlyInsurer, supply, filter, avail]);
  const vehicles = useMemo(() => onlyFree ? matching.filter((v) => avail.get(v.id)?.freeAll) : matching, [matching, onlyFree, avail]);
  const freeToday = matching.filter((v) => avail.get(v.id)?.freeToday).length;
  const nbCount = data.vehicles.filter((v) => v.entries.some((e) => e.type === 'booking' && e.blocks === false)).length;
  const insCount = data.vehicles.filter((v) => v.entries.some((e) => e.bill_to && e.bill_to !== 'renter')).length;
  const dirty = !!q.trim() || onlyFree || onlyNonBlocking || onlyInsurer || !!supply || filterCount(filter) > 0;
  const clear = () => { setQ(''); setOnlyFree(false); setOnlyNonBlocking(false); setOnlyInsurer(false); setSupply(''); setFilter(NO_FILTER); };
  const layout = useMemo(() => new Map(vehicles.map((v) => {
    const end = from + days * DAY;
    const st = stack(v.entries.filter((e) => !isCleaningJob(e)), end);
    const jobs = jobsOf(v.entries).filter((j) => { const t = Date.parse(j.starts_at); return t >= from && t < end; });
    const jr = jobRows(jobs, (iso) => (Date.parse(iso) - from) * pxPerMs, days * dw);
    return [v.id, { st, jobs, jr, height: Math.max(nameH, rowHeight(st) + (jr.rows ? jr.rows * JOB_H + 8 : 0)) }] as const;
  })), [vehicles, from, days, dw, pxPerMs, nameH]);
  const groups = useMemo(() => groupCars(vehicles, vehicleId ? 'none' : groupBy, (id) => avail.get(id)), [vehicles, groupBy, avail, vehicleId]);
  const rows = useMemo(() => rowsOf(groups, folded), [groups, folded]);
  const named = groups.filter((g) => g.key);
  const tops = topsOf(rows.map((r) => r.kind === 'group' ? GROUP_H : (layout.get(r.key)?.height ?? 62) + 1));

  const preview = async (m: Move) => {
    setConfirm({ move: m, preview: null }); setReason(''); setMsg('');
    const changes: Record<string, string> = { pickup_at: new Date(m.start).toISOString(), return_at: new Date(m.end).toISOString() };
    if (m.vehicle) changes.vehicle_id = m.vehicle;
    const r = await act<Preview>('preview', 'calendar_preview', { booking: m.entry.booking_id, changes });
    setConfirm({ move: m, preview: r.ok ? r.data : null, error: r.ok ? undefined : r.message });
  };
  const vehicleOf = (e: Entry) => data.vehicles.find((v) => v.entries.some((x) => x.id === e.id && x.type === e.type))?.id ?? '';
  const canDrag = (e: Entry) => e.type === 'booking' && DRAGGABLE.includes(e.status ?? '') && !!e.ends_at;
  // the website's keyboard moves (arrows 30 minutes, Shift resizes, Enter confirms, Esc cancels), as actions
  const step = (e: Entry, action: string) => {
    if (action === 'activate') { if (move && move.entry.id === e.id) void preview(move); else setSel({ entry: e }); return; }
    if (action === 'escape') { setMove(null); return; }
    if (!canDrag(e)) return;
    const base = move && move.entry.id === e.id ? move : { entry: e, vehicle: '', start: Date.parse(e.starts_at), end: Date.parse(e.ends_at!) };
    const d = action === 'later' || action === 'longer' ? SNAP : -SNAP;
    setMove(action === 'longer' || action === 'shorter' || e.status === 'on_rent' ? { ...base, end: Math.max(base.start + SNAP, base.end + d) } : { ...base, start: base.start + d, end: base.end + d });
  };
  const cancel = () => { setConfirm(null); setMove(null); };
  const apply = async () => {
    if (!confirm?.preview || !reason.trim()) return;
    const m = confirm.move;
    const changes: Record<string, string> = { pickup_at: new Date(m.start).toISOString(), return_at: new Date(m.end).toISOString() };
    if (m.vehicle) changes.vehicle_id = m.vehicle;
    setPending(true);
    const r = await act('admin', 'calendar_apply', { booking: m.entry.booking_id, changes, reason: reason.trim(), message: msg.trim() || null });
    setPending(false);
    if (!r.ok) { setConfirm({ ...confirm, error: r.message }); return; }
    setConfirm(null); setMove(null); void load(new Date(from));
  };
  const pos = (s0: number, e0: number) => ({ left: Math.max(0, (s0 - from) * pxPerMs), width: Math.max(6, (Math.min(e0, from + days * DAY) - Math.max(s0, from)) * pxPerMs) });
  const todayIdx = dayList.findIndex((d) => isoDay(d) === isoDay(torontoMidnight(new Date(now))));
  const carRowAt = (y: number) => { let i = rows.length - 1; while (i > 0 && tops[i]! > y) i--; const r = rows[i]; return r && r.kind === 'car' ? r.car.id : null; };
  const gridW = days * dw;

  return (
    <View testID="master-calendar">
      <View style={st.bar}>
        <View style={st.line}>
          <Small2 icon="prev" label="Earlier" onPress={() => shift(-Math.max(1, Math.floor(days / 2)))} />
          <Small2 label="Today" onPress={() => void load(new Date())} />
          <Small2 icon="next" label="Later" onPress={() => shift(Math.max(1, Math.floor(days / 2)))} />
          <View style={{ flex: 1 }} />
          <Small2 label={agenda ? 'Timeline' : 'Agenda'} pressed={agenda} onPress={() => setAgenda(!agenda)} />
          <Small2 icon="plus" label="New block" main testID="cal-new-block" onPress={() => setSel({ vehicle: vehicles[0], at: Math.max(now, from) })} />
        </View>
        <View style={{ flexDirection: fontScale > 1.3 && width < 460 ? 'column' : 'row', gap: space.sm }}>
          <WhenField label="Start date" mode="date" value={isoDay(new Date(from))} onChange={(v) => { if (v) void load(new Date(`${v}T12:00:00`)); }} />
          <View style={fontScale > 1.3 && width < 460 ? undefined : { flex: 1 }}><Pick label="View" value={view} onChange={(v) => { setView(v); void load(new Date(from), v); }} options={Object.entries(VIEWS).map(([k, v]) => [k, v.label])} /></View>
        </View>
        {data.vehicles.length > 1 || !vehicleId ? <FoldCard icon="search" title="Find, filter, colours" sub={dirty ? `${vehicles.length} of ${data.vehicles.length} cars shown` : `${data.vehicles.length} cars, ${freeToday} free today`} start={dirty} style={{ marginBottom: 0 }}>
        {data.vehicles.length > 1 ? <Field label="Find a plate, fleet number, booking or surname" placeholder="Car, plate, booking, surname" value={q} onChangeText={setQ} returnKeyType="search" autoCorrect={false} /> : null}
        {data.vehicles.length > 1 ? <Toggle label="Only cars free for these dates" on={onlyFree} onChange={setOnlyFree} testID="cal-only-free" /> : null}
        {!vehicleId ? <FleetBar cars={data.vehicles} filter={filter} onFilter={setFilter} groupBy={groupBy} onGroupBy={setGroupBy} shown={vehicles.length} freeToday={freeToday} groups={named.length}
          allFolded={named.length > 0 && named.every((g) => folded.has(g.key))} onFoldAll={(f) => { const n = new Set(f ? named.map((g) => g.key) : []); setFolded(n); keep(groupBy, n); }} onClear={clear} dirty={dirty} /> : null}
        {!vehicleId ? <View testID="cal-more-filters">
          <Toggle label={`Not blocking (${nbCount})`} on={onlyNonBlocking} onChange={setOnlyNonBlocking} />
          <Toggle label={`Insurer (${insCount})`} on={onlyInsurer} onChange={setOnlyInsurer} />
          <Pick label="Who supplies the car" hideLabel value={supply} onChange={setSupply} testID="cal-supply"
            options={[['', `Every car (${data.vehicles.length})`], ...([['program_owner', 'Program owners’ cars'], ['company', 'Company fleet'], ['partner', 'Partners’ cars']] as const).map(([k, l]) => [k, `${l} (${data.vehicles.filter((v) => (v.supply_type ?? 'program_owner') === k).length})`] as [string, string])]} />
        </View> : null}
          <Legend />
        </FoldCard> : <Legend />}
      </View>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      {pending && !confirm ? <Text accessibilityLiveRegion="polite" style={type.small}>Loading the calendar...</Text> : null}
      {agenda ? <Agenda vehicles={vehicles} from={from} days={days} now={now} cars={cars} dirty={dirty} onPick={setSel} />
        : (
          <View style={[RAISED, { flexDirection: 'row', overflow: 'hidden', marginTop: 12 }]} accessibilityLabel="Vehicles by day">
            <View style={{ width: NAME_W }}>
              <View style={[st.corner, { height: HEAD_H }]}>
                <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[type.label, { color: color.ink }]}>{new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'short', year: 'numeric' }).format(new Date(from))}</Text>
                <Text testID="cal-free-count" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontSize: 11, color: color.muted }}>{freeToday} of {matching.length} free today</Text>
              </View>
              {rows.map((r, i) => r.kind === 'group' ? (
                <Pressable key={r.key} testID={`cal-group-${r.label}`} accessibilityRole="button" accessibilityState={{ expanded: r.open }} accessibilityLabel={`${r.label}, ${r.count} ${r.count === 1 ? 'car' : 'cars'}, ${r.free} free today`}
                  onPress={() => fold(r.key.slice(2))} style={[st.group, { height: tops[i + 1]! - tops[i]! }]}>
                  <Text style={{ fontFamily: font.semi, color: color.ink }}>{r.open ? '▾' : '▸'} {r.label}</Text>
                  <Text style={{ fontSize: 11, color: color.muted }}>{r.count} {r.count === 1 ? 'car' : 'cars'} {'·'} {r.free} free today</Text>
                </Pressable>) : (
                <CarName key={r.key} v={r.car} car={cars[r.car.id]} a={avail.get(r.car.id)!} h={tops[i + 1]! - tops[i]!} links={vehicleLinks} base={doorBase} ctx={ctx} />))}
            </View>
            <ScrollView horizontal scrollEnabled={!dragging} showsHorizontalScrollIndicator contentContainerStyle={{ width: gridW }}>
              <View style={{ width: gridW }}>
                <View style={{ height: HEAD_H, flexDirection: 'row' }}>
                  {dayList.map((d, i) => { const td = i === todayIdx; const we = d.getDay() === 0 || d.getDay() === 6; const mo = i > 0 && d.getDate() === 1; return (
                    <View key={d.toISOString()} style={[st.day, { width: dw }, we && { backgroundColor: CAL.weekend }]} accessibilityLabel={d.toDateString()}>
                      <Text style={{ fontSize: 11, color: td ? C['red-700'] : color.muted, fontFamily: mo ? font.semi : font.text }}>{new Intl.DateTimeFormat('en-CA', mo ? { month: 'short' } : { weekday: 'short' }).format(d).replace('.', '')}</Text>
                      <Text style={[st.dnum, td && st.today]}>{d.getDate()}</Text>
                    </View>); })}
                </View>
                {vehicles.length === 0 ? <View testID="cal-empty" style={{ padding: space.md, width: 260 }}><Text style={type.body}>{dirty ? 'No car matches the search and filters.' : 'No vehicles match.'}</Text>
                  {dirty ? <Button label="Clear the search and filters" variant="outline" onPress={clear} /> : null}</View> : null}
                {rows.map((r, i) => {
                  const h = tops[i + 1]! - tops[i]!;
                  if (r.kind === 'group') return <View key={r.key} style={[st.groupLane, { height: h }]} />;
                  const v = r.car; const L = layout.get(v.id)!;
                  return (
                    <Lane key={v.id} v={v} h={h} from={from} days={days} dw={dw} now={now} pxPerMs={pxPerMs} L={L} move={move} drop={!!move && (move.vehicle || vehicleOf(move.entry)) === v.id}
                      onNew={(x) => setSel({ vehicle: v, at: snap(from + x / pxPerMs) })} onPick={setSel} onStep={step} canDrag={canDrag} pos={pos}
                      drag={{
                        start: () => { setDragging(true); haptic(); },
                        to: (e, mode, dx, dy) => {
                          const s0 = Date.parse(e.starts_at), e0 = Date.parse(e.ends_at!), delta = snap(dx / pxPerMs);
                          const vehicle = mode === 'move' ? carRowAt(tops[i]! + h / 2 + dy) ?? v.id : v.id;
                          setMove(mode === 'move' ? { entry: e, vehicle, start: s0 + delta, end: e0 + delta } : { entry: e, vehicle, start: s0, end: Math.max(s0 + SNAP, e0 + delta) });
                        },
                        end: (e) => {
                          setDragging(false);
                          const m = moveRef.current;
                          if (m && m.entry.id === e.id && (m.start !== Date.parse(e.starts_at) || m.end !== Date.parse(e.ends_at!) || m.vehicle !== v.id)) void preview({ ...m, vehicle: m.vehicle === v.id ? '' : m.vehicle });
                          else setMove(null);
                        }
                      }} />);
                })}
              </View>
            </ScrollView>
          </View>)}

      <Sheet open={!!confirm} onClose={cancel} title={`Move ${confirm?.move.entry.booking_number ?? ''}?`}>
        {confirm ? <View testID="cal-confirm">
          {!confirm.preview && !confirm.error ? <Small>Checking with the database.</Small> : null}
          {confirm.error ? <Notice tone="bad">{confirm.error}</Notice> : null}
          {confirm.preview ? <>
            <Pair k="Was" v={`${when(confirm.preview.old.pickup_at)} to ${when(confirm.preview.old.return_at)}`} />
            <Pair k="Now" v={`${when(new Date(confirm.move.start).toISOString())} to ${when(new Date(confirm.move.end).toISOString())}`} />
            {confirm.move.vehicle ? <Pair k="Car" v={data.vehicles.find((v) => v.id === confirm.move.vehicle)?.label ?? ''} /> : null}
            {confirm.preview.new ? <Pair k="Price" v={`${money(confirm.preview.old.total_cents, { cents: true })} to ${money(confirm.preview.new.total_cents, { cents: true })} (${(confirm.preview.difference_cents ?? 0) >= 0 ? '+' : ''}${money(confirm.preview.difference_cents ?? 0, { cents: true })})`} /> : null}
            <Pair k="Car free" v={confirm.preview.available ? 'Yes' : 'No'} />
            {confirm.preview.refusal ? <Notice tone="bad">{confirm.preview.refusal}</Notice> : null}
            {confirm.preview.offer_must_be_resent ? <Notice tone="warn">An offer is out. This withdraws it and sends a new version.</Notice> : null}
            {confirm.preview.renter_must_approve ? <Notice tone="warn">The renter must approve this change. Nothing moves until they agree.</Notice> : null}
            {!confirm.preview.refusal ? <View style={{ marginTop: space.md }}>
              <Field label="Reason" value={reason} onChangeText={setReason} autoFocus />
              {confirm.preview.renter_must_approve || confirm.preview.offer_must_be_resent ? <Field label="Message to the renter" value={msg} onChangeText={setMsg} multiline /> : null}
              <Button label={pending ? 'Working' : 'Confirm the move'} busy={pending} disabled={!reason.trim()} hint={!reason.trim() ? 'Write the reason first' : undefined} onPress={() => void apply()} testID="cal-apply" />
              <Button label="Cancel" variant="outline" onPress={cancel} />
            </View> : null}
          </> : null}
          {confirm.error || confirm.preview?.refusal ? <Button label="Close" variant="outline" onPress={cancel} /> : null}
        </View> : null}
      </Sheet>
      {sel && !confirm ? <SidePanel sel={sel} vehicles={data.vehicles} base={doorBase} ctx={ctx} onClose={() => setSel(null)} onDone={() => { setSel(null); void load(new Date(from)); }} /> : null}
    </View>
  );
};

function Small2({ label, icon, main, onPress, pressed, testID }: { label: string; icon?: IconName; /** the screen's one red button */ main?: boolean; onPress: () => void; pressed?: boolean; testID?: string }) {
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityState={pressed === undefined ? undefined : { selected: pressed }} onPress={onPress}
    style={({ pressed: down }) => [RAISED, st.small, icon && { paddingHorizontal: 0 }, main && { backgroundColor: color.red }, down && { opacity: 0.6 }]}>
    {icon ? <Icon name={icon} size={18} tint={main ? color.white : color.ink} /> : <Text maxFontSizeMultiplier={1.25} style={[type.label, { color: color.ink }]}>{label}</Text>}</Pressable>;
}

function CarName({ v, car, a, h, links, base, ctx }: { v: Veh; car?: Car; a: ReturnType<typeof availability>; h: number; links: boolean; base: string; ctx: ClientCtx }) {
  const al = AVAIL_LOOK[a.kind] ?? AVAIL_LOOK.off!;
  return (
    <View style={[st.name, { height: h }, a.kind === 'off' && { opacity: 0.6 }]} accessibilityLabel={[v.label, v.plate, a.now, a.window].filter(Boolean).join(', ')}>
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
        <CarPhoto car={{ name: v.label, photo: car?.photo }} size={28} />
        <View style={{ flex: 1 }}>
          {links ? <Pressable accessibilityRole="link" accessibilityLabel={v.label} onPress={() => ctx.open(`${base}/vehicles/${v.id}`)}><Text numberOfLines={2} style={st.nameT}>{v.label}</Text></Pressable>
            : <Text numberOfLines={2} style={st.nameT}>{v.label}</Text>}
          <Text numberOfLines={1} style={{ fontSize: 10, color: color.muted }}>{[car?.code ?? v.fleet_number, v.plate].filter(Boolean).join(' · ')}{v.status !== 'available' && a.kind !== 'off' ? ` · ${v.status.replace(/_/g, ' ')}` : ''}</Text>
        </View>
      </View>
      <Text testID="cal-avail" numberOfLines={2} style={[st.avail, { backgroundColor: al.bg, color: al.fg }]}>{a.now}</Text>
      {a.window ? <Text numberOfLines={1} style={{ fontSize: 10, color: color.muted }}>{a.window}</Text> : null}
    </View>
  );
}

type LaneProps = { v: Veh; h: number; from: number; days: number; dw: number; now: number; pxPerMs: number; L: { st: ReturnType<typeof stack>; jobs: JobEntry[]; jr: ReturnType<typeof jobRows> };
  move: Move | null; drop: boolean; onNew: (x: number) => void; onPick: (s: Sel) => void; onStep: (e: Entry, a: string) => void; canDrag: (e: Entry) => boolean;
  pos: (s: number, e: number) => { left: number; width: number };
  drag: { start: () => void; to: (e: Entry, mode: 'move' | 'resize', dx: number, dy: number) => void; end: (e: Entry) => void } };
function Lane({ v, h, from, days, dw, now, L, move, drop, onNew, onPick, onStep, canDrag, pos, drag }: LaneProps) {
  const end = from + days * DAY;
  return (
    <Pressable onLongPress={(ev) => onNew(ev.nativeEvent.locationX)} accessible={false} testID={`lane-${v.plate ?? v.id}`}
      style={[st.lane, { height: h, width: days * dw }, drop && { backgroundColor: color.redSoft }]}>
      {Array.from({ length: days }, (_, i) => <View key={i} style={[st.col, { left: i * dw, width: dw }]} />)}
      {v.entries.filter(takes).map((e) => { const s0 = Date.parse(e.starts_at); const e0 = e.ends_at ? Date.parse(e.ends_at) : end;
        if (e0 <= from || s0 >= end) return null; const ps = pos(s0, e0);
        return <View key={`busy${e.type}${e.id}`} pointerEvents="none" style={[st.busy, { left: ps.left, width: ps.width, backgroundColor: CAL.busy[busyKind(e)] }]} />; })}
      {v.entries.filter((e) => holding(e, now)).map((e) => { const s0 = Date.parse(e.starts_at); const e0 = e.ends_at ? Date.parse(e.ends_at) : end;
        if (e0 <= from || s0 >= end) return null; const ps = pos(s0, e0);
        return <View key={`hold${e.id}`} testID="cal-hold" pointerEvents="none" style={[st.busy, { left: ps.left, width: ps.width, backgroundColor: CAL.offerBg, opacity: 0.6 }]} />; })}
      {now >= from && now <= end ? <View pointerEvents="none" style={[st.now, { left: (now - from) * (dw / DAY) }]} /> : null}
      {v.entries.map((e) => {
        if (e.type === 'field_job' || isCleaningJob(e)) return null;
        const s0 = Date.parse(e.starts_at); const e0 = e.ends_at ? Date.parse(e.ends_at) : end;
        const m = move && move.entry.id === e.id && move.entry.type === e.type ? move : null;
        if (m && m.vehicle && m.vehicle !== v.id) return null;
        const ps = pos(m ? m.start : s0, m ? m.end : e0);
        const bar = e.type === 'booking' || e.type === 'block';
        return <BarItem key={`${e.type}${e.id}`} e={e} now={now} left={ps.left} width={ps.width} top={bar ? topOf(e, L.st) : undefined} dragging={!!m} drag={canDrag(e) ? drag : null} onPick={onPick} onStep={onStep} />;
      })}
      {move && move.vehicle === v.id && (() => { const e = move.entry; const ps = pos(move.start, move.end); const lk = look(e, now);
        return <View pointerEvents="none" style={[st.item, lk.box, { left: ps.left, width: ps.width, top: 4 + BAR * (lane(e) === 'top' ? 0 : 1), opacity: 0.9 }]}><Label e={e} fg={lk.fg} /></View>; })()}
      {L.jobs.map((j) => { const at = L.jr.at.get(`${j.type}${j.id}`); if (!at) return null; const l = jobLabel(j); const jl = jobLook(l.kind, l.done);
        const src = j.type === 'block' ? v.entries.find((x) => x.type === 'block' && x.id === j.id) : undefined;
        return <Pressable key={`job${j.type}${j.id}`} accessibilityRole="button" accessibilityLabel={`${l.full}${j.for_booking ? `, ${j.for_booking}` : ''}${j.assignee ? `, ${j.assignee}` : ''}`}
          testID={j.type === 'field_job' ? 'item-field_job' : `job-${l.kind}`} onPress={() => onPick(src ? { entry: src } : { job: j })} hitSlop={{ top: 13, bottom: 13 }}
          style={[st.job, jl.box, { left: at.left, width: at.width, bottom: 8 + at.row * JOB_H }]}>
          <Text numberOfLines={1} style={{ fontSize: 10, fontFamily: font.semi, color: jl.fg }}>{l.done ? '✓ ' : '● '}{chipWords(l)}</Text></Pressable>; })}
    </Pressable>
  );
}

function Label({ e, fg }: { e: Entry; fg: string }) {
  const l = barLabel(e);
  return l.main || l.sub ? <Text numberOfLines={1} style={{ fontSize: 11, color: fg }}><Text style={{ fontFamily: font.semi }}>{l.main}</Text>{l.sub ? ` ${l.sub}` : ''}</Text> : null;
}

/** A bar: a tap opens its details; on a booking that can move, press and hold, then drag (the right edge resizes). */
function BarItem({ e, now, left, width, top, dragging, drag, onPick, onStep }: { e: Entry; now: number; left: number; width: number; top?: number; dragging: boolean;
  drag: LaneProps['drag'] | null; onPick: (s: Sel) => void; onStep: (e: Entry, a: string) => void }) {
  const lk = look(e, now);
  const cb = useRef({ drag, onPick, e }); cb.current = { drag, onPick, e };
  const make = (mode: 'move' | 'resize') => {
    let armed = false; let moved = false; let t: ReturnType<typeof setTimeout> | undefined;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => { armed = false; moved = false; if (cb.current.drag && !(cb.current.e.status === 'on_rent' && mode === 'move')) t = setTimeout(() => { armed = true; cb.current.drag?.start(); }, 350); },
      onPanResponderMove: (_, g) => {
        if (!armed) { if (Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8) { clearTimeout(t); moved = true; } return; }
        cb.current.drag?.to(cb.current.e, mode, g.dx, g.dy);
      },
      onPanResponderTerminationRequest: () => !armed,
      onPanResponderRelease: () => { clearTimeout(t); if (armed) cb.current.drag?.end(cb.current.e); else if (!moved) cb.current.onPick({ entry: cb.current.e }); armed = false; },
      onPanResponderTerminate: () => { clearTimeout(t); if (armed) cb.current.drag?.end(cb.current.e); armed = false; }
    });
  };
  const body = useRef(make('move')).current;
  const grip = useRef(make('resize')).current;
  const clash = e.clash?.length ? `. Clashes with ${e.clash.join(', ')}` : '';
  const hw = holdWords(e, now);
  const small = e.type === 'turo_trip' || e.type === 'vehicle_move';
  return (
    <View {...body.panHandlers} hitSlop={{ top: 5, bottom: 5 }} accessible accessibilityRole="button" testID={e.booking_number ? `bar-${e.booking_number}` : `item-${e.type}`}
      accessibilityLabel={`${text(e)}, ${when(e.starts_at)}${e.ends_at ? ` to ${when(e.ends_at)}` : ''}${e.returned_at ? `, came back ${when(e.returned_at)}` : ''}${hw ? `. ${hw}` : ''}${clash}`}
      accessibilityHint={drag ? 'Press and hold, then drag to move. Swipe up or down for the moves.' : undefined}
      accessibilityActions={drag ? [{ name: 'activate' }, { name: 'earlier', label: 'Earlier, 30 minutes' }, { name: 'later', label: 'Later, 30 minutes' }, { name: 'shorter', label: 'Shorter, 30 minutes' }, { name: 'longer', label: 'Longer, 30 minutes' }, { name: 'escape', label: 'Cancel the move' }] : [{ name: 'activate' }]}
      onAccessibilityAction={(ev) => onStep(e, ev.nativeEvent.actionName)}
      style={[small ? st.thin : st.item, lk.box, { left, width }, top !== undefined && !small ? { top } : null, dragging && st.dragging]}>
      {!small && width >= 28 ? <Label e={e} fg={lk.fg} /> : null}
      {e.clash?.length && !small ? <View style={st.bang}><Text style={{ color: C.white, fontSize: 9, fontFamily: font.displayHeavy }}>!</Text></View> : null}
      {drag && !small ? <View {...grip.panHandlers} style={st.grip} accessibilityElementsHidden importantForAccessibility="no" /> : null}
    </View>
  );
}

function Agenda({ vehicles, from, days, now, cars, dirty, onPick }: { vehicles: Veh[]; from: number; days: number; now: number; cars: Record<string, Car>; dirty: boolean; onPick: (s: Sel) => void }) {
  const end = from + days * DAY;
  const items: Array<{ v: Veh; e?: Entry; j?: JobEntry; at: string }> = vehicles.flatMap((v) => [
    ...v.entries.filter((e) => e.type !== 'field_job' && !isCleaningJob(e)).map((e) => ({ v, e, at: e.starts_at })),
    ...jobsOf(v.entries).filter((j) => { const t = Date.parse(j.starts_at); return t >= from && t < end; }).map((j) => ({ v, j, at: j.starts_at }))])
    .sort((a, b) => a.at.localeCompare(b.at));
  if (!items.length) return <Text style={[type.body, { color: color.muted, padding: space.md }]}>{dirty ? 'No car matches the search and filters.' : 'Nothing on the calendar for these dates.'}</Text>;
  const groups: Array<[string, typeof items]> = [];
  for (const it of items) { const k = dayHead(it.at); const g = groups[groups.length - 1]; if (g && g[0] === k) g[1].push(it); else groups.push([k, [it]]); }
  return (
    <View testID="cal-agenda">
      {groups.map(([k, list]) => (
        <View key={k} style={{ marginBottom: space.md }}>
          <Text accessibilityRole="header" style={[type.h3, { marginVertical: space.sm }]}>{k}</Text>
          {list.map(({ v, e, j }) => {
            if (j) {
              const l = jobLabel(j); const jl = jobLook(l.kind, l.done); const src = j.type === 'block' ? v.entries.find((x) => x.type === 'block' && x.id === j.id) : undefined;
              return (
                <Pressable key={`job${j.type}${j.id}`} testID={`agenda-job-${l.kind}`} accessibilityRole="button" accessibilityLabel={`${l.name}, ${v.label}, ${hm(l.done && j.done_at ? j.done_at : j.starts_at)}`} onPress={() => onPick(src ? { entry: src } : { job: j })} style={st.acard}>
                  <View style={{ width: 64 }}><Text style={{ fontFamily: font.semi, color: color.ink }}>{hm(l.done && j.done_at ? j.done_at : j.starts_at)}</Text><Text style={{ fontSize: 11, color: color.muted }}>{l.done ? (l.kind === 'checkout' ? 'came back' : 'done') : 'due'}</Text></View>
                  <CarPhoto car={{ name: v.label, photo: cars[v.id]?.photo }} size={44} />
                  <View style={{ flex: 1 }}><Text style={{ fontFamily: font.semi, color: color.ink }} numberOfLines={2}>{v.label}</Text>
                    <Text style={{ fontSize: 12, color: color.muted }}>{[cars[v.id]?.code, v.plate, j.for_booking, j.assignee].filter(Boolean).join(' · ')}</Text>
                    {j.type === 'block' && j.note ? <Text style={{ fontSize: 12, color: color.muted }}>{j.note}</Text> : null}
                    <View style={[st.kind, jl.box]}><Text style={{ fontSize: 11, color: jl.fg, fontFamily: font.semi }}>{l.name}</Text></View></View>
                </Pressable>);
            }
            if (!e) return null;
            const lk = look(e, now);
            return (
              <Pressable key={`${e.type}${e.id}`} accessibilityRole="button" accessibilityLabel={`${kindOf(e)}, ${v.label}, ${hm(e.starts_at)}${e.renter ? `, ${e.renter}` : ''}${e.booking_number ? `, ${e.booking_number}` : ''}`} onPress={() => onPick({ entry: e })} style={st.acard}>
                <View style={{ width: 64 }}><Text style={{ fontFamily: font.semi, color: color.ink }}>{hm(e.starts_at)}</Text>{e.ends_at ? <Text style={{ fontSize: 11, color: color.muted }}>to {nowWords(e.returned_at ?? e.ends_at, now)}</Text> : null}</View>
                <CarPhoto car={{ name: v.label, photo: cars[v.id]?.photo }} size={44} />
                <View style={{ flex: 1 }}><Text style={{ fontFamily: font.semi, color: color.ink }} numberOfLines={2}>{v.label}</Text>
                  <Text style={{ fontSize: 12, color: color.muted }}>{[cars[v.id]?.code, v.plate].filter(Boolean).join(' · ')}{e.renter ? ` · ${e.renter}` : ''}{e.booking_number ? ` · ${e.booking_number}` : ''}</Text>
                  {e.type !== 'booking' ? <Text style={{ fontSize: 12, color: color.muted }}>{text(e)}</Text> : null}
                  {e.clash?.length ? <Text testID="cal-agenda-clash" style={{ fontSize: 12, color: color.red, fontFamily: font.semi }}>Dates taken: clashes with {e.clash.join(', ')}</Text> : null}
                  <View style={[st.kind, lk.box]}><Text style={{ fontSize: 11, color: lk.fg, fontFamily: font.semi }}>{kindOf(e)}</Text></View></View>
              </Pressable>);
          })}
        </View>))}
    </View>
  );
}

function Legend() {
  const sw = (bg: string, bd: string, dashed = false) => <View style={{ width: 22, height: 12, borderRadius: 3, backgroundColor: bg, borderWidth: 1, borderColor: bd, borderStyle: dashed ? 'dashed' : 'solid' }} />;
  const items: Array<[ReturnType<typeof sw>, string]> = [
    [sw(C.white, CAL.line), 'white: free'], [sw(CAL.busy.booked, CAL.busy.booked), 'tinted: taken'], [sw(CAL.offerBg, CAL.offerBd), 'hatched: held until the offer or payment time ends'], [sw(C['grey-100'], C['grey-300']), 'not bookable'],
    [sw(C['red-600'], C['red-600']), 'on rent'], [sw(C['grey-950'], C['grey-950']), 'confirmed'], [sw(C['grey-100'], C['grey-600'], true), 'request'], [sw(CAL.offerBg, CAL.offerBd), 'offer or hold'],
    [sw(CAL.maintBg, CAL.maintBd), 'maintenance'], [sw(C.white, C['grey-950']), 'not blocking'], [sw(C.white, C['grey-500'], true), 'placeholder'], [sw(C['grey-100'], C['grey-500'], true), 'block'],
    [sw(C['grey-100'], C['red-600']), 'dates taken'], [sw(CAL.turo, CAL.turo), 'Turo'], [sw(CAL.checkoutBg, CAL.checkoutFg), 'return check-out, with its time'], [sw(CAL.maintBg, CAL.maintFg), 'post-trip cleaning']];
  // REQ-1323: the days come first; what the colours mean opens on a tap
  return <View style={{ marginTop: space.md, gap: 10 }}><Text accessibilityRole="header" style={type.label}>What the colours mean</Text><Text style={type.small}>Tap a bar for its details.</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, rowGap: 10 }}>
    {items.map(([s0, l]) => <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>{s0}<Text style={{ fontSize: textSize.xs, color: color.ink, flexShrink: 1 }}>{l}</Text></View>)}</View></View>;
}

function FleetBar({ cars, filter, onFilter, groupBy, onGroupBy, shown, freeToday, groups, allFolded, onFoldAll, onClear, dirty }: {
  cars: Veh[]; filter: FleetFilter; onFilter: (f: FleetFilter) => void; groupBy: GroupBy; onGroupBy: (g: GroupBy) => void;
  shown: number; freeToday: number; groups: number; allFolded: boolean; onFoldAll: (fold: boolean) => void; onClear: () => void; dirty: boolean }) {
  const statuses = options(cars, 'status'), classes = options(cars, 'class'), owners = options(cars, 'owner');
  const set = (patch: Partial<FleetFilter>) => onFilter({ ...filter, ...patch });
  const n = filterCount(filter);
  const opts = (list: Array<[string, string, number]>, any: string): Array<[string, string]> => [['', any], ...list.map(([v, l, c]) => [v, `${l} (${c})`] as [string, string])];
  return (
    <View testID="cal-fleet-bar" accessibilityLabel="Filter the cars">
      <Pick label="Car status" value={filter.status} onChange={(v) => set({ status: v })} options={opts(statuses, 'Any car status')} testID="cal-f-status" />
      <Pick label="Class" value={filter.cls} onChange={(v) => set({ cls: v })} options={opts(classes, 'Any class')} testID="cal-f-class" />
      {owners.length > 0 ? <Pick label="Owned by" value={filter.owner} onChange={(v) => set({ owner: v })} options={opts(owners, 'Any owner')} testID="cal-f-owner" /> : null}
      <Pick label="Availability" value={filter.avail} onChange={(v) => set({ avail: v as AvailFilter })} options={AVAIL_FILTERS} testID="cal-f-avail" />
      {dirty ? <Button label={`Clear${n ? ` ${n} filter${n === 1 ? '' : 's'}` : ' filters'}`} variant="ghost" onPress={onClear} testID="cal-clear" /> : null}
      <Pick label="Group by" value={groupBy} onChange={(v) => onGroupBy(v as GroupBy)} options={GROUPS.filter(([v]) => v !== 'owner' || owners.length > 0)} testID="cal-group" />
      {groupBy !== 'none' && groups > 0 ? <Button label={allFolded ? 'Open every group' : 'Fold every group'} variant="outline" onPress={() => onFoldAll(!allFolded)} testID="cal-fold-all" /> : null}
      <Text accessibilityLiveRegion="polite" testID="cal-count" style={[type.small, { marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>{shown}</Text> of {cars.length} cars{shown ? ` · ${freeToday} free today` : ''}</Text>
    </View>
  );
}

const REASONS: Array<[string, string]> = [['service', 'Service'], ['repair', 'Repair'], ['owner_unavailable', 'Owner unavailable'], ['cleaning', 'Cleaning'], ['exit', 'Exit'], ['turo_owner_use', 'Turo owner use'], ['admin', 'Admin']];
/** The calendar's side panel (CalendarSidePanel.tsx), as a bottom sheet: a bar's or a job's details, a block's end and removal, or the New block form. */
function SidePanel({ sel, vehicles, base, ctx, onClose, onDone }: { sel: Sel; vehicles: Veh[]; base: string; ctx: ClientCtx; onClose: () => void; onDone: () => void }) {
  const act = usePortalAct();
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<Array<{ booking_number: string }> | null>(null);
  const [f, setF] = useState(() => ({ vehicle: sel.vehicle?.id ?? vehicles[0]?.id ?? '', reason: 'service', starts_at: toLocalInput(new Date(sel.at ?? Date.now()).toISOString()), ends_at: toLocalInput(new Date((sel.at ?? Date.now()) + DAY).toISOString()), note: '', remove: '' }));
  const e = sel.entry;
  const job = sel.job ? jobLabel(sel.job) : e && isCleaningJob(e) ? jobLabel(e as JobEntry) : null;
  const trip = e?.type === 'booking';
  const run = async (action: string, p: Record<string, unknown>) => {
    setErr(null); setPending(true);
    const r = await act<{ conflicts?: Array<{ booking_number: string }>; id?: string }>('admin', action, p);
    setPending(false);
    if (!r.ok) { setErr(r.message); return; }
    if (action === 'block_create' && !r.data.id && r.data.conflicts?.length) { setConflicts(r.data.conflicts); return; }
    onDone();
  };
  const blockBody = (force = false) => ({ vehicle: f.vehicle, reason: f.reason, starts_at: fromLocalInput(f.starts_at), ends_at: fromLocalInput(f.ends_at), note: f.note, force });
  const cleaning = e?.reason === 'cleaning' && (e.note ?? '').startsWith('Cleaning after booking');
  const title = job ? job.name : e ? (e.type === 'booking' ? e.booking_number ?? '' : e.type === 'block' ? 'Calendar block' : e.type.replace(/_/g, ' ')) : 'New block';
  const open = (n: string) => { onClose(); ctx.open(`${base}/bookings/${n}`); };
  return (
    <Sheet open onClose={onClose} title={title}>
      <View testID="cal-panel">
        {e ? <View>
          <Pair k={trip ? 'Pickup (check-in)' : 'From'} v={when(e.starts_at)} />
          <Pair k={trip ? 'Return (check-out)' : 'To'} v={trip && e.returned_at ? `${when(e.returned_at)} (came back; due ${when(e.ends_at ?? e.returned_at)})` : e.ends_at ? `${when(e.ends_at)}${trip ? ' (due)' : ''}` : 'until further notice'} />
          {e.status ? <Pair k="Status" v={`${e.status.replace(/_/g, ' ')}${e.placeholder ? ', placeholder (never blocks, never handed over, never matched to a toll)' : e.blocks === false ? ', not blocking' : ''}`} /> : null}
          {e.clash?.length ? <View testID="cal-clash"><Pair k="Dates taken" v={`Clashes with ${e.clash.join(', ')}${e.type === 'booking' && !['confirmed', 'on_rent'].includes(e.status ?? '') ? ': offer another car or other dates' : ''}`} /></View> : null}
          {e.booking_type === 'owner' ? <Pair k="Kind" v={`${OWNER_TRIP}: the owner books their own car, no charge`} /> : null}
          {e.renter ? <Pair k="Renter" v={e.renter} /> : null}
          {e.insurer ? <Pair k="Insurer" v={`${e.insurer}${e.provisional ? ', dates provisional' : ''}`} /> : null}
          {e.reason ? <Pair k="Reason" v={e.reason.replace(/_/g, ' ')} /> : null}
          {e.note ? <Pair k="Note" v={e.note} /> : null}
          {e.assignee ? <Pair k="Assigned" v={e.assignee} /> : null}
        </View> : null}
        {sel.job && !e ? <View testID="cal-job">
          <Pair k="Job" v={job!.name} />
          <Pair k={job!.done ? (job!.kind === 'checkout' ? 'Came back' : 'Done') : job!.kind === 'cleaning' ? 'Window' : 'Due'} v={job!.done && sel.job.done_at ? when(sel.job.done_at) : sel.job.ends_at && job!.kind === 'cleaning' ? `${when(sel.job.starts_at)} to ${when(sel.job.ends_at)}` : when(sel.job.starts_at)} />
          <Pair k="Status" v={job!.done ? 'Done' : (sel.job.status ?? 'scheduled').replace(/_/g, ' ')} />
          {sel.job.for_booking ? <Pair k="Booking" v={sel.job.for_booking} /> : null}
          {sel.job.assignee ? <Pair k="Assigned" v={sel.job.assignee} /> : null}
          {sel.job.type === 'field_job' && sel.job.note ? <Pair k="Note" v={sel.job.note} /> : null}
        </View> : null}
        {sel.job && !e && sel.job.for_booking ? <Button label="Open the booking" onPress={() => open(sel.job!.for_booking!)} /> : null}
        {job?.kind === 'cleaning' ? <Small>Post-trip cleaning is its own job, apart from the return check-out: the car is cleaned and checked clean before it goes out again.</Small> : null}
        {e?.type === 'booking' && e.booking_number ? <Button label="Open the booking" onPress={() => open(e.booking_number!)} style={{ marginTop: space.md }} /> : null}
        {e?.type === 'block' ? <View style={{ marginTop: space.md }}>
          <Button label="End now" variant="outline" disabled={pending} onPress={() => void run('block_end', { block: e.id })} />
          {cleaning ? <Small>Added after the trip for cleaning. Remove it if the car is ready sooner.</Small> : null}
          <Field label="Reason for removing" value={f.remove} onChangeText={(x) => setF({ ...f, remove: x })} />
          <Button label="Remove the block" variant="danger" disabled={pending || !f.remove.trim()} hint={!f.remove.trim() ? 'Say why it is removed first' : undefined} testID="block-remove"
            onPress={() => void run(cleaning ? 'turnaround_block_remove' : 'block_remove', { block: e.id, reason: f.remove })} />
        </View> : null}
        {!e && !sel.job ? <View testID="block-form">
          <CarPick label="Vehicle" value={f.vehicle} onChange={(x) => setF({ ...f, vehicle: x })} options={vehicles.map((v) => [v.id, `${v.label} ${v.plate ?? ''}`])} />
          <Pick label="Reason" value={f.reason} onChange={(x) => setF({ ...f, reason: x })} options={REASONS} />
          <DateTime label="From" value={f.starts_at} onChange={(x) => setF({ ...f, starts_at: x })} />
          <DateTime label="To (empty: until further notice)" value={f.ends_at} onChange={(x) => setF({ ...f, ends_at: x })} />
          {f.ends_at ? <Button label="Until further notice" variant="outline" onPress={() => setF({ ...f, ends_at: '' })} /> : null}
          <Field label={`Note${f.reason === 'admin' ? ' (required)' : ''}`} value={f.note} onChangeText={(x) => setF({ ...f, note: x })} />
          {conflicts ? <Notice tone="warn"><Text style={[type.body, { color: color.warn }]}><Text style={{ fontFamily: font.semi }}>Confirmed bookings in this range:</Text> {conflicts.map((c) => c.booking_number).join(', ')}. Creating anyway raises an urgent fleet task for each.</Text>
            <Button label="Create anyway" disabled={pending} onPress={() => void run('block_create', blockBody(true))} /></Notice> : null}
          <Button label={pending ? 'Working' : 'Create the block'} busy={pending} onPress={() => void run('block_create', blockBody())} testID="block-create" />
        </View> : null}
        {err ? <Notice tone="bad">{err}</Notice> : null}
      </View>
    </Sheet>
  );
}

const st = StyleSheet.create({
  bar: { gap: space.xs },
  line: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: space.sm },
  small: { minHeight: TOUCH, minWidth: TOUCH, paddingHorizontal: 11, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  corner: { justifyContent: 'center', paddingHorizontal: 6, borderRightWidth: 1, borderColor: CAL.line },
  group: { justifyContent: 'center', paddingHorizontal: 6, backgroundColor: color.field, borderBottomWidth: 1, borderColor: CAL.line, minHeight: TOUCH },
  groupLane: { backgroundColor: color.field, borderBottomWidth: 1, borderColor: CAL.line },
  name: { paddingHorizontal: 6, paddingVertical: 4, borderRightWidth: 1, borderBottomWidth: 1, borderColor: CAL.line, gap: 2 },
  nameT: { fontSize: 12, fontFamily: font.semi, color: color.ink, textDecorationLine: 'underline' },
  avail: { alignSelf: 'flex-start', fontSize: 10, fontFamily: font.semi, paddingHorizontal: 5, paddingVertical: 1, borderRadius: radius.sm, overflow: 'hidden' },
  day: { alignItems: 'center', justifyContent: 'center', borderLeftWidth: StyleSheet.hairlineWidth, borderColor: CAL.line },
  dnum: { fontFamily: font.semi, fontSize: 14, color: color.ink, minWidth: 24, textAlign: 'center', borderRadius: 12, overflow: 'hidden' },
  today: { backgroundColor: C['red-600'], color: C.white },
  lane: { position: 'relative', borderBottomWidth: 1, borderColor: CAL.line, overflow: 'hidden' },
  col: { position: 'absolute', top: 0, bottom: 0, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: CAL.line },
  busy: { position: 'absolute', top: 0, bottom: 0 },
  now: { position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: C['red-600'] },
  item: { position: 'absolute', height: BAR - 4, borderWidth: 1, borderRadius: 4, paddingHorizontal: 4, justifyContent: 'center', overflow: 'hidden' },
  thin: { position: 'absolute', bottom: 3, height: 5, borderRadius: 3, borderWidth: 1 },
  dragging: { opacity: 0.9, zIndex: 6, elevation: 6 },
  bang: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 13, backgroundColor: C['red-600'], alignItems: 'center', justifyContent: 'center' },
  grip: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 14 },
  job: { position: 'absolute', height: JOB_H - 4, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 6, justifyContent: 'center' },
  acard: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', padding: space.sm, borderWidth: 1, borderColor: CAL.line, borderRadius: radius.md, marginBottom: space.sm, minHeight: TOUCH },
  kind: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 1, marginTop: 4 }
});
