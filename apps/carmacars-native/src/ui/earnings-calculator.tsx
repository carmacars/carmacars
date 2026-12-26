import { useEffect, useRef, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { useApp, useLoad } from '@/app-state';
import { money } from '@/logic/format';
import { color, font, radius, space, type } from '@/theme';
import { Button, Chip, Field, H2, Small, Wrap, useReducedMotion } from '@/ui/kit';
import { Range } from '@/ui/inputs';
import { VinScan } from '@/ui/vin-scan';
import { YearMakeModel } from '@/ui/year-make-model';
import { DAYS, OWN_COSTS, SHARE, afterOwnCosts, estimate, monthlyAt, occupancyDays, type CalcData, type OwnCosts } from '../../../../web/src/features/owner/earnings.ts';
import { cleanVin } from '../../../../web/src/features/vin/vin.ts';

// The earnings calculator, compact, at the start of the application (web features/owner/EarningsCalculator.tsx with
// compact, migration 0354): the same inputs, outputs and words, and the same pure maths (features/owner/earnings.ts).
// The numbers come once from apply.calc (public.owner_calc_data); moving a slider asks nothing of the server. The car by
// year, make and model or by its VIN (one look-up, apply.vin, the site's lookupVin).
const dollars = (cents: number) => money(Math.round(cents / 100) * 100);

/** A number that runs to its new value (never under reduced motion). */
function useRunning(target: number) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current; from.current = target;
    if (start === target || reduce) { setShown(target); return; }
    const t0 = Date.now(); let raf = 0;
    const step = () => { const k = 1 - Math.pow(1 - Math.min(1, (Date.now() - t0) / 450), 3); setShown(Math.round(start + (target - start) * k)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, reduce]);
  return shown;
}
function Running({ cents, style, testID }: { cents: number; style?: object; testID?: string }) {
  return <Text testID={testID} style={[{ fontVariant: ['tabular-nums'] }, style]}>{dollars(useRunning(cents))}</Text>;
}

const W = color.white;
const dim = { color: 'rgba(255,255,255,0.72)' };
function Line({ k, children, testID }: { k: string; children: React.ReactNode; testID?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: space.xs, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.12)' }}>
      <Text style={[type.small, dim, { flex: 1 }]}>{k}</Text>
      <View testID={testID} style={{ flexDirection: 'row' }}>{children}</View>
    </View>
  );
}

