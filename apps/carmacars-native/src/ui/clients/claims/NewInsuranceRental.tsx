// Mirrors web/src/features/insurance/NewInsuranceRental.tsx: Insurance replacements, Add (5120); saved as a draft as it is typed.
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Appear, Button, Card, Check, Field, H2, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { DateTime, Pick, Status, confirmAsk, useCall } from './_ui';
import { PARSED_LABEL, instantOfTorontoInput, type Parsed } from './web';
import { CarPick } from '../common/car-pick';

type Car = { id: string; name: string; plate: string | null; retired: boolean };
type Insurer = { id: string; name: string; claims_phone?: string | null; adjusters?: Array<{ id: string; name: string | null; email: string | null; phone: string | null }> | null };
export type InsF = Partial<Record<'renter_name' | 'renter_phone' | 'renter_email' | 'insurer_id' | 'insurer_name' | 'claim_number' | 'adjuster_name' | 'adjuster_email' | 'adjuster_phone'
  | 'pickup_at' | 'return_at' | 'car_mode' | 'vehicle_id' | 'car_year' | 'car_make' | 'car_model' | 'car_plate' | 'daily_rate' | 'total' | 'rate_typed' | 'authorized_days' | 'pays' | 'bypass' | 'notes' | 'authorized_vehicle' | 'insurer_phone' | 'at_fault' | 'rental_budget'
  /** REQ-994: the request or offer this rental replaces (it closes on Add, the renter told nothing about it) */
  | 'from_booking', string>>;
export interface InsDraft { id: string; data: { form?: string; f?: InsF } }

const money = (s: string | undefined) => { const n = Number(String(s ?? '').replace(/[$,\s]/g, '')); return s && Number.isFinite(n) ? Math.round(n * 100) : undefined; };
const NEW = '__new__';
/** Whole days between two Toronto date-times as typed, a started day counting as a day (as the database counts them). */
function rentalDaysOf(from?: string, to?: string): number {
  const a = instantOfTorontoInput(from); const b = instantOfTorontoInput(to);
  if (!a || !b) return 0;
  const ms = new Date(b).getTime() - new Date(a).getTime();
  return ms > 0 ? Math.max(1, Math.ceil(ms / 86_400_000)) : 0;
}
/** The other figure: a rate typed gives the total (rate times days), a total typed gives the rate (total over days, to the cent). */
function fillOther(typed: string, days: number, want: 'rate' | 'total'): string {
  const c = money(typed);
  if (c === undefined || !days) return '';
  return ((want === 'total' ? c * days : Math.round(c / days)) / 100).toFixed(2);
}

