// Mirrors web/src/features/addons/AddonsAdmin.tsx
import { useState } from 'react';
import { Image, View } from 'react-native';
import { Badge, Button, Card, Field, H2, H3, Notice, P, Row, Small, Wrap, Check } from '@/ui/kit';
import { Appear } from '@/ui/kit';
import { Disc, dollars, money, Pick, pickPhoto, say, Status, toCents, useCall, usePhotoUrl, words, type Say } from './_ui';
import type { ClientComp } from '../types';
import { space } from '@/theme';
import { color } from '@/theme';
// a class or body code in words: "SUV", "Premium"
const codeWords = (c: string) => (c.toLowerCase() === 'suv' ? 'SUV' : words(c).replace(/^./, (x) => x.toUpperCase()));

interface Row_ {
  id: string; code: string; name: string; description: string | null; photo_path: string | null; pricing_unit: 'per_trip' | 'per_day' | 'per_hour';
  price_cents: number | null; price_overrides: Array<{ classes?: string[]; body_types?: string[]; price_cents: number }>; max_days: number | null; cap_cents: number | null;
  min_hours: number | null; hst_applies: boolean; active: boolean; vehicle_classes: string[]; vehicle_ids: string[]; excluded_vehicle_ids: string[];
  excluded_fuel_types: string[]; available_months: number[]; lead_time_hours: number; stock_count: number | null; max_per_booking: number;
  needs_confirmation: boolean; needs_prep: boolean; prep_note: string | null; handover_note: string | null; prepaid_fuel: boolean;
  non_refundable_after_lead: boolean; sort_order: number; booked_next_30_days: number; out_now: number | null;
}
interface Data { may_edit: boolean; may_stock: boolean; cutoff_hours: number; classes: string[]; fuel_types: string[]; vehicles: Array<{ id: string; name: string; plate: string | null }>; addons: Row_[] }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const UNIT: Record<string, string> = { per_trip: 'Per trip', per_day: 'Per day', per_hour: 'Per hour' };
const num = (n: number) => String(+Number(n).toFixed(2));
function addonPrice(a: Row_): string {
  const p = money(a.price_cents ?? 0);
  if (a.pricing_unit === 'per_day') return [`${p} a day`, a.max_days ? `at most ${a.max_days} days` : '', a.cap_cents !== null ? `up to ${money(a.cap_cents)} a trip` : ''].filter(Boolean).join(', ');
  if (a.pricing_unit === 'per_hour') return [`${p} an hour`, a.min_hours ? `${num(a.min_hours)} hours minimum` : '', a.cap_cents !== null ? `up to ${money(a.cap_cents)}` : ''].filter(Boolean).join(', ');
  return `${p} a trip`;
}

function Stock({ a, ctx }: { a: Row_; ctx: { reload: () => void } }) {
  const { busy, fn } = useCall();
  const [v, setV] = useState(a.stock_count === null ? '' : String(a.stock_count));
  const [msg, setMsg] = useState<Say>(null);
  return (
    <View>
      <Field label="In stock" keyboardType="number-pad" value={v} onChangeText={(t) => setV(t.replace(/\D/g, ''))} placeholder="Not counted" testID={`stock-${a.code}`} />
      <Button label="Save" variant="outline" busy={busy} onPress={async () => { const r = await fn('settings.saveAddon', { p: { id: a.id, stock_count: v.trim() === '' ? null : Number(v) } }); setMsg(say(r, 'Saved.')); if (r.ok) ctx.reload(); }} />
      <Status s={msg} />
    </View>
  );
}

function Chips<T extends string | number>({ label, list, all, set }: { label: string; list: T[]; all: Array<[T, string]>; set: (x: T[]) => void }) {
  return (
    <View style={{ marginBottom: space.md }}>
      <H3>{label}</H3>
      <Wrap>{all.map(([v, l]) => <Check key={String(v)} label={l} on={list.includes(v)} onChange={(on) => set(on ? [...list, v] : list.filter((x) => x !== v))} />)}</Wrap>
    </View>
  );
}

