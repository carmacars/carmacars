import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { EXAMPLE_AMOUNTS, FILE_PATHS, FOOTNOTES, MINE_STATE, MODEL, MODEL_TABS, RAISE, TERMS, cents, firstOfNextMonth, longDate, monthLabel, multiplierOf, optionOneRow,
  type MineSummary, type ModelTerms } from '@/logic/investor';
import { color, font, space, type } from '@/theme';
import { Button, Chip, Notice, Screen, Small, Wrap } from '@/ui/kit';
import { Gate, Panel, RowCards, Stat, Tabs, useFile, useInvestor } from '@/ui/investor';
import { FundACar, InvestmentCalculator, TextLink } from '@/ui/investor-sheets';

// Live sheets (app/investor/model/page.tsx, features/investor-model/View.tsx): the investor's own investment from their
// records, the calculator, how it works and the fund-a-car calculator, as four tabs; Excel and PDF downloads of the same.
// ?tab= and ?reinvest= as on the website.
type Key = (typeof MODEL_TABS)[number][0];
const TABS = MODEL_TABS.map(([key, label]) => ({ key, label }));
interface Model { terms: ModelTerms; mine: MineSummary; calc: { amount: number; start: string; rate: number; reinvest: boolean } }

export default function InvestorModel() {
  const p = useLocalSearchParams<{ tab?: string; reinvest?: string }>();
  const router = useRouter();
  const tab: Key = TABS.find((t) => t.key === p.tab)?.key ?? 'mine';
  const rq = p.reinvest === '1' || p.reinvest === '0' ? p.reinvest : undefined;
  const reinvest = rq === undefined ? undefined : rq === '1';
  const l = useInvestor<Model>(`investor.model:${rq ?? ''}`, 'investor.model', { query: { reinvest: rq } });
  const file = useFile();
  const go = (to: string) => router.push(to as never);
  return (
    <Screen testID="investor-model" onRefresh={l.reload} refreshing={l.refreshing}>
      <Stack.Screen options={{ title: MODEL.title }} />
      <Text style={[type.eyebrow, { color: color.red }]}>{MODEL.eyebrow}</Text>
      <Text accessibilityRole="header" style={[type.h1, { marginTop: space.xs }]}>{MODEL.title}</Text>
      <Small style={{ marginBottom: space.md }}>{MODEL.lead}</Small>
      <Button label={MODEL.excel} onPress={() => void file.open(FILE_PATHS.model('excel', reinvest))} busy={file.busy === FILE_PATHS.model('excel', reinvest)} testID="model-excel" />
      <Button label={MODEL.pdf} variant="outline" onPress={() => void file.open(FILE_PATHS.model('pdf', reinvest))} busy={file.busy === FILE_PATHS.model('pdf', reinvest)} testID="model-pdf" />
      {file.error ? <Notice tone="bad">{file.error}</Notice> : null}
      <Tabs tabs={TABS} current={tab} onChange={(k) => router.setParams({ tab: k === 'mine' ? undefined : k })} />
      {!l.data ? <Gate l={l} label="Loading your sheets" failed={MODEL.loadFailed} /> : <>
        {tab === 'mine' ? <Mine m={l.data} go={go} setReinvest={(v) => router.setParams({ reinvest: v ? '1' : '0' })} />
          : tab === 'calculator' ? <InvestmentCalculator amount={l.data.calc.amount} start={l.data.calc.start} rate={l.data.calc.rate} lockupMonths={l.data.terms.lockup_months} reinvest={l.data.calc.reinvest} minimum={l.data.terms.min_cents / 100} />
          : tab === 'how' ? <How terms={l.data.terms} />
          : <FundACar firstMonth={firstOfNextMonth(l.data.terms.today)} dailyRateCents={l.data.terms.sheet_daily_rate_cents} />}
        <Small style={{ marginTop: space.md }}>{MODEL.footer}</Small>
      </>}
    </Screen>
  );
}

