import { useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { Modal } from '@/ui/modal';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Button, Field, Notice, Small, useReducedMotion } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { Pick, Radio } from '../ssales/parts';
import { SPEND_KINDS, toCents } from './model';
import { FdIcon, failed, Msg, PhotoPick, Seg, Tick, useField, useJobPhoto, useRun, useWork, type IconName, type Picked } from './parts';
import { CarPick } from '../common/car-pick';

// web/src/features/field-portal/AddButton.tsx: the one Add button of the field portal. Money spent, a service record, photos
// of a car, a problem with a car. Money spent goes to Finance to approve and pay back (a To do while the receipt is missing);
// a service record goes on the car, makes its expense line and tells Fleet and Finance.
type Car = { id: string; name: string };
type Booking = { id: string; number: string; vehicle: string };
type What = 'menu' | 'money' | 'service' | 'photos' | 'problem';
type Props = { cars: Car[]; bookings: Booking[]; reportCars: Array<{ id: string; name: string; job: string }>; preps?: Record<string, string>; startOpen?: What | null };
const ITEMS: Array<[string, string]> = [['oil_filter', 'Oil and filter'], ['tire_rotation', 'Tire rotation'], ['brake_inspection', 'Brake inspection'], ['brake_pads_rotors', 'Brake pads and rotors'],
  ['tires', 'New tires'], ['battery', 'Battery'], ['wipers', 'Wiper blades'], ['alignment', 'Wheel alignment'], ['fluids', 'Fluids']];
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const TITLE: Record<What, string> = { menu: 'Add', money: 'Money spent', service: 'Service record', photos: 'Photos of a car', problem: 'A problem with a car' };
const CHOICES: Array<[What, IconName, string, string]> = [
  ['money', 'receipt', 'Money spent', 'Gas, a wash, parts, parking. With the receipt photo.'],
  ['service', 'wrench', 'Service record', 'A service or repair done on a car, with the invoice.'],
  ['photos', 'camera', 'Photos of a car', 'Anything Fleet should see, with a note.'],
  ['problem', 'alert', 'A problem with a car', 'Damage, a warning light, a ticket, lost property.']
];
const why = (t: string | null) => (t ? <Small style={{ marginTop: -space.xs, marginBottom: space.sm }}>{t}</Small> : null);

