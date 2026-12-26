import { useMemo, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { BLANK_CAR, CALC, CAR_FIELDS as CAR_FIELD_LIST, FOOTNOTES, FUND_CAR, carDefaults, carPayoutSchedule, cents, fundCarLines, fundCars, investmentCalc, longDate, monthLabel, type CarInputs } from '@/logic/investor';
import { color, font, space, type } from '@/theme';
import { Button, Chip, Field, Notice, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { Panel, RowCards, Stat } from '@/ui/investor';

// The two interactive sheets of the investor's Live sheets (features/investor-model/Sheets.tsx), on the phone: the same
// formulas (app-words/investor-calc.ts) and the same words. Nothing is sent anywhere.
const $ = (dollars: number) => cents(Math.round(dollars * 100));
const $0 = (dollars: number) => cents(Math.round(dollars) * 100, false);
const pct = (f: number) => `${+(f * 100).toFixed(2)}%`;
const num = (s: string) => Number(String(s).replace(/[$,%\s]/g, ''));

/** A link inside a sentence (the website's link class). */
export function TextLink({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return <Text accessibilityRole="link" onPress={onPress} suppressHighlighting={false} style={{ color: color.ink, fontFamily: font.semi, textDecorationLine: 'underline', textDecorationColor: color.red }} testID={testID}>{label}</Text>;
}
/** A row of two or more choices (the website's segmented buttons). */
export function Seg({ children, label }: { children: ReactNode; label: string }) {
  return <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ marginBottom: space.md }}><Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text><Wrap>{children}</Wrap></View>;
}

export function InvestmentCalculator({ amount, start, rate, lockupMonths, reinvest, minimum }: { amount: number; start: string; rate: number; lockupMonths: number; reinvest: boolean; minimum: number }) {
  const [amt, setAmt] = useState(String(amount));
  const [date, setDate] = useState(start);
  const [r, setR] = useState(String(+(rate * 100).toFixed(2)));
  const [re, setRe] = useState(reinvest);
  const a = num(amt), rr = num(r) / 100;
  const ok = Number.isFinite(a) && a > 0 && a <= 100_000_000 && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(rr) && rr >= 0 && rr <= 1;
  const res = useMemo(() => (ok ? investmentCalc({ amount: a, start: date, rate: rr, lockupMonths, reinvest: re }, minimum) : null), [ok, a, date, rr, lockupMonths, re, minimum]);
  return (
    <View testID="model-calculator">
      <Panel title={CALC.inputs}>
        <Field label={CALC.amount} value={amt} onChangeText={setAmt} keyboardType="decimal-pad" testID="calc-amount"
          error={res?.belowMinimum ? CALC.below($0(minimum)) : null} help={CALC.minimum($0(minimum))} />
        <WhenField label={CALC.start} mode="date" value={date} onChange={setDate} testID="calc-start" />
        <Field label={CALC.rate} value={r} onChangeText={setR} keyboardType="decimal-pad" help={CALC.rateNote} testID="calc-rate" />
        <Seg label={CALC.mode}>
          <Chip label={CALC.paid} on={!re} onPress={() => setRe(false)} testID="calc-paid" />
          <Chip label={CALC.reinvest} on={re} onPress={() => setRe(true)} testID="calc-reinvest" />
        </Seg>
        <Small>{CALC.lockupNote(lockupMonths)}</Small>
      </Panel>
      {res ? <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }} testID="calc-results" accessibilityLiveRegion="polite">
          <Stat label={CALC.monthly} value={$(res.monthlyPayout)} sub={CALC.monthlySub(re, lockupMonths)} testID="calc-monthly" />
          <Stat label={CALC.lockupEnds} value={longDate(res.lockupEnds)} sub={CALC.firstPayment(longDate(res.firstPayment))} />
          <Stat label={CALC.paid36} value={$0(res.paidBy36)} sub={CALC.paid24($0(res.paidBy24))} testID="calc-paid36" />
          <Stat label={CALC.value36} value={$0(res.value36)} sub={CALC.multiple(res.multiple36.toFixed(2))} testID="calc-value" />
        </View>
        <Panel title={CALC.schedule}>
          <Small style={{ marginBottom: space.sm }}>{CALC.marked}</Small>
          <RowCards testID="calc-table" head={[CALC.cols[0], ...CALC.cols.slice(1)]} marked={[23, 35]}
            rows={res.rows.map((x) => [`${CALC.cols[0]} ${x.n}`, longDate(x.date), x.phase, $0(x.balanceStart), $(x.earned), $(x.paid), $0(x.cumPaid), $0(x.balanceEnd)])} />
          <Small>{CALC.note}</Small>
        </Panel>
      </> : <Notice tone="bad">{CALC.invalid}</Notice>}
    </View>
  );
}