function Mine({ m, go, setReinvest }: { m: Model; go: (to: string) => void; setReinvest: (v: boolean) => void }) {
  const { mine, terms } = m;
  if (mine.rows.length === 0 && mine.investedCents === 0) return (
    <Panel title={MODEL.emptyTitle} testID="model-mine-empty">
      <Text style={type.body}>{MODEL.emptyBody} <TextLink label={MODEL.emptyLink} onPress={() => go('/investor/model?tab=calculator')} />.</Text>
    </Panel>
  );
  return (
    <View testID="model-mine">
      <View style={{ gap: space.sm, marginBottom: space.md }}>
        <Stat ink label={MODEL.invested} value={mine.investedCents} sub={mine.principalCents !== mine.investedCents ? MODEL.paidIn(cents(mine.principalCents)) : terms.legal_name} testID="mine-invested" />
        <Stat label={MODEL.start} value={mine.startDate ? longDate(mine.startDate) : MODEL.notSet} sub={MODEL.startSub} />
        <Stat label={MODEL.yearly} value={mine.yearlyBps !== null ? `${+(mine.yearlyBps / 100).toFixed(2)}%` : MODEL.notSet} sub={MODEL.yearlySub} />
        <Stat label={MODEL.lockupEnds} value={mine.lockupEnd ? longDate(mine.lockupEnd) : MODEL.notSet} sub={mine.lockupEnd && mine.lockupEnd > terms.today ? MODEL.lockupWaiting : MODEL.earning} />
        <Stat label={MODEL.payouts} value={mine.payoutsMadeCents} sub={`${MODEL.payments(mine.payoutsMadeCount)}${mine.reinvestedCents ? MODEL.reinvestedAlso(cents(mine.reinvestedCents)) : ''}`} testID="mine-paid" />
        <Stat label={mine.next?.mode === 'reinvest' ? MODEL.nextReturn : MODEL.nextPayout} value={mine.next ? mine.next.cents : MODEL.notYet} testID="mine-next"
          sub={mine.next ? MODEL.nextSub(mine.next.estimated, mine.next.mode === 'reinvest', longDate(mine.next.date)) : MODEL.afterLockup} />
      </View>
      <Panel title={MODEL.schedule(mine.rows.length)}>
        <Small style={{ marginBottom: space.sm }}>{MODEL.scheduleLead}</Small>
        <Text style={[type.label, { marginBottom: space.xs }]}>{MODEL.monthsAhead}</Text>
        <Wrap style={{ marginBottom: space.md }}>
          <Chip label={MODEL.paidMonthly} on={!mine.reinvest} onPress={() => setReinvest(false)} testID="mine-paid-toggle" />
          <Chip label={MODEL.reinvested} on={mine.reinvest} onPress={() => setReinvest(true)} testID="mine-reinvest-toggle" />
        </Wrap>
        {mine.reinvest !== (mine.election === 'reinvest') ? <Text style={[type.small, { color: color.ink, marginBottom: space.sm }]}>{MODEL.comparing(mine.reinvest, mine.election)} <TextLink label={MODEL.comparingLink} onPress={() => go('/investor/profile')} />.</Text> : null}
        <RowCards testID="mine-schedule" head={[MODEL.colMonth, MODEL.colPaidOn(mine.reinvest), MODEL.colOpening, MODEL.colReturn, MODEL.colStatus]}
          rows={mine.rows.map((x) => [monthLabel(x.month), longDate(x.date), cents(x.openingCents), cents(x.returnCents), x.mode === 'reinvest' && x.state === 'projected' ? MODEL.projectedReinvested : MINE_STATE[x.state] ?? x.state])} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: space.sm }}>
          <Text style={[type.body, { color: color.ink, fontFamily: font.semi, flexShrink: 1 }]}>{MODEL.aheadTotal}</Text>
          <Text style={[type.body, { color: color.ink, fontFamily: font.semi, fontVariant: ['tabular-nums'] }]}>{cents(mine.reinvest ? mine.projectedReinvestedCents : mine.projectedPaidCents)}</Text>
        </View>
        <Small style={{ marginBottom: space.sm }}>{MODEL.aheadTo(mine.reinvest)}</Small>
        <Text style={type.small}>{MODEL.projectedNote} <TextLink label={MODEL.projectedLink} onPress={() => go('/investor/statements')} />.</Text>
      </Panel>
    </View>
  );
}

function How({ terms }: { terms: ModelTerms }) {
  const mult = multiplierOf(terms);
  return (
    <View testID="model-how">
      {mult ? <Panel ink>
        <Text style={[type.hero, { color: color.white }]}>{mult}x</Text>
        <Text style={[type.body, { color: color.white }]}>{MODEL.multiplierWhat}</Text>
        <Text style={[type.small, { color: color.quiet, marginTop: space.sm }]}>{MODEL.multiplierNote(FOOTNOTES.internal)}</Text>
      </Panel> : null}
      <Panel title={MODEL.terms} testID="how-terms">
        {TERMS.map(([k, v]) => <View key={k} style={{ marginBottom: space.sm }}><Text style={[type.label]}>{k}</Text><Text style={type.body}>{v}</Text></View>)}
      </Panel>
      <Panel title={MODEL.examples(RAISE.option1.lowPct, RAISE.option1.highPct)}>
        {/* whole dollars, as the terms above and the deck say them ($4,167 a month, not $4,166.67) */}
        <RowCards testID="how-examples" head={[MODEL.exAmount, MODEL.exMonthly(RAISE.option1.lowPct), MODEL.exMonthly(RAISE.option1.highPct), MODEL.exYearly(RAISE.option1.lowPct), MODEL.exYearly(RAISE.option1.highPct)]}
          rows={EXAMPLE_AMOUNTS.map((a) => { const x = optionOneRow(a); return [cents(a * 100, false), cents(Math.round(x.monthlyLow) * 100, false), cents(Math.round(x.monthlyHigh) * 100, false), cents(Math.round(x.yearlyLow * 100), false), cents(Math.round(x.yearlyHigh * 100), false)]; })} />
        <Small>{MODEL.examplesNote(FOOTNOTES.offer)}</Small>
      </Panel>
    </View>
  );
}
