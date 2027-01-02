// Mirrors web/src/features/calendar/TuroSync.tsx: Turo by email on Calendar sync (TuroPanel, TripForm, WhichCar, TuroCar).
import { stop } from '@/logic/stop';
import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { useAct } from './act';
import { color, radius, space, type } from '@/theme';
import { Appear, Badge, Button, Card, Field, H2, H3, Row } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp } from '../types';
import { Small, Disclose, Select } from './parts';
import { torontoToUtc } from './web';
import { ContactButtons } from './ContactButtons';
import { CarPick } from '../common/car-pick';
import { CarList } from '../common/car-filter';

export interface TuroTrip { id: string; trip_id: string; starts_at: string; ends_at: string; guest_first_name: string | null; guest_name?: string | null; guest_phone?: string | null;
  guest_email?: string | null; source: 'email' | 'manual'; last_kind: string; blocked: boolean }
export interface TuroBlock { booking_id: string; booking_number: string; starts_at: string; ends_at: string; was?: { starts_at: string; ends_at: string } | null }
export interface TuroFree { booking_id: string; booking_number: string; starts_at: string; ends_at: string; why: string }
export interface TuroIdentity { id: string; kind: 'turo_car_id' | 'name'; value: string; source: 'auto' | 'staff'; hits: number }
export interface TuroCarData { id: string; name: string; turo: { link: { listing_name: string | null; turo_vehicle_id: string | null } | null; trips: TuroTrip[]; block: TuroBlock[]; free: TuroFree[];
  identities?: TuroIdentity[]; candidate?: boolean } }
export interface TuroGuess { vehicle_id: string; name: string; year: number | null; colour: string | null; plate_end: string | null; score: string | number | null }
export interface TuroReview { id: string; received_at: string; subject: string | null; kind: string; reason: string | null; trip_id: string | null; vehicle_id: string | null; vehicle: string | null;
  vehicle_hint: string | null; starts_at: string | null; ends_at: string | null; guest_first_name: string | null; guest_name?: string | null; excerpt: string | null;
  pick?: boolean; guesses?: TuroGuess[]; turo_car_ids?: string[] }
export interface TuroData {
  enabled: boolean; address: string; forwarders: string; admin: boolean; last_email_at: string | null; emails_7d: number;
  confirmation: { id: string; code: string; url: string | null; received_at: string } | null;
  review: TuroReview[]; log: Array<{ id: string; received_at: string; kind: string; status: string; method: string; audit: string | null; reason: string | null }>;
  guest_note?: string; candidates?: Array<{ id: string; name: string; colour: string | null; plate_end: string | null }>; learned?: number;
}

const at = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto' }) : 'never');
const STATUS: Record<string, string> = { applied: 'Done', review: 'To check', ignored: 'Ignored', notice: 'Gmail', resolved: 'Checked', dismissed: 'Dismissed' };
const METHOD: Record<string, string> = { ai: ' (with the assistant)', learned: ' (by what an earlier email taught)', staff: ' (by staff)' };
const phoneWords = (p: string | null | undefined) => (p && /^\+1\d{10}$/.test(p) ? `${p.slice(2, 5)}-${p.slice(5, 8)}-${p.slice(8)}` : p ?? '');
const guestOf = (t: { guest_name?: string | null; guest_first_name: string | null; guest_phone?: string | null }) =>
  [t.guest_name ?? t.guest_first_name, phoneWords(t.guest_phone)].filter(Boolean).join(', ');
// a "2026-11-20" date and a "10:00" time (Toronto time) as UTC
const utc = (day: string, time: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(`${day}T${time}`); return m ? torontoToUtc(+m[1]!, +m[2]!, +m[3]!, +m[4]!, +m[5]!).toISOString() : ''; };
const local = (iso: string | null): { day: string; time: string } => {
  if (!iso) return { day: '', time: '' };
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};

