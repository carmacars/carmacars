import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { color, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, Field, Notice, Row, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp } from '../types';
import { Line, Section, Seg, Select, pickPhotos, useCall, useRun, type Picked, type Res } from './parts';
import { RateFields, ratePayload, ratesEmpty, type RateCheck } from './rates';
import { uploadDoc } from './vehicle';
import { VinScan } from '../fleet/VinScan';

// Supply (REQ-842): Add a car (web/src/features/supply/AddCarForm.tsx, with the VIN entry of features/vin/VinEntry.tsx) and
// Show or hide sample cars (SampleCarsToggle.tsx). The VIN rules below are copies of vin/vin.ts and vin/entry.ts (pure).

// ---------------------------------------------------------------- vin/vin.ts and vin/entry.ts (copies)
type DecodedCar = { year: number | null; make: string | null; model: string | null; trim: string | null; body: string | null; fuel: string | null; drivetrain: string | null;
  transmission: string | null; doors: number | null; seats: number | null; engine: string | null; trim_candidates?: string[] | null; body_class?: string | null };
type RateHint = { daily_cents: number; source: string; text: string };
type VinFacts = { vin: string; decode: DecodedCar | null; taken: { vehicle_id: string; name: string; supply: string; retired: boolean } | null;
  class: { class: string; why: string } | null; rates: RateHint | null };
type CarEdits = { year?: string; make?: string; model?: string; trim?: string; fuel?: string };
type VinValue = { mode: 'vin' | 'plate' | 'none'; vin: string; plate: string; facts: VinFacts | null; edits: CarEdits; colour: string; class: string; classSource: 'inferred' | 'person'; classWhy: string | null; rate: RateHint | null };
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
const cleanVin = (v: string) => (v ?? '').toUpperCase().replace(/[\s-]/g, '');
const VALUE: Record<string, number> = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
const WEIGHT = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
function checkOk(vin: string): boolean {
  let sum = 0;
  for (let i = 0; i < 17; i++) { const c = vin[i]!; sum += (/\d/.test(c) ? Number(c) : VALUE[c]!) * WEIGHT[i]!; }
  const m = sum % 11;
  return vin[8] === (m === 10 ? 'X' : String(m));
}
type VinState = { kind: 'empty' } | { kind: 'typing'; length: number } | { kind: 'bad_chars'; chars: string[] } | { kind: 'too_long'; length: number } | { kind: 'check_digit' | 'ok'; vin: string };
function vinState(raw: string): VinState {
  const v = cleanVin(raw);
  if (!v) return { kind: 'empty' };
  const bad = [...new Set(v.replace(/[A-HJ-NPR-Z0-9]/g, '').split('').filter(Boolean))];
  if (bad.length) return { kind: 'bad_chars', chars: bad };
  if (v.length < 17) return { kind: 'typing', length: v.length };
  if (v.length > 17) return { kind: 'too_long', length: v.length };
  return VIN_RE.test(v) && checkOk(v) ? { kind: 'ok', vin: v } : { kind: 'check_digit', vin: v };
}
function vinMessage(s: VinState): string | null {
  switch (s.kind) {
    case 'empty': return null;
    case 'typing': return `${s.length} of 17 characters`;
    case 'too_long': return `A VIN has 17 characters; this one has ${s.length}. Check for an extra character.`;
    case 'bad_chars': {
      const map: Record<string, string> = { I: '1', O: '0', Q: '0' };
      const hints = s.chars.filter((c) => map[c]).map((c) => `${c} is probably ${map[c]}`);
      return hints.length ? `VINs never use I, O or Q: ${hints.join(', ')}.` : `A VIN has only letters and digits: remove ${s.chars.map((c) => `"${c}"`).join(', ')}.`;
    }
    case 'check_digit': return 'This VIN does not add up: one character may be misread (0 and D, 1 and L, 5 and S, 8 and B are the usual ones). Check it against the ownership permit. You can still save it.';
    case 'ok': return null;
  }
}
const FUEL_WORDS: Record<string, string> = { gasoline: 'Gas', diesel: 'Diesel', hybrid: 'Hybrid', plug_in_hybrid: 'Plug-in hybrid', electric: 'Electric' };
const carName = (c: Partial<DecodedCar>) => [c.year, c.make, c.model, c.trim].filter((x) => x !== null && x !== undefined && String(x).trim() !== '').join(' ');
const detailLine = (c: Partial<DecodedCar>) => [c.body, c.seats ? `${c.seats} seats` : '', c.doors ? `${c.doors} doors` : '', c.fuel ? FUEL_WORDS[c.fuel] ?? c.fuel : '', c.drivetrain, c.transmission, c.engine].filter((x) => x && String(x).trim()).join(' · ');
const COLOURS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: 'Black', hex: '#111111' }, { name: 'White', hex: '#f6f6f4' }, { name: 'Grey', hex: '#7b7f85' }, { name: 'Silver', hex: '#c4c7cc' },
  { name: 'Blue', hex: '#1f4fa3' }, { name: 'Red', hex: '#b3202a' }, { name: 'Green', hex: '#2f6b3a' }, { name: 'Brown', hex: '#6b4a2f' },
  { name: 'Beige', hex: '#d8c8a8' }, { name: 'Gold', hex: '#c8a24a' }, { name: 'Orange', hex: '#e06a1b' }, { name: 'Yellow', hex: '#f2c81f' }, { name: 'Purple', hex: '#5d3b8a' }];