export const AddButton: ClientComp<Props> = ({ p, ctx }) => {
  const { cars, bookings, reportCars, preps = {}, startOpen = null } = p;
  const reduce = useReducedMotion();
  const [what, setWhat] = useState<What | null>(startOpen);
  const done = () => setWhat(null);
  return (
    <>
      <Pressable testID="add-button" accessibilityRole="button" accessibilityLabel="Add" accessibilityHint="Opens money spent, a service record, photos or a problem" onPress={() => setWhat('menu')}
        style={({ pressed }) => [s.fab, pressed && { backgroundColor: color.redPressed }]}>
        <FdIcon name="plus" tint={color.white} /><Text style={[type.button, { color: color.white }]}>Add</Text>
      </Pressable>
      <Modal visible={!!what} transparent animationType={reduce ? 'none' : 'slide'} onRequestClose={done}>
        <Pressable style={s.back} onPress={done} accessibilityRole="button" accessibilityLabel="Close" />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.wrap} pointerEvents="box-none">
          <View style={s.panel} accessibilityViewIsModal testID="add-sheet">
            <View style={s.head}>
              {what !== 'menu' ? <Pressable onPress={() => setWhat('menu')} accessibilityRole="button" accessibilityLabel="Back" style={s.x}><FdIcon name="back" /></Pressable> : <View style={s.x} />}
              <Text accessibilityRole="header" style={[type.h3, { flex: 1, textAlign: 'center' }]}>{what ? TITLE[what] : ''}</Text>
              <Pressable onPress={done} accessibilityRole="button" accessibilityLabel="Close" style={s.x}><FdIcon name="cross" /></Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              {what === 'menu' ? CHOICES.map(([k, icon, t, sub]) => (
                <Pressable key={k} testID={`add-${k}`} accessibilityRole="button" accessibilityLabel={`${t}. ${sub}`} onPress={() => setWhat(k)} style={({ pressed }) => [s.choice, pressed && { backgroundColor: color.field }]}>
                  <FdIcon name={icon} size={24} />
                  <View style={{ flex: 1 }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{t}</Text><Small>{sub}</Small></View>
                </Pressable>)) : null}
              {what === 'money' ? <MoneyForm cars={cars} bookings={bookings} preps={preps} done={done} ctx={ctx} /> : null}
              {what === 'service' ? <ServiceForm cars={cars} preps={preps} done={done} ctx={ctx} /> : null}
              {what === 'photos' ? <PhotoForm cars={cars} done={done} ctx={ctx} /> : null}
              {what === 'problem' ? (reportCars.length ? <FieldReport vehicles={reportCars} ctx={ctx} /> : <Small>A problem is reported on a car of one of your jobs. You have none in the last days: call the office.</Small>) : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
};

function CarSelect({ cars, value, set, optional }: { cars: Car[]; value: string; set: (v: string) => void; optional?: boolean }) {
  const opts: Array<[string, string]> = [...(optional ? [['', 'No car'] as [string, string]] : []), ...cars.map((c) => [c.id, c.name] as [string, string])];
  return <Pick label={`Car${optional ? ' (if it was for a car)' : ''}`} value={value} options={opts} onChange={set} />;
}

/** Whose money paid for it, always chosen (nothing assumed): own money is paid back to the person. */
function WhoseMoney({ id, value, set, error }: { id: string; value: 'own' | 'company' | null; set: (v: 'own' | 'company') => void; error?: boolean }) {
  return (
    <View testID={`${id}-whose`} accessibilityRole="radiogroup" accessibilityLabel="Whose money?" style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>Whose money?</Text>
      {([['own', 'My own money (pay me back)'], ['company', 'Company card/cash']] as const).map(([v, l]) => <Radio key={v} label={l} on={value === v} onPress={() => set(v)} testID={`${id}-whose-${v}`} />)}
      {error ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>Choose whose money it was.</Text> : null}
    </View>
  );
}

const Two = ({ a, b }: { a: ReactNode; b: ReactNode }) => <View style={{ flexDirection: 'row', gap: space.sm }}><View style={{ flex: 1 }}>{a}</View><View style={{ flex: 1 }}>{b}</View></View>;

function MoneyForm({ cars, bookings, preps, done, ctx }: { cars: Car[]; bookings: Booking[]; preps: Record<string, string>; done: () => void; ctx: ClientCtx }) {
  const [kind, setKind] = useState('gas');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [hst, setHst] = useState('');
  const [car, setCar] = useState(cars[0]?.id ?? '');
  const [booking, setBooking] = useState('');
  const [paid, setPaid] = useState<'own' | 'company' | null>(null);
  const [paidErr, setPaidErr] = useState(false);
  const [file, setFile] = useState<Picked | null>(null);
  const { pending, msg, run, setMsg } = useRun(ctx);
  const send = useWork();
  const carBookings = bookings.filter((b) => b.vehicle === car);
  const save = () => {
    const a = toCents(amount);
    if (!a) { setMsg({ ok: false, text: 'Enter the amount, for example 45.00.' }); return; }
    if (!paid) { setPaidErr(true); setMsg({ ok: false, text: 'Choose whose money it was: your own (paid back to you) or the company card or cash.' }); return; }
    void run(() => send('spend_add', { kind, description: desc || SPEND_KINDS.find((k) => k[0] === kind)?.[1], amount_cents: a, hst_cents: toCents(hst) ?? 0, vehicle: car || null,
      booking: booking || null, paid_with: paid, spent_on: today(), prep: preps[car] ?? null }, file), `Sent to Finance.${paid === 'own' ? ' Once approved, it is paid back with your pay.' : ''}${file ? '' : ' Add the receipt photo soon: it is on your To do.'}`, () => setTimeout(done, 900));
  };
  return (
    <View testID="money-form">
      <Pick label="What for" value={kind} options={SPEND_KINDS} onChange={setKind} />
      <Field label="What you bought" value={desc} maxLength={300} onChangeText={setDesc} placeholder="For example: a full tank" />
      <Two a={<Field label="Amount before tax ($)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />} b={<Field label="HST ($, if any)" value={hst} onChangeText={setHst} keyboardType="decimal-pad" />} />
      <CarSelect cars={cars} value={car} set={(v) => { setCar(v); setBooking(''); }} optional />
      {carBookings.length > 0 ? <Pick label="Booking (if it was for a rental)" value={booking} options={[['', 'No booking'], ...carBookings.map((b) => [b.id, b.number] as [string, string])]} onChange={setBooking} /> : null}
      <WhoseMoney id="money" value={paid} set={(v) => { setPaid(v); setPaidErr(false); }} error={paidErr} />
      <PhotoPick file={file} set={setFile} label="Photo of the receipt" pdf testId="money-receipt" />
      <Button label={pending ? 'Sending' : 'Send to Finance'} busy={pending} onPress={save} testID="money-save" />
      <Msg m={msg} />
    </View>
  );
}

function ServiceForm({ cars, preps, done, ctx }: { cars: Car[]; preps: Record<string, string>; done: () => void; ctx: ClientCtx }) {
  const [car, setCar] = useState(cars[0]?.id ?? '');
  const [items, setItems] = useState<string[]>([]);
  const [what, setWhat] = useState('');
  const [shop, setShop] = useState('');
  const [km, setKm] = useState('');
  const [cost, setCost] = useState('');
  const [hst, setHst] = useState('');
  const [paid, setPaid] = useState<'own' | 'company' | null>(null);
  const [paidErr, setPaidErr] = useState(false);
  const [file, setFile] = useState<Picked | null>(null);
  const { pending, msg, run, setMsg } = useRun(ctx);
  const send = useWork();
  const save = () => {
    if ((toCents(cost) ?? 0) > 0 && !paid) { setPaidErr(true); setMsg({ ok: false, text: 'Choose whose money paid for it.' }); return; }
    void run(() => send('service_add', { vehicle: car, items, what: what || ITEMS.filter(([v]) => items.includes(v)).map(([, l]) => l).join(', '), shop, odometer_km: km ? Number(km) : null,
      cost_cents: toCents(cost) ?? 0, hst_cents: toCents(hst) ?? 0, paid_with: paid ?? 'company', prep: preps[car] ?? null }, file), 'Recorded on the car. Fleet and Finance are told.', () => setTimeout(done, 900));
  };
  return (
    <View testID="service-form">
      <CarSelect cars={cars} value={car} set={setCar} />
      <Text style={[type.label, { marginBottom: space.xs }]}>What was done (tick what applies; any other repair: say it below)</Text>
      {ITEMS.map(([v, l]) => <Tick key={v} on={items.includes(v)} label={l} onPress={() => setItems(items.includes(v) ? items.filter((x) => x !== v) : [...items, v])}><Text style={type.body}>{l}</Text></Tick>)}
      <Field label="In your words" value={what} maxLength={300} onChangeText={setWhat} placeholder="For example: oil change, front pads" />
      <Field label="Where" value={shop} maxLength={200} onChangeText={setShop} placeholder="The shop's name and street" />
      <Field label="Odometer (km)" value={km} keyboardType="number-pad" onChangeText={(x) => setKm(x.replace(/\D/g, ''))} />
      <Two a={<Field label="Cost before tax ($)" value={cost} onChangeText={setCost} keyboardType="decimal-pad" />} b={<Field label="HST ($)" value={hst} onChangeText={setHst} keyboardType="decimal-pad" />} />
      {(toCents(cost) ?? 0) > 0 ? <WhoseMoney id="service" value={paid} set={(v) => { setPaid(v); setPaidErr(false); }} error={paidErr} /> : null}
      <PhotoPick file={file} set={setFile} label="Photo of the invoice" pdf testId="service-invoice" />
      <Button label={pending ? 'Saving' : 'Record the service'} busy={pending} disabled={!car} onPress={save} testID="service-save" />
      {why(!car ? 'Choose the car first' : null)}
      <Msg m={msg} />
    </View>
  );
}

function PhotoForm({ cars, done, ctx }: { cars: Car[]; done: () => void; ctx: ClientCtx }) {
  const [car, setCar] = useState(cars[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<Picked | null>(null);
  const { pending, msg, run } = useRun(ctx);
  const send = useWork();
  return (
    <View>
      <CarSelect cars={cars} value={car} set={setCar} />
      <PhotoPick file={file} set={setFile} />
      <Field label="Note" value={note} maxLength={200} onChangeText={setNote} placeholder="What it shows" />
      <Button label={pending ? 'Saving' : 'Save the photo'} busy={pending} disabled={!file || !car} onPress={() => void run(() => send('car_photo', { vehicle: car, note }, file), 'Saved on the car.', () => setTimeout(done, 900))} />
      {why(!file || !car ? (!file ? 'Choose the file first' : 'Choose the car first') : null)}
      <Msg m={msg} />
    </View>
  );
}

// web/src/features/field/FieldReport.tsx: a car of today's jobs, what happened, details, photos (up to 10; required for
// damage), and for a collision whether anyone is hurt (yes: "Call 911 now" above everything).
const WHAT: Array<[string, string]> = [['new_damage', 'New damage found'], ['warning_light', 'Warning light'], ['collision', 'Collision while I was driving'],
  ['ticket_or_toll', 'Ticket or toll while I was driving'], ['lost_property', 'Lost property found'], ['other', 'Something else']];

function FieldReport({ vehicles, ctx }: { vehicles: Array<{ id: string; name: string; job: string }>; ctx: ClientCtx }) {
  const { act } = useField();
  const shoot = useJobPhoto();
  const [vehicle, setVehicle] = useState(vehicles[0]?.id ?? '');
  const [what, setWhat] = useState('');
  const [details, setDetails] = useState('');
  const [hurt, setHurt] = useState<boolean | null>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const job = vehicles.find((v) => v.id === vehicle)?.job ?? '';
  const add = async () => {
    if (!job || photos.length >= 10) return;
    setSending(true);
    const r = await shoot(job, { seq: 700 + photos.length, shot: 'report', mode: 'raw' });
    setSending(false);
    if (r.ok) setPhotos((x) => [...x, r.key]); else if (r.message) setMsg({ ok: false, text: r.message });
  };
  const sendIt = async () => {
    setPending(true);
    const r = await act('report', { vehicle, what, details: details.trim(), anyone_hurt: what === 'collision' ? hurt === true : null, photos });
    setPending(false);
    setMsg(r.ok ? { ok: true, text: 'Sent. Fleet has it now; for a collision an Admin is told at once.' } : { ok: false, text: failed(r) });
    if (r.ok) ctx.reload();
  };
  if (msg?.ok) return <View testID="report-sent"><Notice tone="ok">{msg.text}</Notice></View>;
  const off = !what ? 'Choose what happened first' : details.trim().length < 10 ? 'Fill in the details first (10 characters or more)' : null;
  return (
    <View testID="field-report">
      {what === 'collision' && hurt ? <Notice tone="bad" title="Call 911 now. Then call CarmaCars." /> : null}
      <CarPick label="Car" value={vehicle} options={vehicles.map((v) => [v.id, v.name] as [string, string])} onChange={setVehicle} />
      <Text style={[type.label, { marginBottom: space.xs }]}>What happened</Text>
      {WHAT.map(([k, l]) => <Button key={k} label={l} variant={what === k ? 'primary' : 'outline'} onPress={() => setWhat(k)} testID={`what-${k}`} />)}
      {what === 'collision' ? <>
        <Text style={[type.label, { marginBottom: space.xs }]}>Is anyone hurt?</Text>
        <Seg label="Is anyone hurt?" value={hurt === null ? null : hurt ? 'y' : 'n'} set={(v) => setHurt(v === 'y')} items={[['y', 'Yes'], ['n', 'No']]} />
      </> : null}
      <Field label="Details" value={details} maxLength={2000} multiline onChangeText={setDetails} testID="report-details" />
      <Small>{photos.length} photo(s){what === 'new_damage' ? '; at least one for damage' : ''}.</Small>
      <Button label={sending ? 'Sending' : 'Take a photo'} variant="outline" busy={sending} onPress={() => void add()} testID="report-photo" />
      {msg && !msg.ok ? <Notice tone="bad">{msg.text}</Notice> : null}
      <Button label={pending ? 'Sending' : 'Send the report'} busy={pending} disabled={sending || !!off} onPress={() => void sendIt()} testID="report-send" />
      {why(off)}
    </View>
  );
}

const s = StyleSheet.create({
  fab: { minHeight: TOUCH + 8, borderRadius: radius.pill, backgroundColor: color.red, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.xl, marginVertical: space.md },
  back: { ...StyleSheet.absoluteFill, backgroundColor: color.scrim },
  wrap: { flex: 1, justifyContent: 'flex-end' },
  panel: { backgroundColor: color.white, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: space.xxl, maxHeight: '92%' },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: space.md },
  x: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: TOUCH + 16, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, marginBottom: space.sm }
});