export const NewInsuranceRental: ClientComp<{ cars: Car[]; insurers: Insurer[]; base: '/admin' | '/staff'; draft: InsDraft | null; seed?: InsF | null }> = ({ p, ctx }) => {
  const { cars, insurers, base, draft, seed } = p;
  const { busy: pending, fn } = useCall();
  const [f, setF] = useState<InsF>(() => ({ car_mode: 'fleet', pays: 'insurer', ...(seed ?? {}), ...(draft?.data.f ?? {}) }));
  const [err, setErr] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ found: Parsed; ai: boolean } | null>(null);
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const idRef = useRef<string | null>(draft?.id ?? null);
  const first = useRef(JSON.stringify(f));
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const set = (k: keyof InsF) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const outside = f.car_mode === 'outside';
  // REQ-1207: picking the insurer fills its claims phone; picking a saved adjuster fills the email and phone
  const adjusters = insurers.find((i) => i.id === f.insurer_id)?.adjusters ?? [];
  const pickInsurer = (v: string) => { const i = insurers.find((x) => x.id === v); setF((x) => ({ ...x, insurer_id: v, ...(i?.claims_phone && !x.insurer_phone ? { insurer_phone: i.claims_phone } : {}) })); };
  const pickAdjuster = (v: string) => { const a = adjusters.find((x) => x.id === v); if (a) setF((x) => ({ ...x, adjuster_name: a.name ?? a.email ?? '', adjuster_email: a.email ?? x.adjuster_email, adjuster_phone: a.phone ?? x.adjuster_phone })); };
  // off the calendar and owner notices: always for a car not in the fleet; a choice for a fleet car (off by default)
  const bypass = outside || f.bypass === 'yes';
  // REQ-604: the rate a day or the total for the rental; the one typed fills the other over the days of the dates
  const days = rentalDaysOf(f.pickup_at, f.return_at);
  const setRate = (v: string) => setF((x) => ({ ...x, rate_typed: 'rate', daily_rate: v, total: fillOther(v, days, 'total') }));
  const setTotal = (v: string) => setF((x) => ({ ...x, rate_typed: 'total', total: v, daily_rate: fillOther(v, days, 'rate') }));

  // the draft, saved 1.5 s after the last change, one save at a time, each with the latest id
  const save = () => {
    const title = [f.renter_name, f.claim_number ? `claim ${f.claim_number}` : null].filter(Boolean).join(', ') || 'Insurance replacement';
    const data = { form: 'insurer', f };
    const run = queue.current.then(async () => {
      const r = await fn<{ id: string; updated_at: string }>('claims.draftSave', { id: idRef.current, kind: 'rental', data, title });
      if (r.ok) { idRef.current = r.data.id; setDraftId(r.data.id); setSavedAt(r.data.updated_at); }
      return r;
    });
    queue.current = run.catch(() => undefined);
    return run;
  };
  const key = JSON.stringify(f);
  useEffect(() => {
    if (key === first.current) return;
    if (!(f.renter_name ?? '').trim() && !(f.claim_number ?? '').trim()) return;
    const t = setTimeout(() => { void save(); }, 1500);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const read = async () => {
    setErr(null);
    const r = await fn<{ found: Parsed; ai: boolean }>('claims.insuranceParse', { text, insurers: insurers.map((i) => i.name) });
    if (!r.ok) { setErr(r.message); return; }
    setFound(r.data);
  };
  const use = () => {
    if (!found) return;
    const q = found.found;
    const ins = q.insurer_name ? insurers.find((i) => i.name.toLowerCase() === q.insurer_name!.toLowerCase()) : undefined;
    setF((x) => ({ ...x,
      ...(q.renter_name ? { renter_name: q.renter_name } : {}), ...(q.renter_phone ? { renter_phone: q.renter_phone } : {}), ...(q.renter_email ? { renter_email: q.renter_email } : {}),
      ...(q.claim_number ? { claim_number: q.claim_number } : {}),
      ...(ins ? { insurer_id: ins.id, insurer_name: '' } : q.insurer_name ? { insurer_id: NEW, insurer_name: q.insurer_name } : {}),
      ...(q.adjuster_name ? { adjuster_name: q.adjuster_name } : {}), ...(q.adjuster_email ? { adjuster_email: q.adjuster_email } : {}), ...(q.adjuster_phone ? { adjuster_phone: q.adjuster_phone } : {}),
      ...(q.pickup_date ? { pickup_at: `${q.pickup_date}T10:00` } : {}), ...(q.return_date ? { return_at: `${q.return_date}T10:00` } : {}),
      ...(q.authorized_days ? { authorized_days: String(q.authorized_days) } : {}), ...(q.daily_rate_cents ? { daily_rate: (q.daily_rate_cents / 100).toFixed(2) } : {}),
      ...(q.car_make ? { car_mode: 'outside', car_year: q.car_year ? String(q.car_year) : x.car_year, car_make: q.car_make, car_model: q.car_model ?? x.car_model, car_plate: q.car_plate ?? x.car_plate } : {}) }));
    setFound(null);
    setText('');
  };

  const submit = async () => {
    setErr(null);
    const from = instantOfTorontoInput(f.pickup_at); const to = instantOfTorontoInput(f.return_at);
    if (!(f.renter_name ?? '').trim()) { setErr('Type the renter\'s name.'); return; }
    if (!f.insurer_id || (f.insurer_id === NEW && !(f.insurer_name ?? '').trim())) { setErr('Choose the insurer, or Not listed and type its name.'); return; }
    if (!(f.claim_number ?? '').trim()) { setErr('Type the claim number.'); return; }
    if (!from || !to) { setErr('Give the pickup and the return.'); return; }
    if (!outside && !f.vehicle_id) { setErr('Choose the car, or Not in the fleet and type it.'); return; }
    if (outside && !(f.car_year && f.car_make && f.car_model)) { setErr('The car not in the fleet: its year, make and model (the plate when known).'); return; }
    const r = await fn<{ booking_number: string }>('claims.insurerRentalCreate', { p: {
      renter_name: f.renter_name, renter_phone: f.renter_phone || undefined, renter_email: f.renter_email || undefined,
      ...(f.insurer_id === NEW ? { insurer_name: f.insurer_name } : { insurer_id: f.insurer_id }), claim_number: f.claim_number,
      adjuster_name: f.adjuster_name || undefined, adjuster_email: f.adjuster_email || undefined, adjuster_phone: f.adjuster_phone || undefined,
      pickup_at: from, return_at: to, authorized_vehicle: f.authorized_vehicle || undefined, insurer_phone: f.insurer_phone || undefined, at_fault: f.at_fault || undefined, rental_budget_cents: money(f.rental_budget),
      ...(outside ? { car: { year: Number(f.car_year), make: f.car_make, model: f.car_model, plate: f.car_plate || undefined } } : { vehicle_id: f.vehicle_id }),
      ...(f.rate_typed === 'total' ? { total_cents: money(f.total) } : { daily_rate_cents: money(f.daily_rate) }), authorized_days: f.authorized_days ? Number(f.authorized_days) : undefined, pays: f.pays, bypass, notes: f.notes || undefined,
      ...(f.from_booking ? { from_booking: f.from_booking } : {}), ...(idRef.current ? { draft_id: idRef.current } : {}) } });
    if (!r.ok) { setErr(r.message); return; }
    ctx.open(`${base}/insurance-replacements/${encodeURIComponent(r.data.booking_number)}?added=1`);
  };
  const discard = async () => {
    if (!draftId) return;
    if (!(await confirmAsk('Discard this unfinished rental? You can restore it from its link afterwards.'))) return;
    await fn('claims.draftClose', { id: draftId });
    ctx.open(`${base}/insurance-replacements/new`);
  };
  const field = (k: keyof InsF, label: string, o: { kb?: 'default' | 'phone-pad' | 'email-address' | 'number-pad' | 'decimal-pad'; hint?: string; req?: boolean } = {}) => (
    <Field label={`${label}${o.req ? ' *' : ''}`} value={f[k] ?? ''} onChangeText={set(k)} keyboardType={o.kb} autoCapitalize={o.kb === 'email-address' ? 'none' : undefined} help={o.hint} testID={`ins-${k}`} />);

  return (
    <Appear><View testID="ins-form">
      {f.from_booking ? <View testID="ins-switch-note" style={{ marginBottom: space.md }}><Status s={{ ok: true, text: `Switching ${f.from_booking}: the renter, car and dates come from it. When you add the rental, ${f.from_booking} closes and the renter gets nothing about it; they get the new rental's agreement to sign. Nothing goes to the insurer.` }} /></View> : null}
      <Card style={{ marginBottom: space.md }}>
        <H2>Paste text</H2>
        <Field label="The adjuster's email or the claim notice" value={text} onChangeText={setText} multiline placeholder="Paste it here: the fields fill themselves after you check them." testID="ins-paste" />
        <Button variant="outline" label="Read it" onPress={() => void read()} disabled={pending || text.trim().length < 10} hint={text.trim().length < 10 ? 'Paste the adjuster\'s email or the claim notice first' : undefined} testID="ins-read" />
        {found ? (
          <View testID="ins-found">
            {Object.keys(found.found).length ? <>
              <Small><Text style={{ fontWeight: '700' }}>Found{found.ai ? ' (some by AI)' : ''}.</Text> Check each value, then use them. Nothing is saved until you add the rental.</Small>
              {(Object.entries(found.found) as Array<[keyof Parsed, unknown]>).map(([k, v]) => <Small key={k}>{PARSED_LABEL[k]}: {k === 'daily_rate_cents' ? `$${(Number(v) / 100).toFixed(2)}` : String(v)}</Small>)}
              <Button label="Use these" onPress={use} testID="ins-use" />
              <Button variant="ghost" label="Not now" onPress={() => setFound(null)} />
            </> : <Small>Nothing recognisable was found. Type the fields below.</Small>}
          </View>) : null}
      </Card>

      <Card style={{ marginBottom: space.md }}>
        <H2>Renter and claim</H2>
        {field('renter_name', 'Renter\'s name', { req: true })}
        {field('renter_phone', 'Renter\'s phone', { kb: 'phone-pad' })}
        {field('renter_email', 'Renter\'s email', { kb: 'email-address', hint: 'Optional: without one, the renter gets no email.' })}
        <Pick label="Insurer *" value={f.insurer_id ?? ''} onChange={pickInsurer} testID="ins-insurer_id" options={[['', 'Choose'], ...insurers.map((i) => [i.id, i.name] as [string, string]), [NEW, 'Not listed (type it)']]} />
        {f.insurer_id === NEW ? field('insurer_name', 'The insurer\'s name', { req: true }) : null}
        {field('claim_number', 'Claim number', { req: true })}
        {field('insurer_phone', 'The insurer\'s claims phone', { kb: 'phone-pad', hint: 'Saved for this insurer\'s next claims.' })}
        {adjusters.length ? <Pick label="Saved adjuster" value={adjusters.find((a) => (a.name ?? a.email) === f.adjuster_name)?.id ?? ''} onChange={pickAdjuster} testID="ins-adjuster-pick" options={adjusters.map((a) => [a.id, a.name ?? a.email ?? ''] as [string, string])} /> : null}
        {field('adjuster_name', 'Adjuster')}
        {field('adjuster_email', 'Adjuster\'s email', { kb: 'email-address' })}
        {field('adjuster_phone', 'Adjuster\'s phone (with the extension)', { kb: 'phone-pad' })}
        <Pick label="The renter at fault" value={f.at_fault ?? ''} onChange={set('at_fault')} testID="ins-at_fault" options={[['', 'Not recorded'], ['yes', 'At fault'], ['no', 'Not at fault'], ['unknown', 'Not known yet']]} />
      </Card>

      <Card style={{ marginBottom: space.md }}>
        <H2>Car and dates</H2>
        <DateTime label="Pickup *" value={f.pickup_at ?? ''} onChange={set('pickup_at')} testID="ins-pickup_at" />
        <DateTime label="Return *" value={f.return_at ?? ''} onChange={set('return_at')} testID="ins-return_at" />
        <Small style={{ marginBottom: space.md }}>As authorized: extend it later from the rental.</Small>
        <Pick label="The car" value={outside ? 'outside' : 'fleet'} onChange={(v) => setF((x) => ({ ...x, car_mode: v }))} testID="ins-car" options={[['fleet', 'A car of the fleet'], ['outside', 'Not in the fleet (type it)']]} />
        {!outside ? <CarPick label="Car *" value={f.vehicle_id ?? ''} onChange={set('vehicle_id')} testID="ins-vehicle_id" options={[['', 'Choose'], ...cars.filter((c) => !c.retired).map((c) => [c.id, `${c.name}${c.plate ? ` (${c.plate})` : ''}`] as [string, string])]} />
          : <>{field('car_year', 'Year', { kb: 'number-pad', req: true })}{field('car_make', 'Make', { req: true })}{field('car_model', 'Model', { req: true })}{field('car_plate', 'Plate', { hint: 'Optional: add it later from the rental.' })}</>}
        <Field label="The insurer pays a day ($)" value={f.daily_rate ?? ''} onChangeText={setRate} keyboardType="decimal-pad" help={outside ? 'Or type the total. Empty: type the invoice lines later.' : 'Or type the total. Empty: the insurer\'s rate sheet.'} testID="ins-daily_rate" />
        <Field label="Or the total for the rental ($)" value={f.total ?? ''} onChangeText={setTotal} keyboardType="decimal-pad" help={days ? `${days} day${days === 1 ? '' : 's'} from the dates.` : 'Give the dates first.'} testID="ins-total" />
        {field('authorized_days', 'Days authorized', { kb: 'number-pad' })}
        {field('authorized_vehicle', 'Vehicle the insurer authorized', { hint: 'Empty: the car driven. The insurer\'s paperwork names this one; the owner of the car driven is paid.' })}
        {field('rental_budget', 'The policy\'s rental budget ($)', { kb: 'decimal-pad' })}
        <Pick label="The insurer pays" value={f.pays ?? 'insurer'} onChange={set('pays')} testID="ins-pays" options={[['insurer', 'The rental and the fees'], ['split', 'The rental only']]} />
        <View testID="ins-bypass-label"><Check sw label={`Off the calendar and owner notices${outside ? ': always, for a car not in the fleet' : ''}`} on={bypass} onChange={(v) => { if (!outside) setF((x) => ({ ...x, bypass: v ? 'yes' : 'no' })); }} testID="ins-bypass" /></View>
        <Field label="Notes" value={f.notes ?? ''} onChangeText={set('notes')} testID="ins-notes" />
      </Card>

      {err ? <View testID="ins-error"><Status s={{ ok: false, text: err }} /></View> : null}
      <Button label={f.from_booking ? 'Switch and add the rental' : 'Add the rental'} onPress={() => void submit()} disabled={pending} testID="ins-submit" />
      <Button variant="outline" label="Save draft" onPress={() => void save()} disabled={pending} testID="ins-save-draft" />
      {draftId ? <Button variant="outline" label="Discard" onPress={() => void discard()} disabled={pending} testID="ins-discard" /> : null}
      <Text testID="ins-draft-status" accessibilityLiveRegion="polite" style={[type.small, { color: color.muted }]}>{savedAt ? `Saved as a draft at ${new Date(savedAt).toLocaleTimeString('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' })}.` : 'Saved as a draft as you type.'}</Text>
    </View></Appear>
  );
};