type Out = { ok: boolean; message?: string; data?: Record<string, unknown> };
function useDo(onDone: (m: string) => void) {
  const act = useAct();
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (a: string, p: Record<string, unknown>, msg: string | ((d: Record<string, unknown>) => string), after?: (d: Record<string, unknown>) => void) => {
    setErr(null); setPending(true);
    const r = await act('fn', 'fleet.calendarAct', { action: a, p });
    setPending(false);
    const d = r.ok ? (r.data as Out) : { ok: false, message: r.message };
    if (!d.ok) { setErr(d.message ?? 'That did not work.'); return; }
    const data = (d.data ?? {}) as Record<string, unknown>;
    after?.(data);
    onDone(typeof msg === 'function' ? msg(data) : msg);
  };
  return { pending, err, run };
}

const sure = (text: string, ok: () => void, label = 'Yes') => Alert.alert(text, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: label, onPress: ok }]);
const Err = ({ text }: { text: string | null }) => (text ? <Small style={{ color: color.red }}>{text}</Small> : null);

/** Add a Turo trip by hand (or the trip of an email under review). */
export function TripForm({ cars, carId, email, initial, onDone }: { cars?: Array<{ id: string; name: string }>; carId?: string; email?: string;
  initial?: { trip_id?: string | null; starts_at?: string | null; ends_at?: string | null; guest_first_name?: string | null; vehicle_id?: string | null }; onDone: (m: string) => void }) {
  const [vehicle, setVehicle] = useState(carId ?? initial?.vehicle_id ?? '');
  const [trip, setTrip] = useState(initial?.trip_id ?? '');
  const [from, setFrom] = useState(local(initial?.starts_at ?? null));
  const [to, setTo] = useState(local(initial?.ends_at ?? null));
  const [guest, setGuest] = useState(initial?.guest_first_name ?? '');
  const { pending, err, run } = useDo(onDone);
  const why = !vehicle ? 'Choose the car first' : !from.day ? 'Choose the start date first' : !to.day ? 'Enter who it goes to first' : null;
  return (
    <View testID="turo-trip-form">
      {cars ? <CarPick label="Car" value={vehicle} onChange={setVehicle} placeholder="Choose the car" options={cars.map((c) => [c.id, c.name])} /> : null}
      <Text style={type.label}>Trip start (Toronto time)</Text>
      <Row><WhenField label="Date" mode="date" value={from.day} onChange={(v) => setFrom((x) => ({ day: v, time: x.time || '10:00' }))} /><WhenField label="Time" mode="time" value={from.time} onChange={(v) => setFrom((x) => ({ ...x, time: v }))} /></Row>
      <Text style={type.label}>Trip end</Text>
      <Row><WhenField label="Date" mode="date" value={to.day} onChange={(v) => setTo((x) => ({ day: v, time: x.time || '10:00' }))} /><WhenField label="Time" mode="time" value={to.time} onChange={(v) => setTo((x) => ({ ...x, time: v }))} /></Row>
      <Field label="Turo trip number (optional)" keyboardType="number-pad" maxLength={20} value={trip} onChangeText={setTrip} placeholder="48211907" />
      <Field label="Guest first name (optional)" maxLength={40} value={guest} onChangeText={setGuest} />
      <Button label={pending ? 'Adding' : email ? 'Add this trip' : 'Add the trip'} busy={pending} disabled={pending || !!why} hint={why ?? undefined} testID="turo-trip-add"
        onPress={() => void run('turo_trip_add', { vehicle, trip_id: trip.trim() || null, starts_at: utc(from.day, from.time || '10:00'), ends_at: utc(to.day, to.time || '10:00'), guest_first_name: guest.trim() || null, email: email ?? null },
          email ? 'Trip added and the email checked' : 'Turo trip added: the car is blocked')} />
      {why ? <Small>{why}</Small> : null}
      <Err text={err} />
    </View>
  );
}

