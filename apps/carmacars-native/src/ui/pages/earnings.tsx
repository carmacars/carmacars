import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SearchList } from '@/ui/search-list';
import { PanResponder, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useApp } from '@/app-state';
import { money } from '@/logic/format';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Button, Chip, Field, Row, Wrap, useReducedMotion } from '@/ui/kit';
import { Choice, Sheet } from '@/ui/book/parts';
import { CALC_WORDS as W, DAYS, OWN_COSTS, SHARE, afterOwnCosts, estimate, monthlyAt, occupancyDays, type CalcData } from '../../../../../web/src/features/owner/earnings.ts';
import { applyHref } from '../../../../../web/src/features/owner/apply-schema.ts';
import { MAKES, cleanVin, yearChoices } from '../../../../../web/src/features/vin/vin.ts';
import { Icon } from '@/ui/icons';
import { OWN_DRAG } from '@/ui/hold-page';

// List your car's earnings calculator (REQ-844 wave 3), as the website's (features/owner/EarningsCalculator.tsx): the car by
// year, make and model (the models of that make and year from the site's list) or by its VIN (one look-up), the days and
// share sliders, the owner's own costs, and the estimate. Every number comes from the same pure maths over the same page
// numbers (public.owner_calc_data, read with the page): moving a slider asks nothing of the server.

const dollars = (cents: number) => money(Math.round(cents / 100) * 100);
type Car = { year: string; make: string; model: string; trim: string };

/** A number that runs to its new value (never under Reduce Motion), as the site's Running. */
function Running({ cents, style }: { cents: number; style?: object }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(cents);
  const from = useRef(cents);
  useEffect(() => {
    const start = from.current; from.current = cents;
    if (start === cents || reduce) { setShown(cents); return; }
    const t0 = Date.now(); let raf = 0;
    const step = () => { const k = 1 - Math.pow(1 - Math.min(1, (Date.now() - t0) / 450), 3); setShown(Math.round(start + (cents - start) * k)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [cents, reduce]);
  return <Text style={style}>{dollars(shown)}</Text>;
}

/** A range input: drag or tap the track; the screen reader moves it a step at a time. */
function Slider({ label, value, min, max, step, out, onChange, testID }: { label: string; value: number; min: number; max: number; step: number; out: string; onChange: (v: number) => void; testID?: string }) {
  const width = useRef(1);
  const snap = (x: number) => Math.min(max, Math.max(min, Math.round((min + (x / width.current) * (max - min)) / step) * step));
  const cb = useRef(onChange); cb.current = onChange;
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => cb.current(snap(e.nativeEvent.locationX)), onPanResponderMove: (e) => cb.current(snap(e.nativeEvent.locationX))
  })).current;
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <View style={{ marginBottom: space.md }}>
      <Row style={{ justifyContent: 'space-between' }}><Text style={type.label}>{label}</Text><Text style={[type.label, { fontFamily: font.displaySemi }]}>{out}</Text></Row>
      <View testID={testID} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ min, max, now: value, text: out }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onChange(Math.min(max, Math.max(min, value + (e.nativeEvent.actionName === 'increment' ? step : -step))))}
        onLayout={(e) => { width.current = Math.max(1, e.nativeEvent.layout.width); }} style={s.track} nativeID={OWN_DRAG} {...pan.panHandlers}>
        <View style={s.rail}><View style={[s.fill, { width: `${pct}%` }]} /></View>
        <View pointerEvents="none" style={[s.thumb, { left: `${pct}%` }]} />
      </View>
    </View>
  );
}