function Editor({ a, data, onDone, ctx }: { a: Row_ | null; data: Data; onDone: () => void; ctx: { reload: () => void } }) {
  const { busy, fn } = useCall();
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState(() => ({
    name: a?.name ?? '', description: a?.description ?? '', pricing_unit: (a?.pricing_unit ?? 'per_trip') as Row_['pricing_unit'], price: dollars(a?.price_cents), cap: dollars(a?.cap_cents),
    max_days: a?.max_days ? String(a.max_days) : '', min_hours: a?.min_hours ? String(a.min_hours) : '', lead: String(a?.lead_time_hours ?? 0),
    stock: a?.stock_count === null || a?.stock_count === undefined ? '' : String(a.stock_count), max_per: String(a?.max_per_booking ?? 1), sort: String(a?.sort_order ?? 100),
    prep_note: a?.prep_note ?? '', handover_note: a?.handover_note ?? '',
    overrides: (a?.price_overrides ?? []).map((o) => `${[...(o.classes ?? []), ...(o.body_types ?? []).map((b) => `body:${b}`)].join(' ')} = ${dollars(o.price_cents)}`).join('\n')
  }));
  const [b, setB] = useState(() => ({ active: a?.active ?? false, hst: a?.hst_applies ?? true, confirm: a?.needs_confirmation ?? false, prep: a?.needs_prep ?? false, fuel: a?.prepaid_fuel ?? false, nonref: a?.non_refundable_after_lead ?? false }));
  const [classes, setClasses] = useState<string[]>(a?.vehicle_classes ?? []);
  const [fuels, setFuels] = useState<string[]>(a?.excluded_fuel_types ?? []);
  const [months, setMonths] = useState<number[]>(a?.available_months ?? []);
  const [only, setOnly] = useState<string[]>(a?.vehicle_ids ?? []);
  const [without, setWithout] = useState<string[]>(a?.excluded_vehicle_ids ?? []);
  const t = (k: Exclude<keyof typeof f, 'pricing_unit'>, label: string, o: { hint?: string; area?: boolean; mode?: 'decimal-pad' | 'number-pad' } = {}) => (
    <Field label={label} help={o.hint} value={f[k]} onChangeText={(v) => setF((s) => ({ ...s, [k]: v }))} multiline={o.area} keyboardType={o.mode} testID={`ae-${k}`} />);
  const c = (k: keyof typeof b, label: string) => <Check label={label} on={b[k]} onChange={(v) => setB((s) => ({ ...s, [k]: v }))} testID={`ae-${k}`} />;
  const parseOverrides = () => f.overrides.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [lhs, rhs] = l.split('=');
    const tokens = (lhs ?? '').trim().split(/\s+/).filter(Boolean);
    return { classes: tokens.filter((x) => !x.startsWith('body:')), body_types: tokens.filter((x) => x.startsWith('body:')).map((x) => x.slice(5)), price_cents: toCents(rhs ?? '') ?? 0 };
  });
  const save = async () => {
    setErr(null);
    const p: Record<string, unknown> = {
      ...(a ? { id: a.id } : {}), name: f.name.trim(), description: f.description.trim(), pricing_unit: f.pricing_unit, price_cents: toCents(f.price),
      cap_cents: toCents(f.cap), max_days: f.max_days ? Number(f.max_days) : null, min_hours: f.min_hours ? Number(f.min_hours) : null,
      lead_time_hours: Number(f.lead || 0), stock_count: f.stock.trim() === '' ? null : Number(f.stock), max_per_booking: Number(f.max_per || 1), sort_order: Number(f.sort || 100),
      prep_note: f.prep_note, handover_note: f.handover_note, price_overrides: parseOverrides(),
      active: b.active, hst_applies: b.hst, needs_confirmation: b.confirm, needs_prep: b.prep, prepaid_fuel: b.fuel, non_refundable_after_lead: b.nonref,
      vehicle_classes: classes, excluded_fuel_types: fuels, available_months: months, vehicle_ids: only, excluded_vehicle_ids: without
    };
    if (!a) {
      const r0 = await fn<{ id: string }>('settings.saveAddon', { p: { name: p.name, pricing_unit: p.pricing_unit, price_cents: p.price_cents } });
      if (!r0.ok) { setErr(r0.message); return; }
      p.id = r0.data.id;
    }
    const r = await fn('settings.saveAddon', { p });
    if (!r.ok) { setErr(r.message); return; }
    ctx.reload(); onDone();
  };
  const cars = data.vehicles.map((v) => [v.id, `${v.name}${v.plate ? ` ${v.plate}` : ''}`] as [string, string]);
  return (
    <View testID={`addon-edit-${a?.code ?? 'new'}`} accessibilityLabel={a ? `Edit ${a.name}` : 'Add an add-on'}>
      {t('name', 'Name')}
      {t('description', 'Short description', { hint: 'Shown to renters under the name. Up to 300 characters.', area: true })}
      <Pick label="Priced" value={f.pricing_unit} options={[['per_trip', 'Per trip'], ['per_day', 'Per day'], ['per_hour', 'Per hour']]} onChange={(v) => setF((s) => ({ ...s, pricing_unit: v }))} testID="ae-unit" />
      {t('price', 'Price ($)', { mode: 'decimal-pad' })}
      {f.pricing_unit !== 'per_trip' && t('cap', 'Most per trip ($, optional)', { mode: 'decimal-pad', hint: 'For each item, whatever the length' })}
      {f.pricing_unit === 'per_day' && t('max_days', 'Most days charged (optional)', { mode: 'number-pad' })}
      {f.pricing_unit === 'per_hour' && t('min_hours', 'Minimum hours', { mode: 'decimal-pad' })}
      {t('overrides', 'Price by car (optional)', { area: true, hint: 'One line each, the first that matches wins: classes or body types, then the price. Example: suv premium = 110 or body:van = 110' })}
      {t('lead', 'Notice needed (hours)', { mode: 'number-pad', hint: '0 for none. Renters cannot ask for it later than this before pickup.' })}
      {t('stock', 'In stock (empty: not counted)', { mode: 'number-pad', hint: 'Physical items: checked against every booking over the same dates' })}
      {t('max_per', 'Most on one booking', { mode: 'number-pad' })}
      {t('sort', 'Order', { mode: 'number-pad' })}
      {t('prep_note', 'What Fleet does to get it ready', { area: true })}
      {t('handover_note', 'Note for field staff at the handover', { area: true })}
      {c('active', 'On (offered to renters)')}{c('hst', 'HST applies')}{c('confirm', 'Needs staff confirmation (for example a chauffeur)')}
      {c('prep', 'Fleet gets a task to get it ready')}{c('fuel', 'Prepaid fuel: no fuel charge at the return')}{c('nonref', 'Not refunded on a cancellation once its notice has started')}
      <Chips label="Only these classes (none ticked: every class)" list={classes} all={data.classes.map((x) => [x, codeWords(x)] as [string, string])} set={setClasses} />
      <Chips label="Not for these fuel types" list={fuels} all={data.fuel_types.map((x) => [x, codeWords(x)] as [string, string])} set={setFuels} />
      <Chips label="Only in these months (none ticked: all year)" list={months} all={MONTHS.map((m, i) => [i + 1, m] as [number, string])} set={setMonths} />
      <Disc title={`Cars (${only.length ? `${only.length} only` : 'all'}${without.length ? `, ${without.length} left out` : ''})`}>
        <Chips label="Only these cars (none ticked: every car)" list={only} all={cars} set={setOnly} />
        <Chips label="Leave out these cars" list={without} all={cars} set={setWithout} />
      </Disc>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Row><Button label={busy ? 'Saving' : 'Save'} busy={busy} onPress={() => void save()} testID="ae-save" /><Button label="Cancel" variant="ghost" onPress={onDone} /></Row>
    </View>
  );
}

