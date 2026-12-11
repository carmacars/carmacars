// The app's VIN-first entry, as web/src/features/vin/VinEntry.tsx and entry.ts do it for Add a car for an owner.
// The VIN is looked up at its 17th character (the website's vinFacts); the plate, or nothing yet, are the other two ways.
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Chip, Field, Notice, Small, Wrap } from '@/ui/kit';
import { color, space, type } from '@/theme';
import { Select } from '../fleet/parts';
import { VinScan } from '../fleet/VinScan';
import { MAKES, yearChoices } from './_web';
import { Pick, useAct } from './lib';

interface Decode { ok?: boolean; year?: string | number | null; make?: string | null; model?: string | null; trim?: string | null; trim_candidates?: string[] | null; body?: string; body_class?: string; fuel?: string | null; seats?: string; doors?: string; drivetrain?: string; transmission?: string; engine?: string }
interface VinFacts { vin: string; decode: Decode | null; taken: { vehicle_id: string; name: string; supply: string; retired: boolean } | null; class: { class: string; why: string } | null; rates: { text: string } | null }
interface Edits { year?: string; make?: string; model?: string; trim?: string; fuel?: string }
export interface VinValue { mode: 'vin' | 'plate' | 'none'; vin: string; plate: string; facts: VinFacts | null; edits: Edits; colour: string; class: string; classSource: 'inferred' | 'person'; classWhy: string | null; rate: { text: string } | null }
export const emptyVin = (): VinValue => ({ mode: 'vin', vin: '', plate: '', facts: null, edits: {}, colour: '', class: 'standard', classSource: 'inferred', classWhy: null, rate: null });

export const cleanVin = (v: string) => (v ?? '').toUpperCase().replace(/[\s-]/g, '');
const VALUE: Record<string, number> = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
const WEIGHT = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
function checkOk(vin: string): boolean {
  const v = cleanVin(vin);
  if (!VIN_RE.test(v)) return false;
  let sum = 0;
  for (let i = 0; i < 17; i++) { const c = v[i]!; sum += (/\d/.test(c) ? Number(c) : VALUE[c]!) * WEIGHT[i]!; }
  const m = sum % 11;
  return v[8] === (m === 10 ? 'X' : String(m));
}
type VinState = { kind: 'empty' | 'ok' | 'check_digit' } | { kind: 'typing' | 'too_long'; length: number } | { kind: 'bad_chars'; chars: string[] };
function vinState(raw: string): VinState {
  const v = cleanVin(raw);
  if (!v) return { kind: 'empty' };
  const bad = [...new Set(v.replace(/[A-HJ-NPR-Z0-9]/g, '').split('').filter(Boolean))];
  if (bad.length) return { kind: 'bad_chars', chars: bad };
  if (v.length < 17) return { kind: 'typing', length: v.length };
  if (v.length > 17) return { kind: 'too_long', length: v.length };
  return checkOk(v) ? { kind: 'ok' } : { kind: 'check_digit' };
}
function vinMessage(s: VinState): string | null {
  switch (s.kind) {
    case 'typing': return `${s.length} of 17 characters`;
    case 'too_long': return `A VIN has 17 characters; this one has ${s.length}. Check for an extra character.`;
    case 'bad_chars': {
      const map: Record<string, string> = { I: '1', O: '0', Q: '0' };
      const hints = s.chars.filter((c) => map[c]).map((c) => `${c} is probably ${map[c]}`);
      return hints.length ? `VINs never use I, O or Q: ${hints.join(', ')}.` : `A VIN has only letters and digits: remove ${s.chars.map((c) => `"${c}"`).join(', ')}.`;
    }
    case 'check_digit': return 'This VIN does not add up: one character may be misread (0 and D, 1 and L, 5 and S, 8 and B are the usual ones). Check it against the ownership permit. You can still save it.';
    default: return null;
  }
}
const FUEL_WORDS: Record<string, string> = { gasoline: 'Gas', diesel: 'Diesel', hybrid: 'Hybrid', plug_in_hybrid: 'Plug-in hybrid', electric: 'Electric' };
export const COLOURS: Array<{ name: string; hex: string }> = [
  { name: 'Black', hex: '#111111' }, { name: 'White', hex: '#f6f6f4' }, { name: 'Grey', hex: '#7b7f85' }, { name: 'Silver', hex: '#c4c7cc' }, { name: 'Blue', hex: '#1f4fa3' }, { name: 'Red', hex: '#b3202a' },
  { name: 'Green', hex: '#2f6b3a' }, { name: 'Brown', hex: '#6b4a2f' }, { name: 'Beige', hex: '#d8c8a8' }, { name: 'Gold', hex: '#c8a24a' }, { name: 'Orange', hex: '#e06a1b' }, { name: 'Yellow', hex: '#f2c81f' }, { name: 'Purple', hex: '#5d3b8a' }];
