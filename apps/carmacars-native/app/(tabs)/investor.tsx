import { Text, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { HOME, INVESTOR_INFO, RAISE, cents, day, investorPlan, monthYear, statementState, type DeckTraction, type InvestorHome, type ReturnRow } from '@/logic/investor';
import { color, space, type } from '@/theme';
import { Button, Screen, Small, Wrap } from '@/ui/kit';
import { LinkText } from '@/ui/owner-cars';
import { newestFirst } from '../../../../web/src/lib/sort.ts';
import { ActionTiles, Blended, DocRow, Gate, Hero, InvestorMenu, LineChart, More, Panel, Ring, Stat, Stats, Term, Timeline, Traction, useInvestor, VisitorPulse, WhatsNew,
  type BlendedPlan, type FeedItem, type Tile } from '@/ui/investor';

// The investor's home (app/investor/page.tsx): what needs them first, their own money, the schedule, the deck, the
// business's traction and What's new, from their own records only. The portal's menu sits under it.
interface Home { home: InvestorHome; rows: ReturnRow[]; deck: boolean; toSign: number; traction: DeckTraction | null; blended: BlendedPlan[]; feed: FeedItem[]; today: string }

export default function InvestorTab() {
  const router = useRouter();
  const l = useInvestor<Home>('investor.home', 'investor.home');
  const go = (to: string) => router.push(to as never);
  if (!l.data) return <><Tabs.Screen options={{ title: HOME.title }} /><Gate l={l} label="Loading your investments" failed={HOME.loadFailed} /></>;
  const { home: h, rows, deck, toSign, traction, blended, feed, today } = l.data;
  const plan = investorPlan(h, rows, today);
  const attention: Tile[] = [
    ...(toSign ? [{ key: 'sign', title: HOME.toSign(toSign), note: HOME.toSignNote, cta: HOME.toSignCta, onPress: () => go('/investor/documents?tab=sign'), urgent: true, testID: 'investor-to-sign' }] : []),
    ...h.redemptions.map((r, i) => ({ key: `r${i}`, title: HOME.redemption(cents(r.amount_cents), day(r.redemption_date)), note: HOME.redemptionNote(day(r.notice_date)), cta: HOME.redemptionCta, onPress: () => go('/investor/profile') })),
    ...h.held.map((r, i) => ({ key: `h${i}`, title: HOME.held(monthYear(r.return_month), cents(r.return_cents)), note: r.hold_reason ?? undefined, cta: HOME.heldCta, onPress: () => go('/investor/documents') }))
  ];
  const reinvesting = h.investments.length > 0 && h.investments.every((x) => x.mode === 'reinvest');
  return (
    <Screen onRefresh={l.reload} refreshing={l.refreshing} testID="investor-home" grouped>
      <Tabs.Screen options={{ title: HOME.title }} />
      <ActionTiles items={attention} title={HOME.needsYou} />
      <Hero testID="investor-hero" kicker={HOME.kicker(h.agreement?.agreement_number ?? null)} title={h.investor.legal_name}
        lead={h.investments.length ? `${reinvesting ? HOME.leadReinvest : HOME.leadPaid} ${HOME.leadRecords}` : HOME.leadNone}
        stats={h.investments.length ? <Stats>
          <Stat ink big label={HOME.invested} value={plan.investedCents} testID="investor-total-invested" />
          <Stat ink label={reinvesting ? HOME.reinvestedToDate : HOME.paidToDate} value={reinvesting ? plan.reinvestedCents : plan.paidCents} testID="investor-paid-to-date"
            sub={plan.earnedCents > 0 ? HOME.earnedInAll(cents(plan.earnedCents)) : HOME.firstAfterLockup} />
          <Stat ink label={reinvesting ? HOME.nextReturn : HOME.nextPayment} value={plan.next ? plan.next.cents : HOME.notSetYet} testID="investor-next-payment"
            sub={plan.next ? HOME.nextSub(plan.next.estimated, reinvesting, day(plan.next.date)) : null} />
        </Stats> : undefined}
        media={plan.chart.labels.length > 1 ? <>
          <Text style={[type.eyebrow, { marginBottom: space.sm }]}>{HOME.chartEyebrow}</Text>
          <LineChart title={HOME.chartTitle} labels={plan.chart.labels} fmt={(v) => cents(Math.round(v / 100) * 100, false)} series={[
            { key: 'inv', label: HOME.chartInvested, values: plan.chart.invested, tone: 'ink' },
            { key: 'ret', label: HOME.chartReturns, values: plan.chart.returns, tone: 'accent' },
            { key: 'proj', label: HOME.chartProjected, values: plan.chart.projected, tone: 'dash' }]} />
        </> : undefined} />
      {h.investments.map((x) => {
        const locked = x.lockup_end_date > today;
        const total = Math.max(1, (Date.parse(x.lockup_end_date) - Date.parse(x.investment_date)) / 86_400_000);
        const gone = Math.max(0, Math.min(total, (Date.parse(today) - Date.parse(x.investment_date)) / 86_400_000));
        const pct = Math.round((gone / total) * 100);
        return (
          <Panel key={x.id} testID="investment">
            <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text style={[type.eyebrow, { color: color.red }]}>{HOME.investmentKicker(x.is_initial === false, day(x.investment_date))}</Text>
                <Text accessibilityRole="header" style={type.h3}>{HOME.invested} <Text style={{ color: color.red }} testID="invested-amount">{cents(x.invested_amount_cents)}</Text></Text>
              </View>
              {locked ? <Ring value={gone} max={total} title={HOME.lockupRing(pct, day(x.lockup_end_date))} label={`${pct}%`} sub={HOME.lockupSub} accent />
                : <Ring value={1} max={1} title={HOME.earningRing} label="✓" sub={HOME.earningSub} />}
            </View>
            <Term k={HOME.yearlyPercentage} v={`${(x.yearly_bps / 100).toFixed(2)}%`} info={{ text: INVESTOR_INFO.yearly_percentage, topic: 'the Yearly Percentage' }} />
            <Term k={HOME.returns} v={x.mode === 'reinvest' ? HOME.reinvested : HOME.paidMonthly} info={{ text: INVESTOR_INFO.returns_mode, topic: 'how returns are handled' }} />
            <Term k={HOME.nextPaymentDate} v={day(x.next_payment_date)} />
            <More summary={HOME.more}>
              <Term k={HOME.principal} v={cents(x.principal_cents)} />
              <Term k={HOME.reinvestedToDate} v={cents(x.reinvested_cents)} />
              <Term k={HOME.redeemedToDate} v={cents(x.redeemed_cents)} />
              <Term k={HOME.investmentDate} v={day(x.investment_date)} />
              <Term k={HOME.lockupEndDate} v={`${day(x.lockup_end_date)}${locked ? HOME.lockupNoReturn : ''}`} info={{ text: INVESTOR_INFO.lockup_end, topic: 'the lockup' }} />
            </More>
          </Panel>
        );
      })}
      <Panel title={HOME.latest} testID="investor-latest">
        {h.latest ? <>
          <DocRow badge="ST" title={HOME.statementFor(monthYear(h.latest.return_month))} meta={statementState(h.latest)} amount={cents(h.latest.return_cents)}
            onPress={() => go(`/investor/statements/${h.latest!.id}`)} testID="investor-latest-row" />
          <LinkText label={HOME.everyStatement} onPress={() => go('/investor/documents')} />
        </> : <Small>{HOME.firstStatement(h.investments[0] ? day(h.investments[0].lockup_end_date) : null)}</Small>}
      </Panel>
      {plan.schedule.length > 0 ? (
        <Panel title={reinvesting ? HOME.returnSchedule : HOME.paymentSchedule} testID="investor-schedule">
          <Timeline items={plan.schedule.map((s) => ({ key: s.key, dateLabel: day(s.date), state: s.state, title: s.title, amount: cents(s.cents), meta: [s.note, s.estimated ? HOME.estimated : ''] }))} />
          <Small>{HOME.scheduleCaption}</Small>
          <LinkText label={HOME.toSheets} onPress={() => go('/investor/model')} testID="to-live-sheets" />
        </Panel>
      ) : null}
      {blended.length > 0 ? <Panel title={HOME.blended} testID="investor-blended"><Blended plans={blended} /></Panel> : null}
      {deck ? (
        <Panel ink testID="deck-promo">
          <Text style={type.eyebrow}>{HOME.deckEyebrow}</Text>
          <Text accessibilityRole="header" style={[type.h2, { color: color.white, marginVertical: space.sm }]}>{HOME.deckTitle}</Text>
          <Wrap>
            <Stat ink label={HOME.deckOption1} value={HOME.deckRange(RAISE.option1.lowPct, RAISE.option1.highPct)} testID="deck-tile-option-1" />
            <Stat ink label={HOME.deckOption2} value={HOME.deckRange(RAISE.option2.lowPct, RAISE.option2.highPct)} testID="deck-tile-option-2" />
          </Wrap>
          <Small style={{ color: color.quiet, marginTop: space.sm }}>{HOME.deckNotice}</Small>
          <Small style={{ color: color.quiet, marginTop: space.xs }}>{HOME.deckLead}</Small>
          <Button label={HOME.deckOpen} onPress={() => go('/investor/deck')} testID="deck-open" style={{ marginTop: space.md }} />
        </Panel>
      ) : null}
      <VisitorPulse />
      <Traction t={traction} today={today} portal />
      <WhatsNew feed={feed} compact onAll={() => go('/investor/updates')} />
      {h.requests.length > 0 ? (
        <Panel title={HOME.notices}>{newestFirst(h.requests, 'created_at').map((r, i) => <Small key={i} style={{ color: color.body }}>• {HOME.notice(day(r.created_at), r.title, r.status === 'done')}</Small>)}</Panel>
      ) : null}
      <InvestorMenu deck={deck} />
      <Small style={{ marginTop: space.md }}>{HOME.footer}</Small>
    </Screen>
  );
}