/** "Which car is this?": the best guesses first, one click each, then any other car. */
function WhichCar({ r, cars, onClose, onDone }: { r: TuroReview; cars: Array<{ id: string; name: string; colour: string | null; plate_end: string | null }>; onClose: () => void; onDone: (m: string, review?: { vehicle: string }) => void }) {
  const [other, setOther] = useState('');
  const { pending, err, run } = useDo((m) => onDone(m));
  const guesses = r.guesses ?? [];
  const rest = cars.filter((c) => !guesses.some((g) => g.vehicle_id === c.id));
  const choose = (vehicle: string, name: string) => void run('turo_review_pick', { id: r.id, vehicle },
    (d) => (d.status === 'review' ? `${name}: remembered. The trip still needs its dates: add it below.` : `${name}: trip added, and remembered for this car's next Turo emails`),
    (d) => { onClose(); if (d.status === 'review') onDone('', { vehicle }); });
  const plate = (p: string | null) => (p ? ` · plate ends ${p.toUpperCase()}` : '');
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: color.scrim }} />
      <View testID="turo-which-car" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '85%', backgroundColor: color.white, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg }}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <H2>Which car is this?</H2>
          <Text style={type.small}>Turo calls it <Text style={{ fontWeight: '700' }}>{r.vehicle_hint ?? 'a car'}</Text>{r.trip_id ? `, trip ${r.trip_id}` : ''}{r.starts_at ? `, ${at(r.starts_at)} to ${at(r.ends_at)}` : ''}{r.guest_name ?? r.guest_first_name ? ` (${r.guest_name ?? r.guest_first_name})` : ''}.</Text>
          {guesses.length > 0 ? <Small>Best guesses first.</Small> : null}
          {guesses.map((g, i) => (
            <Button key={g.vehicle_id} label={`${g.name}${[g.colour?.toLowerCase(), g.plate_end ? `plate ends ${g.plate_end.toUpperCase()}` : null].filter(Boolean).length ? `: ${[g.colour?.toLowerCase(), g.plate_end ? `plate ends ${g.plate_end.toUpperCase()}` : null].filter(Boolean).join(' · ')}` : ''}`}
              variant={i === 0 ? 'primary' : 'outline'} disabled={pending} testID="turo-which-guess" onPress={() => choose(g.vehicle_id, g.name)} />))}
          <Select label={guesses.length ? 'Another car' : 'The car'} testID="turo-which-other" value={other} onChange={setOther} placeholder="Choose the car"
            options={rest.map((c) => [c.id, `${c.name}${c.colour ? `, ${c.colour.toLowerCase()}` : ''}${plate(c.plate_end)}`])} />
          <Button label="This car" disabled={pending || !other} onPress={() => { const c = cars.find((x) => x.id === other); if (c) choose(c.id, c.name); }} />
          {!other ? <Small>Choose the other one first</Small> : null}
          <Button label="Not now" variant="ghost" onPress={onClose} />
          <Err text={err} />
        </ScrollView>
      </View>
    </Modal>
  );
}