export function EarningsCalculator() {
  const { api } = useApp();
  const calc = useLoad<CalcData | null>('apply.calc', () => api.call('apply.calc') as Promise<{ ok: true; data: CalcData | null } | { ok: false; code: string; message: string }>);
  const data = calc.data ?? null;
  const [car, setCar] = useState({ year: '', make: '', model: '', trim: '' });
  const [by, setBy] = useState<'list' | 'vin'>('list');
  const [vin, setVin] = useState('');
  const [vinMsg, setVinMsg] = useState('');
  const [body, setBody] = useState<string | null>(null);
  const [days, setDays] = useState<number>(() => occupancyDays(null));
  const touched = useRef(false);
  const [share, setShare] = useState<number>(SHARE.start);
  const [insurance, setInsurance] = useState(false);
  // REQ-540: the owner's own monthly costs, in dollars as typed
  const [own, setOwn] = useState<Record<string, string>>({});
  useEffect(() => { if (data && !touched.current) setDays(occupancyDays(data)); }, [data]);

  const lookUp = async (typed?: string) => {
    const v = cleanVin(typed ?? vin);
    if (v.length !== 17) { setVinMsg('A VIN has 17 letters and numbers.'); return; }
    setVinMsg('Looking up your VIN');
    const r = await api.call('apply.vin', { body: { vin: v } });
    if (!r.ok) { setVinMsg(r.message); return; }
    const d = (r.data as { decode: { year?: number | null; make?: string | null; model?: string | null; trim?: string | null; body_class?: string | null } | null }).decode;
    if (!d?.make) { setVinMsg('We could not look this VIN up. Choose the year, make and model instead.'); setBy('list'); return; }
    setCar({ year: String(d.year ?? ''), make: d.make ?? '', model: d.model ?? '', trim: d.trim ?? '' });
    setBody(d.body_class ?? null);
    setVinMsg(`Found it: ${[d.year, d.make, d.model, d.trim].filter(Boolean).join(' ')}.`);
  };

  const chosen = !!(car.make && car.model);
  const at = data && chosen ? monthlyAt(data, { year: Number(car.year) || null, make: car.make, model: car.model, trim: car.trim || null, body }) : null;
  const fees = data?.fees ?? { insurance_cents: null, tracker_cents: null };
  const occ = occupancyDays(data);
  const e = at ? estimate({ at: at.cents, days, occupancyDays: occ, sharePct: share, fees, season: data?.season, discountPct: data?.discount_pct }) : null;
  const peak = e ? Math.max(1, ...e.months.map((m) => m.days)) : 1;
  const insuranceInFees = fees.insurance_cents !== null;
  const ownCents: OwnCosts = Object.fromEntries(OWN_COSTS.map((c) => [c.key, Math.round((Number(own[c.key]) || 0) * 100)]));
  const after = e ? afterOwnCosts(e.average, ownCents, insuranceInFees) : null;

  return (
    <View testID="earnings-calculator" style={{ marginBottom: space.lg }}>
      <View style={{ backgroundColor: color.white, borderWidth: 1, borderColor: color.line, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg }}>
        <H2 style={{ marginTop: 0 }}>What your car could earn</H2>
        <Wrap style={{ marginBottom: space.md }}>
          <Chip label="Make and model" on={by === 'list'} onPress={() => setBy('list')} />
          <Chip label="VIN" on={by === 'vin'} onPress={() => setBy('vin')} testID="ecalc-by-vin" />
        </Wrap>
        {by === 'list'
          ? <YearMakeModel prefix="ecalc" value={car} onChange={(c) => { setCar({ ...c, trim: '' }); setBody(null); }} />
          : (
            <View>
              <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
                <View style={{ flex: 1 }}>
                  <Field label="VIN" value={vin} maxLength={20} autoCapitalize="characters" autoCorrect={false} onChangeText={(t) => setVin(t.toUpperCase())} onSubmitEditing={() => void lookUp()} returnKeyType="search" testID="ecalc-vin" />
                </View>
                <Button label="Look up" variant="outline" onPress={() => void lookUp()} style={{ marginTop: 22, minHeight: 48 }} />
              </View>
              {/* release 28: the VIN from the door-jamb barcode or a photo, then looked up at once */}
              <VinScan prefix="ecalc" onVin={(v) => { setVin(v); void lookUp(v); }} />
              <Small accessibilityLiveRegion="polite" style={{ marginTop: -space.sm, marginBottom: space.md }}>{vinMsg || 'On the ownership permit or the insurance slip.'}</Small>
            </View>
          )}
        <Range label="Days rented in an average month" value={days} min={DAYS.min} max={DAYS.max} valueText={`${days} days`} testID="ecalc-days"
          onChange={(v) => { touched.current = true; setDays(v); }}
          hint={`${occ} days is ${Math.round((occ / 30) * 100)}% of a month. Summer months run above this, winter under it, and spring and fall are the slowest. A new car takes a few months to fill.`} />
        <Range label="Your share (set in your agreement)" value={share} min={SHARE.min} max={SHARE.max} step={5} valueText={`${share}%`} onChange={setShare} testID="ecalc-share" />
        {/* REQ-540: the five costs of owning the car, each a month, typed by the owner */}
        <View testID="ecalc-costs">
          <Text style={[type.label, { marginBottom: space.sm }]}>Your costs of owning the car <Text style={{ color: color.muted, fontFamily: font.text }}>a month, optional</Text></Text>
          {OWN_COSTS.map((c) => (c.key === 'insurance' && insuranceInFees
            ? <View key={c.key} style={{ marginBottom: space.md }}><Text style={type.label}>{c.label}</Text><Small testID="ecalc-cost-insurance-fleet">On our fleet policy: {dollars(fees.insurance_cents ?? 0)}, already in the fees.</Small></View>
            : <Field key={c.key} label={c.label} help={c.hint} value={own[c.key] ?? ''} placeholder="0" keyboardType="decimal-pad" onChangeText={(t) => setOwn((o) => ({ ...o, [c.key]: t.replace(/[^\d.]/g, '') }))} testID={`ecalc-cost-${c.key}`} />))}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Switch style={{ alignSelf: 'center' }} value={insurance} onValueChange={setInsurance} trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} accessibilityLabel="Just cheaper insurance" testID="ecalc-insurance" />
          <Text style={type.body}>Just cheaper insurance</Text>
        </View>
      </View>

      <View testID="ecalc-result" accessibilityLiveRegion="polite" style={{ backgroundColor: color.black, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg, padding: space.lg, gap: space.sm }}>
        {!data ? <Text style={[type.small, dim]}>{calc.loading ? 'Loading the rates' : 'The rates could not be loaded.'}</Text> : null}
        {data && !chosen ? <>
          <Text style={[type.label, dim]}>Your estimate</Text>
          <Text style={[type.h2, { color: W }]}>Pick your car</Text>
          <Text style={[type.small, dim]}>Year, make and model, or the VIN.</Text>
        </> : null}
        {e && at ? <>
          <Text style={[type.label, dim]} testID="ecalc-class">{at.label}{at.age !== null ? ` · ${at.age === 0 ? 'this year' : `${at.age} year${at.age === 1 ? '' : 's'} old`}` : ''} · listed at about {dollars(e.listedCents)} a day{at.floored ? ' · our minimum estimate' : ''}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: space.xs }}>
            <Running cents={e.average} testID="ecalc-monthly" style={[type.hero, { color: W }]} />
            <Text style={[type.body, dim]}>a month on average{e.beforeFees ? ', before fees' : ''}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.xs }}>
            <Running cents={e.yearly} testID="ecalc-yearly" style={[type.h3, { color: W }]} />
            <Text style={[type.body, dim]}>over a year</Text>
          </View>
          <Text style={[type.small, dim]} testID="ecalc-range">From <Text style={{ color: W, fontFamily: font.semi }}>{dollars(e.slow.net)}</Text> in a slow month ({e.slow.name}) to <Text style={{ color: W, fontFamily: font.semi }}>{dollars(e.busy.net)}</Text> in a busy one ({e.busy.name}).</Text>
          {/* the year by month: the GTA season. The bars are for the eye; the sentence above says the same */}
          <View testID="ecalc-season" accessible accessibilityLabel={`Rented days by month: ${e.months.map((m) => `${m.name} ${m.days} days, ${dollars(m.net)}`).join('; ')}`}>
            <Text style={[type.label, dim, { marginBottom: space.xs }]}>Rented days by month</Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 92, gap: 3 }}>
              {e.months.map((m) => (
                <View key={m.key} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                  <Text style={{ fontSize: 10, color: W, fontVariant: ['tabular-nums'] }}>{m.days}</Text>
                  <View style={{ width: '80%', height: `${Math.round((m.days / peak) * 60)}%`, borderRadius: 3, backgroundColor: m.key === e.busy.key ? color.red : m.key === e.slow.key ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.7)' }} />
                  <Text style={{ fontSize: 10, color: 'rgba(255,255,255,0.72)' }}>{m.name.slice(0, 1)}</Text>
                </View>
              ))}
            </View>
          </View>
          <View>
            <Line k="Rental revenue, an average month"><Running cents={e.revenueAverage} style={[type.body, { color: W }]} /></Line>
            <Line k={`Your ${share}% share`}><Running cents={e.shareAverage} style={[type.body, { color: W }]} /></Line>
            <Line k="Insurance and tracker fees, every month" testID="ecalc-fees">{e.fees !== null ? <><Text style={[type.body, { color: W }]}>−</Text><Running cents={e.fees} style={[type.body, { color: W }]} /></> : <Text style={[type.body, { color: W }]}>quoted in your agreement</Text>}</Line>
            {after && after.costs > 0 ? <>
              <Line k="Your own costs, every month" testID="ecalc-own-costs"><Text style={[type.body, { color: W }]}>−</Text><Running cents={after.costs} style={[type.body, { color: W }]} /></Line>
              <Line k="Left after your costs, an average month" testID="ecalc-after-costs">{after.left < 0 ? <Text style={[type.body, { color: W }]}>−</Text> : null}<Running cents={Math.abs(after.left)} style={[type.body, { color: W }]} /></Line>
            </> : null}
          </View>
          {insurance ? (
            <View testID="ecalc-insurance-box" style={{ backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.md, padding: space.md, gap: space.xs }}>
              <Text style={[type.small, { color: W }]}><Text style={{ fontFamily: font.semi }}>On our fleet policy:</Text> {fees.insurance_cents !== null ? `${dollars(fees.insurance_cents)} a month for insurance${fees.tracker_cents !== null ? `, plus ${dollars(fees.tracker_cents)} for the tracker` : ''}.` : 'the insurance fee is quoted in your agreement.'}</Text>
              <Text style={[type.small, { color: W }]}>In your slowest month ({e.slow.name}, {e.slow.days} days rented) your share is <Text testID="ecalc-low" style={{ fontFamily: font.semi }}>{dollars(e.slow.share)}</Text>{e.fees !== null ? `, ${e.slow.net >= 0 ? `${dollars(e.slow.net)} after fees` : `${dollars(-e.slow.net)} short of the fees`}` : ' before fees'}.</Text>
            </View>
          ) : null}
          {e.short > 0 ? <Text style={[type.small, { color: color.warnOnInk }]} testID="ecalc-short">At these numbers your share does not cover the monthly fees in {e.short} of 12 months.</Text> : null}
          <View accessibilityRole="text" testID="ecalc-disclaimer" style={{ borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.12)', paddingTop: space.sm }}>
            <Text style={[type.small, { color: W, fontFamily: font.semi }]}>A rough estimate, not a promise.</Text>
            <Text style={[type.small, dim]}>We lean low on purpose. What you really earn depends on the bookings your car gets, the season, its price, its condition and how many days it is available. Some months a car earns little or nothing, and the fees are due every month, rented or not.</Text>
          </View>
        </> : null}
      </View>
    </View>
  );
}