function Photo({ a, ctx }: { a: Row_; ctx: { reload: () => void } }) {
  const { busy, fn } = useCall();
  const [msg, setMsg] = useState<Say>(null);
  return (
    <View>
      <Button label={a.photo_path ? 'Replace photo' : 'Add a photo'} variant="outline" busy={busy} hint={`Photo for ${a.name}`} onPress={async () => {
        const p = await pickPhoto();
        if (!p.ok) { if (p.text) setMsg({ ok: false, text: p.text }); return; }
        const r = await fn('settings.uploadAddonPhoto', { id: a.id, file: p.file });
        setMsg(say(r, 'Photo saved.')); if (r.ok) ctx.reload();
      }} />
      {a.photo_path ? <Button label="Remove photo" variant="outline" busy={busy} onPress={async () => { await fn('settings.saveAddon', { p: { id: a.id, photo_path: null } }); ctx.reload(); }} /> : null}
      <Status s={msg} />
    </View>
  );
}

/** The add-on's small picture; one that does not load leaves no empty square. */
function Tile({ uri }: { uri: string }) {
  const [bad, setBad] = useState(false);
  return bad ? null : <Image source={{ uri }} onError={() => setBad(true)} accessibilityLabel="" style={{ width: 40, height: 40, borderRadius: 6, backgroundColor: color.field }} />;
}