/** The page's Turo card: how the emails arrive, Gmail's confirmation code, the emails to check, the last emails. */
export function TuroPanel({ turo, cars, reload, path = '' }: { turo: TuroData; cars: Array<{ id: string; name: string }>; reload: () => void; path?: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const done = (m: string) => { if (m) setMsg(m); reload(); };
  const { pending, err, run } = useDo(done);
  const [open, setOpen] = useState<string | null>(null);
  const [which, setWhich] = useState<string | null>(null);
  const [preset, setPreset] = useState<Record<string, string>>({});
  // To do's "Choose the car" opens the pop-up of that email (?pick=)
  const urlPick = /[?&]pick=([^&#]+)/.exec(path)?.[1] ?? null;
  const [urlDone, setUrlDone] = useState(false);
  const pickCars = turo.candidates ?? cars.map((c) => ({ ...c, colour: null, plate_end: null }));
  const whichId = which ?? (!urlDone && urlPick && turo.review.some((r) => r.id === urlPick && r.pick) ? urlPick : null);
  const whichR = turo.review.find((r) => r.id === whichId);
  return (
    <Card testID="turo-panel" style={{ marginBottom: space.md }}>
      <H2 style={{ marginTop: 0 }}>Turo by email</H2>
      <Small style={{ marginBottom: space.sm }}>Turo has no calendar link. Turo emails rent@carmacars.ca for every trip booked, changed, extended or cancelled; those emails reach us from rent@&apos;s Gmail (or forwarded to {turo.address}) and each one blocks its car here within a minute (the turnaround included). The car is found by itself: nothing to set up per car.{turo.enabled ? '' : ' Turo by email is turned off in Program settings.'}</Small>
      <Small testID="turo-last">{turo.last_email_at ? `Last Turo email ${at(turo.last_email_at)} · ${turo.emails_7d} in 7 days` : 'No Turo email received yet. Set up the Gmail forwarding (Guide, Calendar sync).'}{turo.learned ? ` · ${turo.learned} Turo names and car numbers learned` : ''}</Small>
      {turo.guest_note ? <Small testID="turo-guest-note">{turo.guest_note}</Small> : null}
      {turo.confirmation ? (
        <View testID="gmail-confirmation" style={{ marginVertical: space.sm }}>
          <Text style={type.small}><Text style={{ fontWeight: '700' }}>Gmail forwarding confirmation</Text> received {stop(at(turo.confirmation.received_at))} Confirmation code: <Text selectable style={{ fontWeight: '700' }}>{turo.confirmation.code}</Text></Text>
          <Text style={type.small}>In Gmail (rent@carmacars.ca), Settings, Forwarding and POP/IMAP: type this code and press Verify{turo.confirmation.url ? ', or ' : ''}{turo.confirmation.url ? <Text style={{ color: color.red }} onPress={() => void Linking.openURL(turo.confirmation!.url!)}>open Gmail&apos;s confirmation link</Text> : ''}.</Text>
          <Button label="Done, hide this" variant="ghost" disabled={pending} onPress={() => void run('turo_confirmation_dismiss', { id: turo.confirmation!.id }, 'Hidden')} />
        </View>) : null}
      <View testID="turo-review">
        <H3 style={{ marginTop: space.md, marginBottom: space.sm }}>Turo emails to check ({turo.review.length})</H3>
        {turo.review.length ? <CarList /* order: the longest waiting first */ rows={turo.review}>{(r) => (
          <Card key={r.id} testID="turo-review-item" style={{ marginBottom: space.sm }}>
            <Row style={{ flexWrap: 'wrap' }}><Text style={[type.body, { fontWeight: '700' }]}>{r.subject ?? 'No subject'}</Text><Badge label={r.pick ? 'Which car?' : 'To check'} tone="red" /></Row>
            <Small>{at(r.received_at)}</Small>
            <Small>{r.reason}. Read: {[r.kind, r.trip_id && `trip ${r.trip_id}`, r.vehicle ?? (r.vehicle_hint && `"${r.vehicle_hint}"`), r.starts_at && `${at(r.starts_at)} to ${at(r.ends_at)}`, r.guest_name ?? r.guest_first_name].filter(Boolean).join(', ')}</Small>
            {r.excerpt ? <Small>{r.excerpt}</Small> : null}
            <View style={{ height: space.sm }} />
            {r.pick ? <Button label="Which car is this?" testID="turo-which-open" onPress={() => setWhich(r.id)} /> : null}
            <Button label="Add as a Turo trip" variant={r.pick ? 'outline' : 'primary'} onPress={() => setOpen(open === r.id ? null : r.id)} />
            <Button label="Dismiss" variant="outline" disabled={pending} onPress={() => void run('turo_review_dismiss', { id: r.id }, 'Dismissed')} />
            {open === r.id ? <Appear><TripForm key={preset[r.id] ?? 'x'} cars={cars} email={r.id} initial={{ ...r, vehicle_id: preset[r.id] ?? r.vehicle_id }} onDone={done} /></Appear> : null}
          </Card>)}</CarList>
          : <Small>Nothing to check. Only an email the reader cannot be sure about (which car, the dates, the trip number) waits here.</Small>}
      </View>
      {whichR ? <WhichCar key={whichR.id} r={whichR} cars={pickCars} onClose={() => { setWhich(null); setUrlDone(true); }}
        onDone={(m, review) => { if (review) { setPreset((x) => ({ ...x, [whichR.id]: review.vehicle })); setOpen(whichR.id); } done(m); }} /> : null}
      {turo.log.length > 0 ? (
        <Disclose title={`Last emails (${turo.log.length})`}>
          <View testID="turo-log">{newestFirst(turo.log, 'received_at').map((l) => <Small key={l.id}>{at(l.received_at)} {STATUS[l.status] ?? l.status}{METHOD[l.method] ?? ''}: {l.audit ?? l.reason}</Small>)}</View>
          <Small>Only what was read is kept (the car, dates, trip number, the guest&apos;s name and phone when Turo shows them), never the email itself. The log is kept 90 days.</Small>
        </Disclose>) : null}
      <Err text={err} />
      {msg ? <Small testID="turo-msg">{msg}</Small> : null}
    </Card>
  );
}

/** One car's Turo part: what Turo's emails call it, the optional override, its Turo trips, a trip by hand, and our bookings to block on Turo. */
export function TuroCar({ car, enabled, bookingBase, onDone, open: openHref }: { car: TuroCarData; enabled: boolean; bookingBase: string; onDone: (m: string) => void; open: (href: string) => void }) {
  const link = car.turo.link;
  const ids = car.turo.identities ?? [];
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(link?.listing_name ?? '');
  const [num, setNum] = useState(link?.turo_vehicle_id ?? '');
  const { pending, err, run } = useDo(onDone);
  const onTuro = car.turo.candidate !== false || !!link;
  const bookingLink = (n: string) => <Text style={{ color: color.red }} onPress={() => openHref(`${bookingBase}/${encodeURIComponent(n)}`)}>{n}</Text>;
  return (
    <View testID={`turo-car-${car.id}`}>
      <H3 style={{ marginBottom: space.xs }}>Turo</H3>
      <View testID="turo-learned" style={{ marginBottom: space.sm }}>
        {ids.length ? (
          <View>
            <Small>Turo&apos;s emails call it {ids.map((i) => (i.kind === 'turo_car_id' ? `Turo car ${i.value}` : i.value)).join(', ')}. Learned from its emails.</Small>
            {ids.map((i) => <Button key={i.id} label={`Forget ${i.value}`} variant="outline" disabled={pending} onPress={() => sure(`Forget "${i.value}" for this car? Turo emails are then matched without it.`, () => void run('turo_identity_remove', { id: i.id }, 'Forgotten'), 'Forget')} />)}
          </View>)
          : <Small>{onTuro ? 'Turo emails find this car by themselves (Turo car number, plate, VIN, year, make, model, trim and colour). Nothing to set up.' : 'A sample car: Turo emails match it only if you type its name on Turo below.'}</Small>}
      </View>
      {edit ? (
        <View>
          <Small>Rarely needed: only if Turo&apos;s emails name this car in a way the reader cannot place. Type the name exactly as Turo&apos;s emails show it.</Small>
          <Field label="Name on Turo (optional)" maxLength={120} value={name} onChangeText={setName} placeholder="Mercedes-Benz GLC 2021" />
          <Field label="Turo car number (optional)" keyboardType="number-pad" maxLength={12} value={num} onChangeText={setNum} placeholder="The number at the end of its Turo page address" />
          <Button label="Save" disabled={pending || (!name.trim() && !num.trim())} onPress={() => void run('turo_link_save', { vehicle: car.id, listing_name: name, turo_vehicle_id: num }, 'Saved: Turo emails with this name now go to this car', () => setEdit(false))} />
          {!name.trim() && !num.trim() ? <Small>Enter the name or the number first</Small> : null}
          <Button label="Cancel" variant="ghost" onPress={() => setEdit(false)} />
        </View>)
        : link ? (
          <View>
            <Small>Name on Turo (override): <Text style={{ fontWeight: '700' }}>{link.listing_name ?? `Turo car ${link.turo_vehicle_id}`}</Text>{link.turo_vehicle_id && link.listing_name ? ` · Turo car ${link.turo_vehicle_id}` : ''}{enabled ? '' : ' · Turo by email is off'}</Small>
            <Button label="Change" variant="outline" onPress={() => setEdit(true)} />
            <Button label="Remove" variant="outline" disabled={pending} onPress={() => sure('Remove the typed name? Turo emails are still matched by themselves.', () => void run('turo_link_remove', { vehicle: car.id }, 'Removed'), 'Remove')} />
          </View>)
          : <Button label="Type its name on Turo (optional)" variant="outline" onPress={() => setEdit(true)} />}
      {car.turo.trips.length > 0 ? (
        <View testID="turo-trips" accessibilityLabel={`Turo trips of ${car.name}`}>
          {car.turo.trips.map((t) => (
            <View key={t.id} style={{ marginBottom: space.sm }}>
              <Small>{at(t.starts_at)} to {at(t.ends_at)}: Turo trip {t.trip_id.startsWith('M-') ? '(added by hand)' : t.trip_id}{guestOf(t) ? ` (${guestOf(t)})` : ''}{t.blocked ? '' : ' (block removed by staff)'}</Small>
              <Row>
                {t.guest_phone ? <ContactButtons phone={t.guest_phone} name={t.guest_name ?? t.guest_first_name ?? 'the guest'} testId="turo-guest" /> : null}
                <Button label="Cancelled" variant="ghost" disabled={pending} onPress={() => sure('Cancelled on Turo? This frees the car here.', () => void run('turo_trip_cancel', { id: t.id }, 'Trip cancelled: the car is available again'))} />
              </Row>
            </View>))}
        </View>) : null}
      {onTuro ? <Disclose title="Add a Turo trip"><TripForm carId={car.id} onDone={onDone} /></Disclose> : null}
      {(link || ids.length > 0 || car.turo.trips.length > 0) && (car.turo.block.length > 0 || car.turo.free.length > 0) ? (
        <View testID="turo-block">
          <H3 style={{ marginTop: space.md, marginBottom: space.xs }}>Block on Turo</H3>
          <Small style={{ marginBottom: space.sm }}>Turo cannot read our calendar. Block these dates on the car&apos;s Turo calendar, then tick Done on Turo.</Small>
          {car.turo.block.map((b) => (
            <View key={b.booking_id} testID="turo-block-item" style={{ marginBottom: space.sm }}>
              <Text style={type.small}>{bookingLink(b.booking_number)}: block {at(b.starts_at)} to {at(b.ends_at)}{b.was ? <Text style={{ color: color.red }}> (dates changed: unblock {at(b.was.starts_at)} to {at(b.was.ends_at)} first)</Text> : ''}</Text>
              <Button label="Done on Turo" disabled={pending} onPress={() => void run('turo_block_done', { booking: b.booking_id }, 'Ticked')} />
            </View>))}
          {car.turo.free.map((b) => (
            <View key={b.booking_id} testID="turo-free-item" style={{ marginBottom: space.sm }}>
              <Small>{b.booking_number} ({b.why}): unblock {at(b.starts_at)} to {at(b.ends_at)} on Turo</Small>
              <Button label="Freed on Turo" variant="outline" disabled={pending} onPress={() => void run('turo_unblock_done', { booking: b.booking_id }, 'Ticked')} />
            </View>))}
        </View>) : null}
      <Err text={err} />
    </View>
  );
}

// The ids the screen route sends when a page draws these on their own (the website's CalendarSync draws them itself)
export const TuroPanelClient: ClientComp<{ turo: TuroData; cars: Array<{ id: string; name: string }> }> = ({ p, ctx }) => <TuroPanel turo={p.turo} cars={p.cars} reload={ctx.reload} path={ctx.path} />;
export const TuroCarClient: ClientComp<{ car: TuroCarData; enabled: boolean; bookingBase: string }> = ({ p, ctx }) => <TuroCar car={p.car} enabled={p.enabled} bookingBase={p.bookingBase} onDone={() => ctx.reload()} open={ctx.open} />;
