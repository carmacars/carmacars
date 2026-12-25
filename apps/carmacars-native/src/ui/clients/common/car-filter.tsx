import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { usePortalAct } from '@/api/portal';
import { CAR_FILTER_ROWS, CAR_PARAMS, carChosen, carFacets, carPasses, carRefs, carsOf, isWords, NO_CAR_CHOICE, readCarChoice, withCarChoice, wordFacts, type CarChoice, type CarFacts } from '@/shared';
import { color, space, type } from '@/theme';
import { Icon } from '@/ui/icons';
import { Button } from '@/ui/kit';
import { RAISED } from '@/ui/look';
import type { ClientComp } from '../types';
import { Picker } from './parts';
import { splitPath, withQuery } from './rules';

// REQ-1356: the website's one car filter (web/src/features/car-picker/CarFilter.tsx) on the phone: whose car, make, model and
// class, by the same rules (car-picker/model.ts). A page drawn from the website's tree keeps the choice in its address, as the
// website does; one of the app's own lists (CarList) keeps it on the screen. Staff and Admin only.
type Act = ReturnType<typeof usePortalAct>;
type Refs = ReadonlyArray<string | null> | null;
let loaded: Promise<Map<string, CarFacts>> | null = null;
export function loadIndex(act: Act): Promise<Map<string, CarFacts>> {
  loaded ??= act<{ status: number; body: { cars?: CarFacts[] } }>('fn', 'common.carIndex', {})
    .then((r) => new Map(((r.ok ? r.data.body.cars : null) ?? []).map((c) => [c.id, c] as const))).catch(() => { loaded = null; return new Map<string, CarFacts>(); });
  return loaded;
}
// the car of a record already asked for (a booking number, a payment, a claim), or null when it names none
const known = new Map<string, string | null>();

/** The facts of the car of each row, in the rows' order; null until they are read. */
export function useCarFacts(refs: Refs): Array<CarFacts | undefined> | null {
  const act = usePortalAct();
  const key = refs ? refs.join('\n') : '';
  const [read, setRead] = useState<{ key: string; index: ReadonlyMap<string, CarFacts> } | null>(null);
  useEffect(() => {
    if (!key.trim()) return;
    let on = true;
    void loadIndex(act).then(async (index) => {
      const open = [...new Set(key.split('\n'))].filter((r) => r && !isWords(r) && !index.has(r) && !known.has(r));
      for (let i = 0; index.size && i < open.length; i += 100) {
        const part = open.slice(i, i + 100);
        const r = await act<{ status: number; body: { cars?: Record<string, string> } }>('fn', 'common.carRefs', { refs: part }).catch(() => null);
        if (r?.ok && r.data.body.cars) for (const x of part) known.set(x, r.data.body.cars[x] ?? null);
      }
      if (on) setRead({ key, index });
    });
    return () => { on = false; };
  }, [key, act]);
  return useMemo(() => (read && read.key === key ? key.split('\n').map((r) => (isWords(r) ? wordFacts(r, read.index) : read.index.get(r) ?? read.index.get(known.get(r) ?? ''))) : null), [read, key]);
}

const FIELDS: ReadonlyArray<[keyof CarChoice, string, string]> = [['whose', 'Whose car', 'All cars'], ['make', 'Make', 'Any make'], ['model', 'Model', 'Any model'], ['cls', 'Class', 'Any class']];
/** The fields themselves, two to a line. A field with nothing to choose between is left out. */
export function CarFilterFields({ facts, value, onChange, testID = 'car-filter' }: { facts: ReadonlyArray<CarFacts | undefined>; value: CarChoice; onChange: (c: CarChoice) => void; testID?: string }) {
  const facets = useMemo(() => carFacets(facts, value), [facts, value]);
  const shown = FIELDS.filter(([k]) => facets[k].length > 1 || value[k]);
  return shown.length ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.sm }}>
      {shown.map(([k, label, all]) => <View key={k} style={{ flexGrow: 1, flexBasis: '46%' }}>
        <Picker label={label} value={value[k]} options={[['', all], ...facets[k].map((o): [string, string] => [o.key, o.label])]} onChange={(v) => onChange(withCarChoice(value, k, v))} testID={`${testID}-${k}`} compact /></View>)}
    </View>) : null;
}

const keepsOf = (facts: Array<CarFacts | undefined> | null, value: CarChoice) => { const on = !!facts && facts.some(Boolean) && carChosen(value); return (i: number) => !on || carPasses(facts![i], value); };