const CAR_FIELDS = CAR_FIELD_LIST as ReadonlyArray<{ k: keyof CarInputs; label: string; unit: '$' | '%' | 'days' | 'text'; hint?: string }>;
type Draft = Record<keyof CarInputs, string>;
const toDraft = (c: CarInputs): Draft => Object.fromEntries(CAR_FIELDS.map((f) => [f.k, f.unit === 'text' ? String(c[f.k]) : f.unit === '%' ? String(+(Number(c[f.k]) * 100).toFixed(2)) : String(c[f.k])])) as Draft;
const fromDraft = (d: Draft): CarInputs => Object.fromEntries(CAR_FIELDS.map((f) => [f.k, f.unit === 'text' ? d[f.k] : f.unit === '%' ? (num(d[f.k]) || 0) / 100 : num(d[f.k]) || 0])) as unknown as CarInputs;

export function FundACar({ firstMonth, dailyRateCents }: { firstMonth: string; dailyRateCents?: number | null }) {
  const [cars, setCars] = useState<Draft[]>([toDraft(carDefaults(dailyRateCents))]);
  const [open, setOpen] = useState(0);
  const parsed = cars.map(fromDraft);
  const { each, total } = fundCars(parsed);
  const sched = carPayoutSchedule(firstMonth, total.cash);
  const set = (i: number, k: keyof CarInputs, v: string) => setCars((cs) => cs.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  const lines = fundCarLines($0, pct, FUND_CAR.na);
  const names = parsed.map((c, i) => c.name || FUND_CAR.car(i + 1));
  const many = parsed.length > 1;
  return (
    <View testID="model-fund-car">
      <Panel title={FUND_CAR.yourCars}>
        {many ? <Seg label={FUND_CAR.carToEdit}>{cars.map((_, i) => <Chip key={i} label={FUND_CAR.car(i + 1)} on={open === i} onPress={() => setOpen(i)} />)}</Seg> : null}
        {CAR_FIELDS.map((f) => (
          <Field key={`${open}-${f.k}`} label={f.label} value={cars[open]?.[f.k] ?? ''} onChangeText={(v) => set(open, f.k, v)} help={f.hint}
            keyboardType={f.unit === 'text' ? 'default' : 'decimal-pad'} testID={`car-${f.k}`} />
        ))}
        {cars.length < 3 ? <Button variant="outline" label={FUND_CAR.add} testID="car-add" onPress={() => { setCars((c) => [...c, toDraft({ ...BLANK_CAR, name: FUND_CAR.car(c.length + 1) })]); setOpen(cars.length); }} /> : null}
        {many ? <Button variant="outline" label={FUND_CAR.remove(open + 1)} onPress={() => { setCars((c) => c.filter((_, j) => j !== open)); setOpen(0); }} /> : null}
      </Panel>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }} accessibilityLiveRegion="polite">
        <Stat label={FUND_CAR.monthly} value={$0(total.cash)} sub={many ? FUND_CAR.together(cars.length) : FUND_CAR.paidOn10th} testID="car-cash" />
        <Stat label={FUND_CAR.yearly} value={$0(total.yearlyCash)} sub={FUND_CAR.afterDep($0(total.yearlyNet))} />
        <Stat label={FUND_CAR.roi} value={pct(total.roi)} sub={FUND_CAR.roiSub} />
        <Stat label={FUND_CAR.payback} value={total.paybackMonths === null ? FUND_CAR.na : FUND_CAR.paybackMonths(total.paybackMonths.toFixed(1))} sub={FUND_CAR.paybackSub} />
      </View>
      <Panel title={FUND_CAR.byMonth}>
        <RowCards head={[FUND_CAR.line, ...names, ...(many ? [FUND_CAR.allCars] : [])]} marked={[...FUND_CAR.strong]}
          rows={FUND_CAR.lines.map((l, i) => [l, ...each.map((r) => lines[i]!(r)), ...(many ? [lines[i]!(total)] : [])])} />
      </Panel>
      <Panel title={FUND_CAR.schedule}>
        <RowCards head={FUND_CAR.cols} rows={sched.map((x) => [monthLabel(x.month), longDate(x.paidOn), $0(x.payout), $0(x.cumulative)])} />
        <Small>{FUND_CAR.note(FOOTNOTES.illustration)}</Small>
      </Panel>
    </View>
  );
}