export const AddonsAdmin: ClientComp<{ data: Data }> = ({ p, ctx }) => {
  const data = p.data;
  const photo = usePhotoUrl();
  const [open, setOpen] = useState<string | null>(null);
  const cur = open && open !== 'new' ? data.addons.find((x) => x.id === open) : null;
  return (
    <View testID="addons-admin">
      <Small>{`Add-ons are offered until ${data.cutoff_hours} hours before pickup. Their revenue is CarmaCars' own: never Owner Revenue.`}</Small>
      <View style={{ height: space.md }} />
      {data.addons.map((a, i) => (
        <Appear key={a.id} delay={Math.min(i, 6) * 40}>
          <Card testID={`addon-${a.code}`}>
            <Row>
              {a.photo_path ? <Tile uri={photo(a.photo_path)} /> : null}
              <View style={{ flex: 1 }}><H3>{a.name}</H3></View>
              <Badge label={a.active ? 'On' : 'Off'} tone={a.active ? 'ok' : 'muted'} />
            </Row>
            <Small>{[a.needs_confirmation ? 'staff confirm' : '', a.needs_prep ? 'Fleet prepares' : '', a.prepaid_fuel ? 'prepaid fuel' : ''].filter(Boolean).join(' · ')}</Small>
            <P>{a.price_cents === null ? 'No price' : addonPrice(a)}</P>
            {a.price_overrides.length ? <Small>{a.price_overrides.map((o) => `${[...(o.classes ?? []), ...(o.body_types ?? [])].map(codeWords).join(', ')}: ${money(o.price_cents)}`).join('; ')}</Small> : null}
            <Small>{`${UNIT[a.pricing_unit]}${a.hst_applies ? ', plus HST' : ', no HST'}`}</Small>
            <Small>{`Notice: ${a.lead_time_hours ? `${a.lead_time_hours} h` : 'None'}`}</Small>
            {data.may_stock ? <Stock a={a} ctx={ctx} /> : <Small>{`Stock: ${a.stock_count ?? 'Not counted'}`}</Small>}
            {a.out_now ? <Small>{`${a.out_now} out now`}</Small> : null}
            <Small>{`Booked, next 30 days: ${a.booked_next_30_days}`}</Small>
            {data.may_edit ? <Button label={open === a.id ? 'Close' : 'Edit'} variant="outline" size="sm" style={{ marginTop: 8 }} onPress={() => setOpen(open === a.id ? null : a.id)} testID={`addon-open-${a.code}`} /> : null}
          </Card>
        </Appear>
      ))}
      {data.may_edit && cur ? <Appear><Card><H2>{cur.name}</H2><Editor key={cur.id} a={cur} data={data} ctx={ctx} onDone={() => setOpen(null)} /><Photo a={cur} ctx={ctx} /></Card></Appear> : null}
      {data.may_edit ? (open === 'new'
        ? <Appear><Card><H2>Add an add-on</H2><Editor a={null} data={data} ctx={ctx} onDone={() => setOpen(null)} /></Card></Appear>
        : <Button label="Add an add-on" variant="outline" onPress={() => setOpen('new')} testID="addon-new" />) : null}
    </View>
  );
};