/** Whether a list gets the filter: enough rows and more than one car. A list the filter left empty still offers the way back. */
function carShows(refs: NonNullable<Refs>, facts: Array<CarFacts | undefined> | null, value: CarChoice): boolean {
  const cars = new Set((facts ?? []).flatMap((f) => carsOf(f).map((x) => x.id))).size;
  return carChosen(value) ? !(refs.length > 0 && !facts?.some(Boolean)) : !!cars && refs.length >= CAR_FILTER_ROWS && cars >= 2;
}
/** The filter's fields, count and Clear, over a choice the caller keeps. */
export function CarControls({ refs, facts, value, onChange }: { refs: NonNullable<Refs>; facts: Array<CarFacts | undefined> | null; value: CarChoice; onChange: (c: CarChoice) => void }) {
  const chosen = carChosen(value);
  if (!carShows(refs, facts, value)) return null;
  const keeps = keepsOf(facts, value);
  return (
    <View style={{ marginBottom: space.md }} testID="car-filter" accessibilityLabel="Filter the cars">
      {refs.length >= CAR_FILTER_ROWS ? <CarFilterFields facts={facts ?? []} value={value} onChange={onChange} /> : null}
      {chosen ? <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={type.small} accessibilityLiveRegion="polite" testID="car-filter-count">{refs.length ? `${refs.filter((_, i) => keeps(i)).length} of ${refs.length}` : ''}</Text>
        <Button label="Clear cars" variant="ghost" size="sm" onPress={() => onChange(NO_CAR_CHOICE)} testID="car-filter-clear" /></View> : null}
    </View>
  );
}

// ---------------------------------------------------------------- a page drawn from the website's tree
export const isStaffPath = (path: string) => /^\/(admin|staff)([/?]|$)/.test(path);
/** Which of a list's rows the choice in the address keeps. */
export function useCarKeeps(path: string, refs: Refs): (i: number) => boolean {
  const facts = useCarFacts(isStaffPath(path) ? refs : null);
  return useMemo(() => { const { q } = splitPath(path); return keepsOf(facts, isStaffPath(path) ? readCarChoice((n) => q.get(n)) : NO_CAR_CHOICE); }, [facts, path]);
}
export const CarFilterBar: ClientComp<{ refs: Refs }> = ({ p, ctx }) => (p.refs && isStaffPath(ctx.path) ? <PathBar refs={p.refs} path={ctx.path} open={ctx.open} /> : null);
function PathBar({ refs, path, open }: { refs: NonNullable<Refs>; path: string; open: (href: string) => void }) {
  const facts = useCarFacts(refs);
  const { path: base, q } = splitPath(path);
  const go = (c: CarChoice) => {
    for (const [k, name] of Object.entries(CAR_PARAMS)) { const v = c[k as keyof CarChoice]; if (v) q.set(name, v); else q.delete(name); }
    q.delete('page');
    open(withQuery(base, q));
  };
  return <CarFold refs={refs} facts={facts} value={readCarChoice((n) => q.get(n))} onChange={go} />;
}
/** The filter above a list the app draws in place of the page's own (PhoneWork, PhoneRows): the choice is in the address too. */
export const CarPathBar = ({ refs, ctx }: { refs: Refs; ctx: { path: string; open: (href: string) => void } }) => (refs && isStaffPath(ctx.path) ? <PathBar refs={refs} path={ctx.path} open={ctx.open} /> : null);
/** On a page's list the filter is one line that says the choice; a tap opens its fields. */
function CarFold({ refs, facts, value, onChange }: { refs: NonNullable<Refs>; facts: Array<CarFacts | undefined> | null; value: CarChoice; onChange: (c: CarChoice) => void }) {
  const [open, setOpen] = useState(false);
  const facets = useMemo(() => carFacets(facts ?? [], value), [facts, value]);
  if (!carShows(refs, facts, value)) return null;
  const said = FIELDS.filter(([k]) => value[k]).map(([k, label]) => facets[k].find((o) => o.key === value[k])?.label ?? label).join(', ') || 'All cars';
  return (
    <View style={{ width: '100%', marginBottom: space.md }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Cars: ${said}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} testID="car-filter-open"
        style={({ pressed }) => [RAISED, { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, minHeight: 44 }, pressed && { backgroundColor: color.field }]}>
        <Icon name="car" size={18} tint={color.groupedText} />
        <Text style={[type.small, { flex: 1, minWidth: 0, color: color.ink }]}>{`Cars: ${said}`}</Text>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}><Icon name="down" size={16} tint={color.groupedMark} /></View>
      </Pressable>
      {open ? <View style={{ marginTop: space.sm }}><CarControls refs={refs} facts={facts} value={value} onChange={onChange} /></View> : null}
    </View>
  );
}

// ---------------------------------------------------------------- the app's own lists
/** The filter and the rows it leaves, for a list the app draws itself. */
export function useCarList<T extends object>(rows: readonly T[]): { bar: ReactNode; rows: T[]; chosen: boolean; clear: () => void } {
  const refs = useMemo(() => carRefs(rows), [rows]);
  const facts = useCarFacts(refs);
  const [value, setValue] = useState(NO_CAR_CHOICE);
  const keeps = useCallback((i: number) => keepsOf(facts, value)(i), [facts, value]);
  const shown = useMemo(() => rows.filter((_, i) => keeps(i)), [rows, keeps]);
  return { bar: refs ? <CarControls refs={refs} facts={facts} value={value} onChange={setValue} /> : null, rows: shown, chosen: carChosen(value), clear: () => setValue(NO_CAR_CHOICE) };
}
export function CarList<T extends object>({ rows, children }: { rows: readonly T[]; children: (r: T, i: number) => ReactNode }) {
  const list = useCarList(rows);
  return <>{list.bar}{list.rows.map((r, i) => children(r, i))}</>;
}