const yearChoices = () => { const top = new Date().getFullYear() + 1; return Array.from({ length: top - 1989 }, (_, i) => top - i); };
const MAKES: readonly string[] = ['Acura', 'Alfa Romeo', 'Aston Martin', 'Audi', 'Bentley', 'BMW', 'Buick', 'Cadillac', 'Chevrolet', 'Chrysler', 'Dodge', 'Ferrari', 'FIAT', 'Ford', 'Genesis',
  'GMC', 'Honda', 'Hyundai', 'Infiniti', 'Jaguar', 'Jeep', 'Kia', 'Lamborghini', 'Land Rover', 'Lexus', 'Lincoln', 'Lucid', 'Maserati', 'Mazda', 'McLaren',
  'Mercedes-Benz', 'MINI', 'Mitsubishi', 'Nissan', 'Polestar', 'Porsche', 'Ram', 'Rivian', 'Rolls-Royce', 'Subaru', 'Tesla', 'Toyota', 'Volkswagen', 'Volvo'];
const CLASS_LABEL: Record<string, string> = { economy: 'Economy', standard: 'Standard', premium: 'Premium', suv: 'SUV', luxury: 'Luxury', exotic: 'Exotic' };
const emptyVin = (): VinValue => ({ mode: 'vin', vin: '', plate: '', facts: null, edits: {}, colour: '', class: 'standard', classSource: 'inferred', classWhy: null, rate: null });
function effectiveCar(v: VinValue): Partial<DecodedCar> {
  const d = v.facts?.decode, e = v.edits;
  return { ...(d ?? {}), year: e.year ? Number(e.year) : d?.year ?? null, make: e.make ?? d?.make ?? null, model: e.model ?? d?.model ?? null, trim: e.trim !== undefined ? e.trim || null : d?.trim ?? null, fuel: e.fuel ?? d?.fuel ?? null };
}
const decoded = (v: VinValue) => v.mode === 'vin' && !!v.facts?.decode;
function vinProblem(v: VinValue): string | null {
  if (v.mode === 'vin' && vinState(v.vin).kind !== 'ok' && vinState(v.vin).kind !== 'check_digit') return 'Enter the 17-character VIN, or add the car by its plate.';
  if (v.mode === 'plate' && !/^[A-Z0-9 ]{2,8}$/i.test(v.plate.trim())) return 'Enter the plate.';
  if (v.mode === 'none') { const n = effectiveCar(v); return n.year && n.make && n.model ? null : 'Choose the year, make and model.'; }
  const c = effectiveCar(v);
  if (!c.year || !c.make || !c.model) return v.mode === 'vin' && !v.facts ? 'Wait for the VIN to be looked up.' : 'Choose the year, make and model.';
  return null;
}
function vinPayload(v: VinValue): Record<string, unknown> {
  const out: Record<string, unknown> = { class: v.class, class_source: v.classSource, colour: v.colour || undefined };
  if (v.mode === 'vin') out.vin = cleanVin(v.vin); else if (v.mode === 'plate') out.plate = v.plate.toUpperCase().replace(/\s/g, '');
  const d = v.mode === 'vin' ? v.facts?.decode : null;
  const e = v.edits;
  const put = (k: keyof CarEdits, cur: unknown) => { const x = e[k]; if (x !== undefined && String(x) !== String(cur ?? '')) out[k] = k === 'year' ? Number(x) : x; };
  if (!d) { const c = effectiveCar(v); out.year = c.year ?? undefined; out.make = c.make ?? undefined; out.model = c.model ?? undefined; if (c.trim) out.trim = c.trim; if (e.fuel) out.fuel = e.fuel; }
  else { put('year', d.year); put('make', d.make); put('model', d.model); put('trim', d.trim); put('fuel', d.fuel); }
  return out;
}