/** A select as on the site: the chosen value, and a sheet of choices. */
function Select({ label, value, placeholder, options, onChange, disabled, testID }: { label: string; value: string; placeholder: string; options: Array<[string, string]>; onChange: (v: string) => void; disabled?: boolean; testID?: string }) {
  const [open, setOpen] = useState(false);
  const shown = options.find(([v]) => v === value)?.[1];
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}: ${shown ?? placeholder}`} disabled={disabled} onPress={() => setOpen(true)} style={[s.select, disabled && { opacity: 0.5 }]}>
        <Text style={[type.body, { color: shown ? color.ink : color.muted, flex: 1 }]}>{shown ?? placeholder}</Text><Icon name="down" size={18} tint={color.ink} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <SearchList items={options} find={([, l]) => l}>{([v, l]) => <Choice label={l} on={v === value} onPress={() => { onChange(v); setOpen(false); }} />}</SearchList>
      </Sheet>
    </View>
  );
}

export function Earnings({ data }: { data: CalcData | null }) {
  const { api, open } = useApp();
  const [car, setCar] = useState<Car>({ year: '', make: '', model: '', trim: '' });
  const [by, setBy] = useState<'list' | 'vin'>('list');
  const [otherMake, setOtherMake] = useState(false);
  const [otherModel, setOtherModel] = useState(false);
  const [models, setModels] = useState<{ key: string; list: string[] } | null>(null);
  const [vin, setVin] = useState('');
  const [vinMsg, setVinMsg] = useState('');
  const [body, setBody] = useState<string | null>(null);
  const occ = occupancyDays(data);
  const [days, setDays] = useState(occ);
  const [share, setShare] = useState<number>(SHARE.start);
  const [insurance, setInsurance] = useState(false);
  const [own, setOwn] = useState<Record<string, string>>({});

  // the models of that make and year, as the site's list reads them (vinModels)
  const year = Number(car.year);
  const key = car.make && year && !otherMake ? `${car.make}|${year}` : '';
  useEffect(() => {
    if (!key) return;
    let live = true;
    void api.call('pages.vinModels', { query: { make: car.make, year: String(year) } }).then((r) => {
      if (!live) return;
      const list = r.ok ? r.data : [];
      setModels({ key, list });
      setOtherModel(list.length === 0 || (!!car.model && !list.includes(car.model)));
    });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = !key ? [] : models?.key === key ? models.list : null;
  const typedModel = otherMake || (list !== null && (otherModel || (!list.length && !!car.make && !!year)));

  const lookUp = async () => {
    const v = cleanVin(vin);
    if (v.length !== 17) { setVinMsg(W.vinLen); return; }
    setVinMsg(W.vinLooking);
    const r = await api.call('pages.vinLookup', { body: { vin: v } });
    if (!r.ok) { setVinMsg(r.message); return; }
    const d = r.data.decode;
    if (!d?.make) { setVinMsg(W.vinNone); setBy('list'); return; }
    setCar({ year: String(d.year ?? ''), make: d.make ?? '', model: d.model ?? '', trim: d.trim ?? '' });
    setBody(d.body_class ?? null);
    setVinMsg(W.vinFound([d.year, d.make, d.model, d.trim].filter(Boolean).join(' ')));
  };

  const chosen = !!(car.make && car.model);
  const at = data && chosen ? monthlyAt(data, { year: year || null, make: car.make, model: car.model, trim: car.trim || null, body }) : null;
  const fees = data?.fees ?? { insurance_cents: null, tracker_cents: null };
  const e = at ? estimate({ at: at.cents, days, occupancyDays: occ, sharePct: share, fees, season: data?.season, discountPct: data?.discount_pct }) : null;
  const peak = e ? Math.max(1, ...e.months.map((m) => m.days)) : 1;
  const insuranceInFees = fees.insurance_cents !== null;
  const after = e ? afterOwnCosts(e.average, Object.fromEntries(OWN_COSTS.map((c) => [c.key, Math.round((Number(own[c.key]) || 0) * 100)])), insuranceInFees) : null;
  const pick = (c: Partial<Car>) => { setCar((x) => ({ ...x, ...c })); setBody(null); };

  return (
    <View style={s.wrap} testID="earnings-calculator">
      <Text accessibilityRole="header" style={type.h2}>{W.h}</Text>
      <Text style={[type.small, { marginTop: space.xs, marginBottom: space.md }]}>{W.lead(occ, dollars(data?.target?.typical_cents ?? 120000))}</Text>
      <Wrap style={{ marginBottom: space.md }}>
        <Chip label={W.byList} on={by === 'list'} onPress={() => setBy('list')} />
        <Chip label={W.byVin} on={by === 'vin'} onPress={() => setBy('vin')} testID="ecalc-by-vin" />
      </Wrap>
      {by === 'list' ? (
        <View>
          <Select label={W.year} value={car.year} placeholder={W.choose} options={yearChoices().map((y) => [String(y), String(y)])} onChange={(v) => pick({ year: v })} testID="ecalc-year" />
          {otherMake ? <Field label={W.make} value={car.make} onChangeText={(v) => pick({ make: v })} />
            : <Select label={W.make} value={car.make} placeholder={W.choose} options={[...MAKES.map((m): [string, string] => [m, m]), ['__other', W.anotherMake]]}
                onChange={(v) => { if (v === '__other') { setOtherMake(true); pick({ make: '', model: '' }); } else pick({ make: v, model: '' }); }} testID="ecalc-make" />}
          {typedModel ? <Field label={W.model} value={car.model} onChangeText={(v) => pick({ model: v })} />
            : <Select label={W.model} value={car.model} placeholder={list === null ? W.loadingModels : car.make && year ? W.choose : W.yearMakeFirst} disabled={!list?.length}
                options={[...(list ?? []).map((m): [string, string] => [m, m]), ['__other', W.anotherModel]]}
                onChange={(v) => { if (v === '__other') { setOtherModel(true); pick({ model: '' }); } else pick({ model: v }); }} testID="ecalc-model" />}
        </View>
      ) : (
        <View>
          <Text style={[type.label, { marginBottom: space.xs }]}>{W.vin}</Text>
          <Row style={{ alignItems: 'stretch' }}>
            <TextInput accessibilityLabel={W.vin} value={vin} maxLength={20} autoCorrect={false} autoCapitalize="characters" onChangeText={(v) => setVin(v.toUpperCase())}
              onSubmitEditing={() => void lookUp()} style={s.input} testID="ecalc-vin" />
            <Button label={W.lookUp} variant="outline" onPress={() => void lookUp()} />
          </Row>
          <Text accessibilityLiveRegion="polite" style={[type.small, { marginTop: space.xs, marginBottom: space.md }]}>{vinMsg || W.vinHint}</Text>
        </View>
      )}
      <Slider label={W.days} value={days} min={DAYS.min} max={DAYS.max} step={1} out={W.daysOut(days)} onChange={setDays} testID="ecalc-days" />
      <Text style={[type.small, { marginTop: -space.sm, marginBottom: space.md }]}>{W.daysHint(occ)}</Text>
      <Slider label={`${W.share} (${W.shareOpt})`} value={share} min={SHARE.min} max={SHARE.max} step={5} out={`${share}%`} onChange={setShare} testID="ecalc-share" />
      <Text style={[type.label, { marginBottom: space.sm }]}>{W.costs} <Text style={[type.small]}>{W.costsOpt}</Text></Text>
      {OWN_COSTS.map((c) => (c.key === 'insurance' && insuranceInFees
        ? <View key={c.key} style={{ marginBottom: space.md }}><Text style={type.label}>{c.label}</Text><Text style={type.small}>{W.fleetIns(dollars(fees.insurance_cents ?? 0))}</Text></View>
        : <Field key={c.key} label={c.label} help={c.hint} value={own[c.key] ?? ''} placeholder="0" keyboardType="decimal-pad" onChangeText={(v) => setOwn((o) => ({ ...o, [c.key]: v.replace(/[^\d.]/g, '') }))} />))}
      <Row style={{ justifyContent: 'space-between', marginBottom: space.md }}>
        <Text style={[type.body, { color: color.ink, flex: 1 }]}>{W.cheaper}</Text>
        <Switch style={{ alignSelf: 'center' }} value={insurance} onValueChange={setInsurance} trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} accessibilityLabel={W.cheaper} testID="ecalc-insurance" />
      </Row>

      <View style={s.out} accessibilityLiveRegion="polite" testID="ecalc-result">
        {!data ? <Text style={[type.body, { color: color.quiet }]}>{W.loading}</Text> : null}
        {data && !chosen ? <><Text style={s.kicker}>{W.kicker}</Text><Text style={[s.big, { color: color.quiet }]}>{W.pick}</Text><Text style={[type.small, { color: color.quiet }]}>{W.pickNote}</Text></> : null}
        {e && at ? (
          <Appear>
            <Text style={s.kicker}>{W.klass(at.label, at.age, dollars(e.listedCents), at.floored)}</Text>
            <Text style={[type.body, { color: color.white }]}><Running cents={e.average} style={s.big} /> {W.month(e.beforeFees)}</Text>
            <Text style={[type.body, { color: color.line, marginTop: space.xs }]}><Running cents={e.yearly} style={[s.mid]} /> {W.year1}</Text>
            <Text style={[type.small, { color: color.quiet, marginTop: space.sm }]}>{W.range(dollars(e.slow.net), e.slow.name, dollars(e.busy.net), e.busy.name)}</Text>
            <Text style={[type.label, { color: color.quiet, marginTop: space.md }]}>{W.seasonH}</Text>
            <View style={s.bars} accessibilityLabel={`${W.seasonH}: ${e.months.map((m) => `${m.name} ${m.days}`).join(', ')}`}>
              {e.months.map((m) => (
                <View key={m.key} style={s.barCol}>
                  <Text style={[type.small, { color: color.quiet, fontSize: 10 }]}>{m.days}</Text>
                  <View style={[s.bar, { height: Math.max(4, Math.round((m.days / peak) * 64)) }, m.key === e.busy.key ? { backgroundColor: color.red } : m.key === e.slow.key ? { backgroundColor: color.muted } : null]} />
                  <Text style={[type.small, { color: color.quiet, fontSize: 11 }]}>{m.name.slice(0, 1)}</Text>
                </View>))}
            </View>
            {[[W.revenue, <Running key="r" cents={e.revenueAverage} style={s.line} />], [W.yourShare(share), <Running key="s" cents={e.shareAverage} style={s.line} />],
              [W.fees, e.fees !== null ? <Text key="f" style={s.line}>−<Running cents={e.fees} style={s.line} /></Text> : <Text key="f" style={s.line}>{W.feesQuoted}</Text>],
              ...(after && after.costs > 0 ? [[W.ownCosts, <Text key="o" style={s.line}>−<Running cents={after.costs} style={s.line} /></Text>],
                [W.left, <Text key="l" style={s.line}>{after.left < 0 ? '−' : ''}<Running cents={Math.abs(after.left)} style={s.line} /></Text>]] : [])].map(([k, v], i) => (
              <Row key={i} style={s.lineRow}><Text style={[type.small, { color: color.quiet, flex: 1 }]}>{k as string}</Text>{v as ReactNode}</Row>))}
            {insurance ? (
              <View style={s.ins} testID="ecalc-insurance-box">
                <Text style={[type.small, { color: color.white }]}><Text style={{ fontFamily: font.semi }}>{W.insFleet}</Text>{W.insLine(fees.insurance_cents !== null ? dollars(fees.insurance_cents) : null, fees.tracker_cents !== null ? dollars(fees.tracker_cents) : null)}</Text>
                <Text style={[type.small, { color: color.white, marginTop: space.xs }]}>{W.slowest(e.slow.name, e.slow.days, dollars(e.slow.share), e.fees !== null ? (e.slow.net >= 0 ? `${dollars(e.slow.net)} after fees` : `${dollars(-e.slow.net)} short of the fees`) : null)}</Text>
              </View>) : null}
            {e.short > 0 ? <Text style={[type.small, { color: color.warnOnInk, marginTop: space.sm }]}>{W.short(e.short)}</Text> : null}
            <View style={s.rough}>
              <Text style={[type.small, { color: color.white, fontFamily: font.semi }]}>{W.roughH}</Text>
              <Text style={[type.small, { color: color.quiet }]}>{W.rough}</Text>
            </View>
            <Button label={W.apply} onPress={() => open(applyHref({ year: year || undefined, make: car.make, model: car.model, vin: by === 'vin' ? cleanVin(vin) : undefined, estimate_cents: e.average > 0 ? e.average : undefined }))} testID="ecalc-apply" />
          </Appear>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginHorizontal: space.lg, marginTop: space.xl },
  track: { height: 40, justifyContent: 'center' },
  rail: { height: 6, borderRadius: 3, backgroundColor: color.line, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: color.red },
  thumb: { position: 'absolute', width: 24, height: 24, marginLeft: -12, borderRadius: 12, backgroundColor: color.white, borderWidth: 2, borderColor: color.red },
  select: { minHeight: 48, flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, paddingHorizontal: space.md, backgroundColor: color.white },
  input: { flex: 1, minHeight: 48, borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, paddingHorizontal: space.md, fontFamily: font.text, fontSize: 16, color: color.ink, backgroundColor: color.white },
  out: { marginTop: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: color.black, gap: 2 },
  kicker: { ...type.eyebrow, color: color.redOnInk, marginBottom: space.xs },
  big: { fontFamily: font.displayHeavy, fontSize: 40, lineHeight: 44, color: color.white },
  mid: { fontFamily: font.display, fontSize: 22, color: color.white },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, marginTop: space.xs, height: 100 },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
  bar: { width: '100%', borderRadius: 3, backgroundColor: color.quiet },
  line: { fontFamily: font.semi, fontSize: 15, color: color.white },
  lineRow: { justifyContent: 'space-between', paddingVertical: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.body },
  ins: { marginTop: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: color.ink },
  rough: { marginTop: space.md, marginBottom: space.md, paddingLeft: space.md, borderLeftWidth: 3, borderLeftColor: color.red, gap: 2 }
});