const CLASS_LABEL: Array<[string, string]> = [['economy', 'Economy'], ['standard', 'Standard'], ['premium', 'Premium'], ['suv', 'SUV'], ['luxury', 'Luxury'], ['exotic', 'Exotic']];
// the picker shows the class list of Settings > Vehicle classes (read once); these are shown until it arrives
let classList: Promise<Array<[string, string]>> | null = null;
function useClasses(): Array<[string, string]> {
  const act = useAct<Array<{ code: string; label: string }>>();
  const [list, setList] = useState<Array<[string, string]>>(CLASS_LABEL);
  useEffect(() => {
    let live = true;
    classList ??= act.fn('vinClassOptions', {}).then((r) => (r.ok && r.data.length ? r.data.map((c) => [c.code, c.label] as [string, string]) : [])).catch(() => []).then((l) => { if (!l.length) classList = null; return l; });
    void classList.then((l) => { if (live && l.length) setList(l); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return list;
}

export function effectiveCar(v: VinValue) {
  const d = v.facts?.decode;
  const e = v.edits;
  return { year: e.year ? Number(e.year) : d?.year ? Number(d.year) : null, make: e.make ?? d?.make ?? null, model: e.model ?? d?.model ?? null, trim: e.trim !== undefined ? e.trim || null : d?.trim ?? null, fuel: e.fuel ?? d?.fuel ?? null };
}
const carName = (c: ReturnType<typeof effectiveCar>) => [c.year, c.make, c.model, c.trim].filter((x) => x !== null && x !== undefined && String(x).trim() !== '').join(' ');
const detailLine = (d: Decode, fuel: string | null) => [d.body ?? d.body_class, d.seats ? `${d.seats} seats` : '', d.doors ? `${d.doors} doors` : '', fuel ? FUEL_WORDS[fuel] ?? fuel : '', d.drivetrain, d.transmission, d.engine].filter((x) => x && String(x).trim()).join(' · ');

/** What still has to be entered; null when it can be saved. */
export function vinProblem(v: VinValue): string | null {
  const s = vinState(v.vin);
  if (v.mode === 'vin' && s.kind !== 'ok' && s.kind !== 'check_digit') return 'Enter the 17-character VIN, or add the car by its plate.';
  if (v.mode === 'plate' && !/^[A-Z0-9 ]{2,8}$/i.test(v.plate.trim())) return 'Enter the plate.';
  const c = effectiveCar(v);
  if (v.mode === 'none') return c.year && c.make && c.model ? null : 'Choose the year, make and model.';
  if (!c.year || !c.make || !c.model) return v.mode === 'vin' && !v.facts ? 'Wait for the VIN to be looked up.' : 'Choose the year, make and model.';
  return null;
}
/** The car's fields for the payload: only what the decode does not give. */
export function vinPayload(v: VinValue): Record<string, unknown> {
  const out: Record<string, unknown> = { class: v.class, class_source: v.classSource, colour: v.colour || undefined };
  if (v.mode === 'vin') out.vin = cleanVin(v.vin); else if (v.mode === 'plate') out.plate = v.plate.toUpperCase().replace(/\s/g, '');
  const d = v.mode === 'vin' ? v.facts?.decode : null;
  const e = v.edits;
  const put = (k: keyof Edits, cur: unknown) => { const x = e[k]; if (x !== undefined && String(x) !== String(cur ?? '')) out[k] = k === 'year' ? Number(x) : x; };
  if (!d) { const c = effectiveCar(v); out.year = c.year ?? undefined; out.make = c.make ?? undefined; out.model = c.model ?? undefined; if (c.trim) out.trim = c.trim; if (e.fuel) out.fuel = e.fuel; }
  else { put('year', d.year); put('make', d.make); put('model', d.model); put('trim', d.trim); put('fuel', d.fuel); }
  return out;
}

export function ColourSwatches({ value, onChange, hint, legend = 'Colour', prefix }: { value: string; onChange: (c: string) => void; hint?: string; legend?: string; prefix: string }) {
  const known = COLOURS.some((c) => c.name.toLowerCase() === value.trim().toLowerCase());
  const [other, setOther] = useState(!!value && !known);
  return (
    <View testID={`${prefix}-colour`} style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{legend}</Text>
      <Wrap>
        {COLOURS.map((c) => {
          const on = value.trim().toLowerCase() === c.name.toLowerCase();
          return <Chip key={c.name} label={c.name} on={on} onPress={() => { setOther(false); onChange(c.name); }} testID={`${prefix}-colour-${c.name.toLowerCase()}`} />;
        })}
        <Chip label="Other" on={other} onPress={() => { setOther(true); if (known) onChange(''); }} testID={`${prefix}-colour-other`} />
      </Wrap>
      {other ? <Field label="Colour, in words" value={value} onChangeText={onChange} placeholder="For example Dark teal" testID={`${prefix}-colour-text`} /> : null}
      {hint ? <Small>{hint}</Small> : null}
    </View>
  );
}

/** Year, make and model from lists (the fallback when the VIN is not decoded, or a car added by its plate): the website's YearMakeModel. */
function YearMakeModel({ value, onChange, prefix }: { value: Edits; onChange: (e: Edits) => void; prefix: string }) {
  const act = useAct<string[]>();
  // the models of that make and year (null while they load); a make or model not on the lists is typed
  const [loaded, setLoaded] = useState<{ key: string; list: string[] } | null>(null);
  const [otherMake, setOtherMake] = useState(!!value.make && !MAKES.includes(value.make));
  const [otherModel, setOtherModel] = useState(false);
  const year = Number(value.year);
  const key = value.make && year && !otherMake ? `${value.make}|${year}` : '';
  const models: string[] | null = !key ? [] : loaded?.key === key ? loaded.list : null;
  useEffect(() => {
    if (!key) return;
    let live = true;
    const [make] = key.split('|');
    void act.fn('vinModels', { make, year }, (r) => {
      if (!live) return;
      const list = r.ok && Array.isArray(r.data) ? r.data : [];
      setLoaded({ key, list });
      setOtherModel(list.length === 0 || (!!value.model && !list.includes(value.model)));
    }).catch(() => { if (live) { setLoaded({ key, list: [] }); setOtherModel(true); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const typedModel = otherMake || (models !== null && (otherModel || (!models.length && !!value.make && !!year)));
  return (
    <View testID={`${prefix}-ymm`}>
      <Select label="Year" value={value.year ?? ''} onChange={(y) => onChange({ ...value, year: y })} options={yearChoices().map((y) => [String(y), String(y)] as [string, string])} testID={`${prefix}-year`} />
      {otherMake
        ? <Field label="Make" value={value.make ?? ''} onChangeText={(t) => onChange({ ...value, make: t })} testID={`${prefix}-make`} />
        : <Select label="Make" value={value.make ?? ''} testID={`${prefix}-make`} onChange={(m) => { if (m === '__other') { setOtherMake(true); onChange({ ...value, make: '', model: '' }); } else onChange({ ...value, make: m, model: '' }); }}
          options={[...MAKES.map((m) => [m, m] as [string, string]), ['__other', 'Another make']]} />}
      {typedModel
        ? <Field label="Model" value={value.model ?? ''} onChangeText={(t) => onChange({ ...value, model: t })} testID={`${prefix}-model`} />
        : <Select label="Model" value={value.model ?? ''} testID={`${prefix}-model`} placeholder={models === null ? 'Loading the models' : value.make && year ? 'Choose' : 'Year and make first'}
          onChange={(m) => { if (m === '__other') { setOtherModel(true); onChange({ ...value, model: '' }); } else onChange({ ...value, model: m }); }}
          options={models?.length ? [...models.map((m) => [m, m] as [string, string]), ['__other', 'Another model']] : []} />}
    </View>
  );
}

export function VinEntry({ value, onChange, prefix = 'vin', allowNone = false, err, onOpenCar }: { value: VinValue; onChange: (v: VinValue) => void; prefix?: string; allowNone?: boolean; err?: string | null; onOpenCar?: (id: string) => void }) {
  const act = useAct<unknown>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const asked = useRef('');
  const vref = useRef(value);
  vref.current = value;
  const set = (p: Partial<VinValue>) => onChange({ ...vref.current, ...p });
  const classes = useClasses();
  const st = vinState(value.vin);
  // the 17th character: look it up at once
  useEffect(() => {
    if (value.mode !== 'vin' || (st.kind !== 'ok' && st.kind !== 'check_digit')) { asked.current = ''; return; }
    const vin = cleanVin(value.vin);
    if (asked.current === vin || value.facts?.vin === vin) return;
    asked.current = vin;
    setBusy(true); setProblem(null);
    void act.fn('vinFacts', { vin }, (r) => {
      if (asked.current !== vin) return;
      setBusy(false);
      if (!r.ok) { setProblem(r.message); return; }
      const f = r.data as VinFacts;
      const cur = vref.current;
      onChange({ ...cur, facts: f, edits: {}, ...(cur.classSource === 'person' ? {} : { class: f.class?.class ?? cur.class, classWhy: f.class?.why ?? null }), rate: f.rates });
      setEditing(false);
    }).catch(() => { setBusy(false); setProblem('The lookup did not answer. Enter the year, make and model.'); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.mode, st.kind, value.vin]);
  const c = effectiveCar(value);
  const d = value.facts?.decode ?? null;
  const notDecoded = value.mode === 'vin' && !!value.facts && !d;
  const msg = problem ?? (busy ? 'Looking up the VIN' : vinMessage(st));
  return (
    <View testID={`${prefix}-entry`} style={{ gap: space.sm }}>
      {value.mode === 'vin' ? <>
        <Field label="VIN" value={value.vin} maxLength={24} autoCapitalize="characters" autoCorrect={false} placeholder="17 characters" testID={`${prefix}-vin`} error={err ?? (st.kind === 'bad_chars' || st.kind === 'too_long' ? msg : null)}
          help={msg ?? "On the ownership permit, the insurance slip and the driver's door frame. The car's details come from it."}
          onChangeText={(t) => set({ vin: t.toUpperCase(), ...(cleanVin(t) !== value.facts?.vin ? { facts: null, edits: {}, rate: null } : {}) })} />
        <VinScan prefix={prefix} onVin={(vin) => { setProblem(null); set({ vin, facts: null, edits: {}, rate: null }); }} />
        <Button variant="ghost" label="No VIN at hand? Add the car by its plate" onPress={() => { setProblem(null); set({ mode: 'plate', facts: null, edits: {} }); }} testID={`${prefix}-use-plate`} />
        {allowNone ? <Button variant="ghost" label="Neither the VIN nor the plate yet?" onPress={() => { setProblem(null); set({ mode: 'none', facts: null, edits: {} }); }} testID={`${prefix}-use-none-vin`} /> : null}
      </> : null}
      {value.mode === 'plate' ? <>
        <Field label="Plate" value={value.plate} autoCapitalize="characters" onChangeText={(t) => set({ plate: t.toUpperCase() })} testID={`${prefix}-plate`} help="The car's checklist asks for the VIN later; its details fill in once it is entered." />
        <Button variant="ghost" label="Use the VIN instead" onPress={() => set({ mode: 'vin', edits: {} })} testID={`${prefix}-use-vin`} />
        {allowNone ? <Button variant="ghost" label="Neither the VIN nor the plate yet? Save it with the year, make and model" onPress={() => set({ mode: 'none', facts: null, edits: {} })} testID={`${prefix}-use-none`} /> : null}
      </> : null}
      {value.mode === 'none' ? <View testID={`${prefix}-none`} style={{ gap: space.xs }}>
        <Notice tone="warn">VIN or plate needed later: the car is saved as an onboarding draft with its fleet number. It is not listed, booked or put on the fleet policy until the VIN or the plate is added.</Notice>
        <Button variant="ghost" label="Use the VIN" onPress={() => set({ mode: 'vin', edits: {} })} />
      </View> : null}
      {value.facts?.taken && value.mode === 'vin' ? <View testID={`${prefix}-taken`}><Notice tone="bad">{`Already in the fleet: ${value.facts.taken.name} (${value.facts.taken.supply}${value.facts.taken.retired ? ', retired' : ''}).`}</Notice>
        {onOpenCar ? <Button variant="ghost" label="Open it" onPress={() => onOpenCar(value.facts!.taken!.vehicle_id)} /> : null}</View> : null}
      {d && !editing ? <View testID={`${prefix}-summary`} style={{ gap: space.xs }}>
        <Text style={[type.body, { fontWeight: '700', color: color.ink }]}>{carName(c)}</Text>
        <Button variant="ghost" label="Edit" onPress={() => setEditing(true)} testID={`${prefix}-edit`} />
        <Small>{detailLine(d, c.fuel) || 'No further details in the VIN.'}</Small>
        {(d.trim_candidates?.length ?? 0) > 1 ? <View testID={`${prefix}-trims`} style={{ gap: space.xs }}>
          <Text style={type.label}>{`Which trim is it? The VIN fits ${d.trim_candidates!.length}.`}</Text>
          <Wrap>{d.trim_candidates!.map((t) => <Chip key={t} label={t} on={value.edits.trim === t} onPress={() => set({ edits: { ...value.edits, trim: t } })} testID={`${prefix}-trim-pick`} />)}
            <Chip label="Not sure" on={value.edits.trim === ''} onPress={() => set({ edits: { ...value.edits, trim: '' } })} /></Wrap>
          <Small>Not sure: the car is saved without a trim and Admin &gt; Today asks again.</Small>
        </View> : null}
      </View> : null}
      {d && editing ? <View testID={`${prefix}-edit-fields`} style={{ gap: space.xs }}>
        {(['year', 'make', 'model', 'trim'] as const).map((k) => (
          <Field key={k} label={`${k[0]!.toUpperCase()}${k.slice(1)}${k === 'trim' ? ' (optional)' : ''}`} keyboardType={k === 'year' ? 'number-pad' : 'default'} value={value.edits[k] ?? String(d[k] ?? '')}
            onChangeText={(t) => set({ edits: { ...value.edits, [k]: t } })} testID={`${prefix}-edit-${k}`} />))}
        <Pick label="Fuel" value={value.edits.fuel ?? d.fuel ?? ''} onChange={(t) => set({ edits: { ...value.edits, fuel: t } })} options={Object.entries(FUEL_WORDS)} />
        <Button variant="ghost" label="Done" onPress={() => setEditing(false)} />
        <Small>Seats, doors and the rest stay as decoded; change them on the car's listing.</Small>
      </View> : null}
      {notDecoded || value.mode === 'plate' || value.mode === 'none' ? <View testID={`${prefix}-fallback`} style={{ gap: space.xs }}>
        {notDecoded ? <Small>The VIN could not be read by the decoder. Choose the year, make and model; it is saved all the same and the rest fills in when the VIN is decoded later.</Small> : null}
        <YearMakeModel value={value.edits} onChange={(e) => set({ edits: e })} prefix={prefix} />
      </View> : null}
      {c.make || value.mode !== 'vin' || notDecoded ? <View>
        <Pick label="Class" value={value.class} onChange={(t) => set({ class: t, classSource: 'person', classWhy: null })} options={[...classes, ...(value.class && !classes.some(([k]) => k === value.class) ? [[value.class, CLASS_LABEL.find(([k]) => k === value.class)?.[1] ?? value.class] as [string, string]] : [])]} testID={`${prefix}-class`} />
        <View testID={`${prefix}-class-why`}><Small>{`${value.classSource === 'person' ? 'Chosen by you.' : value.classWhy ? `${value.classWhy}. Change it if it is wrong.` : 'Set from the make and model.'}${value.rate ? ` Rates start at ${value.rate.text}.` : ''}`}</Small></View>
      </View> : null}
    </View>
  );
}