// ---------------------------------------------------------------- vin/VinEntry.tsx (the parts Add a car uses)
function ColourSwatches({ value, onChange, legend, hint }: { value: string; onChange: (c: string) => void; legend: string; hint?: string }) {
  const known = COLOURS.some((c) => c.name.toLowerCase() === value.trim().toLowerCase());
  const [other, setOther] = useState(!!value && !known);
  return (
    <View style={{ marginBottom: space.md }} accessibilityRole="radiogroup" accessibilityLabel={legend}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{legend}</Text>
      <Wrap>
        {COLOURS.map((c) => {
          const on = value.trim().toLowerCase() === c.name.toLowerCase();
          return (
            <Pressable key={c.name} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={c.name} onPress={() => { setOther(false); onChange(c.name); }} style={[s.swatch, on && s.swatchOn]}>
              <View style={[s.dot, { backgroundColor: c.hex }]} /><Text style={type.small}>{c.name}</Text>
            </Pressable>);
        })}
        <Pressable accessibilityRole="radio" accessibilityState={{ selected: other }} accessibilityLabel="Other" onPress={() => { setOther(true); if (known) onChange(''); }} style={[s.swatch, other && s.swatchOn]}>
          <View style={[s.dot, { borderWidth: 1, borderColor: color.muted }]} /><Text style={type.small}>Other</Text>
        </Pressable>
      </Wrap>
      {other ? <Field label="Colour, in words" value={value} onChangeText={onChange} placeholder="For example Dark teal" /> : null}
      {hint ? <Line muted>{hint}</Line> : null}
    </View>
  );
}
function YearMakeModel({ value, onChange }: { value: CarEdits; onChange: (e: CarEdits) => void }) {
  const { fn } = useCall();
  const [otherMake, setOtherMake] = useState(!!value.make && !MAKES.includes(value.make));
  const [otherModel, setOtherModel] = useState(false);
  const [loaded, setLoaded] = useState<{ key: string; list: string[] } | null>(null);
  const year = Number(value.year);
  const key = value.make && year && !otherMake ? `${value.make}|${year}` : '';
  const models: string[] | null = !key ? [] : loaded?.key === key ? loaded.list : null;
  useEffect(() => {
    if (!key) return;
    let live = true;
    void fn<string[]>('vinModels', { make: key.split('|')[0], year }).then((r) => {
      if (!live) return;
      const list = r.ok ? r.data : [];
      setLoaded({ key, list });
      setOtherModel(list.length === 0 || (!!value.model && !list.includes(value.model)));
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const typedModel = otherMake || (models !== null && (otherModel || (!models.length && !!value.make && !!year)));
  return (
    <View>
      <Select label="Year" value={value.year ?? ''} none="Choose" options={yearChoices().map((y) => [String(y), String(y)] as const)} onChange={(v) => onChange({ ...value, year: v })} />
      {otherMake ? <Field label="Make" value={value.make ?? ''} onChangeText={(v) => onChange({ ...value, make: v })} />
        : <Select label="Make" value={value.make ?? ''} none="Choose" options={[...MAKES.map((x) => [x, x] as const), ['__other', 'Another make'] as const]}
          onChange={(v) => { if (v === '__other') { setOtherMake(true); onChange({ ...value, make: '', model: '' }); } else onChange({ ...value, make: v, model: '' }); }} />}
      {typedModel ? <Field label="Model" value={value.model ?? ''} onChangeText={(v) => onChange({ ...value, model: v })} />
        : <Select label="Model" value={value.model ?? ''} disabled={!models?.length} none={models === null ? 'Loading the models' : value.make && year ? 'Choose' : 'Year and make first'}
          options={[...(models ?? []).map((x) => [x, x] as const), ['__other', 'Another model'] as const]}
          onChange={(v) => { if (v === '__other') { setOtherModel(true); onChange({ ...value, model: '' }); } else onChange({ ...value, model: v }); }} />}
    </View>
  );
}
function VinEntry({ value, onChange, onOpenCar }: { value: VinValue; onChange: (v: VinValue) => void; onOpenCar: (id: string) => void }) {
  const { fn } = useCall();
  const [classes, setClasses] = useState<Array<{ code: string; label: string }>>(() => Object.entries(CLASS_LABEL).map(([code, label]) => ({ code, label })));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const asked = useRef('');
  const vref = useRef(value); vref.current = value;
  const set = (p: Partial<VinValue>) => onChange({ ...vref.current, ...p });
  const st = vinState(value.vin);
  useEffect(() => { void fn<Array<{ code: string; label: string }>>('vinClassOptions').then((r) => { if (r.ok && r.data.length) setClasses(r.data); }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => {
    if (value.mode !== 'vin' || (st.kind !== 'ok' && st.kind !== 'check_digit')) { asked.current = ''; return; }
    const vin = st.vin;
    if (asked.current === vin || value.facts?.vin === vin) return;
    asked.current = vin;
    setBusy(true); setProblem(null);
    void fn<VinFacts>('vinFacts', { vin }).then((r) => {
      if (asked.current !== vin) return;
      setBusy(false);
      if (!r.ok) { setProblem(r.message); return; }
      const f = r.data, cur = vref.current;
      onChange({ ...cur, facts: f, edits: {}, ...(cur.classSource === 'person' ? {} : { class: f.class?.class ?? cur.class, classWhy: f.class?.why ?? null }), rate: f.rates });
      setEditing(false);
    }).catch(() => { setBusy(false); setProblem('The lookup did not answer. Enter the year, make and model.'); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.mode, st.kind, value.vin]);
  const c = effectiveCar(value);
  const hintKey = `${c.year}|${c.make}|${c.model}|${c.trim}|${value.class}|${value.classSource}`;
  useEffect(() => {
    if (!c.year || !c.make || !c.model) return;
    const d = value.facts?.decode;
    if (decoded(value) && !value.edits.year && !value.edits.make && !value.edits.model && value.classSource === 'inferred') return;
    const t = setTimeout(() => {
      void fn<{ class: { class: string; why: string }; rates: RateHint }>('vinClassHint', { year: c.year ?? undefined, make: c.make ?? undefined, model: c.model ?? undefined, trim: c.trim ?? undefined,
        body: d?.body_class ?? d?.body ?? undefined, class: value.classSource === 'person' ? value.class : undefined }).then((r) => {
        if (!r.ok) return;
        const cur = vref.current;
        onChange({ ...cur, rate: r.data.rates, ...(cur.classSource === 'person' ? {} : { class: r.data.class.class, classWhy: r.data.class.why }) });
      });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hintKey]);
  const d = value.facts?.decode ?? null;
  const notDecoded = value.mode === 'vin' && !!value.facts && !d;
  const msg = problem ?? (busy ? 'Looking up the VIN' : vinMessage(st));
  return (
    <View testID="add-car-entry">
      {value.mode === 'vin' ? <>
        <Field label="VIN" value={value.vin} maxLength={24} autoCapitalize="characters" autoCorrect={false} placeholder="17 characters" testID="add-car-vin"
          onChangeText={(x) => set({ vin: x.toUpperCase(), ...(cleanVin(x) !== value.facts?.vin ? { facts: null, edits: {}, rate: null } : {}) })}
          help={msg ?? 'On the ownership permit, the insurance slip and the driver\'s door frame. The car\'s details come from it.'}
          error={st.kind === 'bad_chars' || st.kind === 'too_long' ? msg : null} />
        <VinScan prefix="add-car" onVin={(vin) => { setProblem(null); set({ vin, facts: null, edits: {}, rate: null }); }} />
        <Button label="No VIN at hand? Add the car by its plate" variant="outline" onPress={() => { setProblem(null); set({ mode: 'plate', facts: null, edits: {} }); }} testID="add-car-use-plate" />
      </> : <>
        <Field label="Plate" value={value.plate} autoCapitalize="characters" onChangeText={(x) => set({ plate: x.toUpperCase() })} help="The car's checklist asks for the VIN later; its details fill in once it is entered." testID="add-car-plate" />
        <Button label="Use the VIN instead" variant="outline" onPress={() => set({ mode: 'vin', edits: {} })} testID="add-car-use-vin" />
      </>}
      {value.facts?.taken && value.mode === 'vin' ? <Notice tone="bad">
        <Text style={[type.body, { color: color.red }]}>Already in the fleet: {value.facts.taken.name} ({value.facts.taken.supply}{value.facts.taken.retired ? ', retired' : ''}).</Text>
        <Button label="Open it" variant="outline" onPress={() => onOpenCar(value.facts!.taken!.vehicle_id)} />
      </Notice> : null}
      {d && !editing ? <View style={s.sum} testID="add-car-summary">
        <Row><Text style={[type.label, { fontSize: 16, flexShrink: 1 }]}>{carName(c)}</Text><Button label="Edit" variant="outline" onPress={() => setEditing(true)} testID="add-car-edit" /></Row>
        <Line muted>{detailLine(c) || 'No further details in the VIN.'}</Line>
        {(d.trim_candidates?.length ?? 0) > 1 ? <View testID="add-car-trims">
          <Text style={type.label}>Which trim is it? The VIN fits {d.trim_candidates!.length}.</Text>
          <Wrap>{d.trim_candidates!.map((t) => <Button key={t} label={t} variant={value.edits.trim === t ? 'primary' : 'outline'} onPress={() => set({ edits: { ...value.edits, trim: t } })} />)}
            <Button label="Not sure" variant={value.edits.trim === '' ? 'primary' : 'ghost'} onPress={() => set({ edits: { ...value.edits, trim: '' } })} /></Wrap>
          <Line muted>Not sure: the car is saved without a trim and Admin &gt; Today asks again.</Line>
        </View> : null}
      </View> : null}
      {d && editing ? <Appear>
        {(['year', 'make', 'model', 'trim'] as const).map((k) => (
          <Field key={k} label={`${k[0]!.toUpperCase()}${k.slice(1)}${k === 'trim' ? ' (optional)' : ''}`} keyboardType={k === 'year' ? 'number-pad' : 'default'} value={value.edits[k] ?? String(d[k] ?? '')}
            onChangeText={(x) => set({ edits: { ...value.edits, [k]: x } })} testID={`add-car-edit-${k}`} />))}
        <Select label="Fuel" value={value.edits.fuel ?? d.fuel ?? ''} none="Choose" options={Object.entries(FUEL_WORDS)} onChange={(x) => set({ edits: { ...value.edits, fuel: x } })} />
        <Button label="Done" variant="ghost" onPress={() => setEditing(false)} />
        <Line muted>Seats, doors and the rest stay as decoded; change them on the car&apos;s listing.</Line>
      </Appear> : null}
      {notDecoded || value.mode === 'plate' ? <View testID="add-car-fallback">
        {notDecoded ? <Line>The VIN could not be read by the decoder. Choose the year, make and model; it is saved all the same and the rest fills in when the VIN is decoded later.</Line> : null}
        <YearMakeModel value={value.edits} onChange={(e) => set({ edits: e })} />
      </View> : null}
      {c.make || value.mode !== 'vin' || notDecoded ? <View>
        <Select label="Class" value={value.class} options={[...classes, ...(value.class && !classes.some((x) => x.code === value.class) ? [{ code: value.class, label: CLASS_LABEL[value.class] ?? value.class }] : [])].map((x) => [x.code, x.label] as const)}
          onChange={(x) => set({ class: x, classSource: 'person', classWhy: null })} testID="add-car-class" />
        <Line muted>{value.classSource === 'person' ? 'Chosen by you.' : value.classWhy ? `${value.classWhy}. Change it if it is wrong.` : 'Set from the make and model.'}{value.rate ? ` Rates start at ${value.rate.text}.` : ''}</Line>
      </View> : null}
    </View>
  );
}

// ---------------------------------------------------------------- supply/AddCarForm.tsx
type Opt = { id: string; name: string; note?: string };
const SUPPLY: Array<[string, string, string]> = [
  ['program_owner', 'A program owner\'s car', 'The owner pays the fees and gets the owner statement. The car starts its onboarding (terms, agreements, registry).'],
  ['company', 'CarmaCars-owned (company fleet)', 'No owner: every dollar of revenue is CarmaCars\', and CarmaCars pays its costs. It appears in the company statement as company fleet.'],
  ['partner', 'A partner rental company\'s car', 'Brokered: CarmaCars keeps its commission, the partner gets the rest on a monthly partner statement.']
];
function DocPick({ label, file, onPick, testID }: { label: string; file: Picked | null; onPick: (f: Picked | null) => void; testID: string }) {
  const [err, setErr] = useState<string | null>(null);
  const pick = async (camera: boolean) => { const r = await pickPhotos({ camera, name: 'document' }); if (r.ok) { onPick(r.files[0] ?? null); setErr(null); } else if (r.text) setErr(r.text); };
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Row style={{ flexWrap: 'wrap' }}><Button label="Take a photo" variant="outline" onPress={() => void pick(true)} /><Button label="From photos" variant="outline" onPress={() => void pick(false)} /></Row>
      {file ? <Line>Chosen: {file.name}</Line> : null}
      {err ? <Line>{err}</Line> : null}
    </View>
  );
}
export const AddCarForm: ClientComp<{ owners: Opt[]; partners: Opt[]; defaultCommission: number }> = ({ p: { owners, partners, defaultCommission }, ctx }) => {
  const { fn } = useCall();
  const [supply, setSupply] = useState('company');
  const [v, setV] = useState<Record<string, string>>({ title_status: 'owned_outright', management_mode: 'managed' });
  const [car, setCar] = useState<VinValue>(emptyVin());
  const [more, setMore] = useState(false);
  const [rates, setRates] = useState<Record<string, string>>({ km_mode: 'default' });
  const [chk, setChk] = useState<RateCheck | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [docs, setDocs] = useState<{ permit: Picked | null; ssc: Picked | null; number: string; issued_on: string; expires_on: string }>({ permit: null, ssc: null, number: '', issued_on: '', expires_on: '' });
  const [permit, setPermit] = useState({ permit_number: '', sticker_expires_on: '' });
  const { pending, run } = useRun();
  const set = (k: string) => (x: string) => setV((y) => ({ ...y, [k]: x }));
  const submit = () => run(async () => {
    setErr(null);
    const problem = vinProblem(car);
    if (problem) { setErr(problem); return; }
    if (car.facts?.taken && car.mode === 'vin') { setErr(`This VIN is already in the fleet: ${car.facts.taken.name}.`); return; }
    if (!ratesEmpty(rates) && chk && !chk.ok) { setErr(`Check the rates: ${chk.messages.join(' ')}`); return; }
    const p: Record<string, unknown> = {
      supply_type: supply, ...vinPayload(car), plate: car.mode === 'plate' ? car.plate.toUpperCase().replace(/\s/g, '') : v.plate || undefined,
      odometer_km: v.odometer_km ? Number(v.odometer_km) : undefined, home_location: v.home_location || undefined,
      rates: ratesEmpty(rates) ? undefined : ratePayload(rates)
    };
    if (supply === 'program_owner') Object.assign(p, { owner_id: v.owner_id, title_status: v.title_status, management_mode: v.management_mode, finance_party_name: v.finance_party_name });
    if (supply === 'partner') Object.assign(p, { partner_id: v.partner_id, commission_bps: v.commission ? Math.round(Number(v.commission) * 100) : undefined });
    const r = await fn<{ vehicle_id: string }>('supplyDo', { action: 'vehicle_add', p, refresh: ['/admin/vehicles'] });
    if (!r.ok) { setErr(r.message); return; }
    let docsFailed = false;
    if (permit.permit_number || permit.sticker_expires_on) {
      const g = await fn('saveRegistration', { vehicle_id: r.data.vehicle_id, ...(permit.permit_number ? { permit_number: permit.permit_number } : {}), ...(permit.sticker_expires_on ? { sticker_expires_on: permit.sticker_expires_on } : {}) });
      if (!g.ok) docsFailed = true;
    }
    for (const [kind, file] of [['ownership_permit', docs.permit], ['safety_certificate', docs.ssc]] as Array<[string, Picked | null]>) {
      if (!file) continue;
      const u = await uploadDoc(fn, r.data.vehicle_id, kind, file, { number: docs.number, issued_on: docs.issued_on, expires_on: docs.expires_on });
      if (!u.ok) docsFailed = true;
    }
    ctx.open(`/admin/vehicles/${r.data.vehicle_id}?added=1${docsFailed ? '&docs=failed&tab=records' : ''}`);
  });
  const ec = effectiveCar(car);
  const dateOpt = (label: string, value: string, onChange: (x: string) => void, hint?: string) => (
    <View><Row style={{ alignItems: 'flex-end' }}><WhenField label={label} mode="date" value={value} onChange={onChange} />{value ? <Button label="Clear" variant="ghost" onPress={() => onChange('')} /> : null}</Row>{hint ? <Line muted>{hint}</Line> : null}</View>);
  return (
    <View testID="add-car">
      <Section title="The car">
        <VinEntry value={car} onChange={setCar} onOpenCar={(id) => ctx.open(`/admin/vehicles/${id}`)} />
        <ColourSwatches value={car.colour} onChange={(c) => setCar((x) => ({ ...x, colour: c }))} legend="Colour (optional)" hint="Not in the VIN. Leave it empty and it is read from the cover photo once there is one." />
        {car.mode === 'vin' ? <Field label="Plate (optional)" value={v.plate ?? ''} onChangeText={set('plate')} autoCapitalize="characters" help="Optional when the VIN is given." testID="add-car-plate" /> : null}
        <Field label="Ontario permit number (optional)" value={permit.permit_number} onChangeText={(x) => setPermit((y) => ({ ...y, permit_number: x.toUpperCase() }))} testID="add-car-permit_number" />
        {dateOpt('Plate sticker expires (optional)', permit.sticker_expires_on, (x) => setPermit((y) => ({ ...y, sticker_expires_on: x })), 'Fleet gets a task 30 and 7 days before.')}
        {!more ? <Button label="Odometer and home area (optional)" variant="outline" onPress={() => setMore(true)} testID="add-car-more" /> : <Appear>
          <Field label="Odometer (km) (optional)" keyboardType="number-pad" value={v.odometer_km ?? ''} onChangeText={set('odometer_km')} testID="add-car-odometer_km" />
          <Field label="Home area (optional)" value={v.home_location ?? ''} onChangeText={set('home_location')} testID="add-car-home_location" />
        </Appear>}
      </Section>
      <Section title="Who supplies the car">
        {SUPPLY.map(([k, l, note]) => (
          <Pressable key={k} accessibilityRole="radio" accessibilityState={{ selected: supply === k }} accessibilityLabel={l} onPress={() => setSupply(k)} style={[s.choice, supply === k && s.choiceOn]} testID={`add-car-supply-${k}`}>
            <Text style={[type.label, { fontSize: 15 }]}>{l}</Text><Text style={type.small}>{note}</Text>
          </Pressable>))}
        {supply === 'program_owner' ? <Notice>
          <Text style={type.body}>Setting up a car for an owner with their terms, documents and first invoice, or for a new owner? Use Add a car for an owner: the owner gets one email to review and sign.</Text>
          <Button label="Add a car for an owner" variant="outline" onPress={() => ctx.open('/admin/owners/add-car')} testID="add-car-owner-flow" />
        </Notice> : null}
        {supply === 'program_owner' ? <>
          <Select label="Owner" value={v.owner_id ?? ''} none="Choose the owner" options={owners.map((o) => [o.id, o.name] as const)} onChange={set('owner_id')} testID="add-car-owner" />
          <Select label="Title" value={v.title_status!} options={[['owned_outright', 'Owned outright'], ['financed', 'Financed'], ['leased', 'Leased']]} onChange={set('title_status')} />
          {v.title_status !== 'owned_outright' ? <Field label="Lender or lease company" value={v.finance_party_name ?? ''} onChangeText={set('finance_party_name')} testID="add-car-finance_party_name" /> : null}
          <Select label="How it is managed" value={v.management_mode!} options={[['managed', 'Managed'], ['self_managed', 'Self-Managed'], ['turo_only', 'Turo-Only']]} onChange={set('management_mode')} />
        </> : null}
        {supply === 'partner' ? <>
          <Select label="Partner rental company" value={v.partner_id ?? ''} none="Choose the partner" options={partners.map((o) => [o.id, `${o.name}${o.note ? ` (${o.note})` : ''}`] as const)} onChange={set('partner_id')} testID="add-car-partner" />
          {!partners.length ? <><Line muted>No partner yet: add one in Partners first.</Line><Button label="Partners" variant="outline" onPress={() => ctx.open('/admin/partners')} /></> : null}
          <Field label="Commission for this car (%) (optional)" keyboardType="decimal-pad" value={v.commission ?? ''} onChangeText={set('commission')} help={`Empty: the partner's commission (the default is ${defaultCommission / 100}%).`} testID="add-car-commission" />
        </> : null}
      </Section>
      <Section title="Documents (optional)" testID="add-car-docs">
        <Line muted>A photo or PDF of each. They are saved on the car (Records tab, Registration), and the ownership permit clears its item on the owner&apos;s checklist.</Line>
        <DocPick label="Ownership permit" file={docs.permit} onPick={(f) => setDocs((x) => ({ ...x, permit: f }))} testID="add-car-doc-permit" />
        <DocPick label="Safety Standards Certificate" file={docs.ssc} onPick={(f) => setDocs((x) => ({ ...x, ssc: f }))} testID="add-car-doc-ssc" />
        {docs.ssc ? <>
          <Field label="Certificate number" value={docs.number} onChangeText={(x) => setDocs((y) => ({ ...y, number: x }))} testID="add-car-ssc-number" />
          {dateOpt('Issued on', docs.issued_on, (x) => setDocs((y) => ({ ...y, issued_on: x })))}
          {dateOpt('Expires on', docs.expires_on, (x) => setDocs((y) => ({ ...y, expires_on: x })), 'Fleet gets a task 30 and 7 days before.')}
        </> : null}
      </Section>
      <Section title="Rates and kilometres">
        <Line muted>The daily rate starts from similar cars, else the class. Keep it to post the car in one pass, change it, or empty it and set the rates on the car&apos;s Rates tab.</Line>
        <RateFields v={rates} set={(k, x) => setRates((y) => ({ ...y, [k]: x }))} context={{ class: car.class, make: ec.make ?? '', model: ec.model ?? '' }} prefix="add-car" optional onCheck={setChk} />
      </Section>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Button label={pending ? 'Adding' : 'Add the car'} busy={pending} onPress={submit} testID="add-car-submit" />
    </View>
  );
};

// ---------------------------------------------------------------- supply/SampleCarsToggle.tsx
export const SampleCarsToggle: ClientComp<{ publicCount: number; compact?: boolean }> = ({ p: { publicCount }, ctx }) => {
  const { fn } = useCall();
  const { pending, run } = useRun();
  const [confirming, setConfirming] = useState(false);
  const [msg, setMsg] = useState<Res>(null);
  const shown = publicCount > 0;
  const go = () => run(async () => {
    setConfirming(false);
    const r = await fn<{ added?: number; hidden?: number; state: { public: number } }>('sampleCars', { action: shown ? 'sample_cars_hide' : 'sample_cars_show' });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: shown ? `${r.data.hidden ?? 0} sample cars hidden from the site.` : `${r.data.state.public} sample cars on the site${r.data.added ? ` (${r.data.added} recreated)` : ''}. They are marked "Example car" and stay out of search engines.` });
    ctx.reload();
  });
  return (
    <View testID="sample-cars-toggle">
      {confirming ? <Appear>
        <Line>Hide all {publicCount} sample cars from the site?</Line>
        <Row style={{ flexWrap: 'wrap' }}>
          <Button label={pending ? 'Hiding' : 'Hide them'} busy={pending} onPress={go} testID="sample-cars-hide-yes" />
          <Button label="Keep them" variant="outline" disabled={pending} onPress={() => setConfirming(false)} testID="sample-cars-hide-no" />
        </Row>
      </Appear> : <Button label={pending ? 'Showing' : shown ? `Hide sample cars (${publicCount})` : 'Show sample cars'} variant={shown ? 'outline' : 'primary'} busy={pending}
        onPress={shown ? () => { setMsg(null); setConfirming(true); } : go} testID={shown ? 'sample-cars-hide' : 'sample-cars-show'} />}
      {msg ? <Text accessibilityLiveRegion="polite" style={[type.small, !msg.ok && { color: color.red }]}>{msg.text}</Text> : null}
    </View>
  );
};

const s = StyleSheet.create({
  swatch: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.sm, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line },
  swatchOn: { borderColor: color.black, backgroundColor: color.field },
  dot: { width: 18, height: 18, borderRadius: 9 },
  sum: { backgroundColor: color.field, borderRadius: radius.md, padding: space.md, marginBottom: space.md },
  choice: { minHeight: TOUCH, borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.sm, gap: 2 },
  choiceOn: { borderColor: color.black, backgroundColor: color.field }
});
