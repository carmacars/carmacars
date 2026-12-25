import { newestFirst } from '@/lib/sort';
import { BlendedSchedule, type BlendedPlan } from '@/features/investor/BlendedSchedule';
import Link from '@/components/Link';
import { VisitorPulse } from '@/features/pulse/VisitorPulse';
import { InfoTip } from '@/components/InfoTip';
import { pageMeta } from '@/features/seo/meta';
import { door, requireInvestor } from '@/server/door';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { signCount } from '@/features/manual/SignPages';
import { More } from '@/features/portal/Chrome';
import { RAISE } from '@/features/deck/pitch';
import { WhatsNewFeed } from '@/features/investor/WhatsNewFeed';
import { Traction } from '@/features/deck/Traction';
import type { DeckTraction } from '@/features/deck/traction';
import { investorPlan, type InvestorHome, type ReturnRow } from '@/features/investor/plan';
import { HOME, statementState } from '@/features/app-words/investor';
import { ActionTiles, DocumentList, DocumentRow, LineChart, PortalHero, ProgressRing, PuIcon, StatCard, Timeline, TimelineItem, type ActionTileItem } from '@/components/portal-ui';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: HOME.title, path: '/investor', noindex: true, description: 'Your investments and statements.' });

const c = (n: number) => money(n, { cents: true });
const day = (s: string) => when(`${s}T12:00:00Z`, false);
const month = (s: string) => new Intl.DateTimeFormat('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${s.slice(0, 10)}T12:00:00Z`));
const torontoToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// Home (07-investor.md section 2; r27 portals: what needs the investor first, above the numbers): what needs the investor, then their own money: invested, paid, next payment, the
// schedule and the growth of their account, from their own records only (investor_read home and statements). Nothing about
// the fleet (its size, insurance or costs) is read here; r50 hotfix 2 (5162): the business's traction (monthly active
// users of the website and the app, days rented), as the owner asked.
export default async function InvestorHome() {
  const { user } = await requireInvestor('/investor');
  const [h, rows, deck, toSign, traction] = await Promise.all([door<InvestorHome>(user.id, 'investor_read', 'home'), door<ReturnRow[]>(user.id, 'investor_read', 'statements').catch(() => [] as ReturnRow[]),
    door<{ visible: boolean }>(user.id, 'investor_read', 'deck_visible').then((r) => r.visible).catch(() => false), signCount(user.id),
    door<DeckTraction>(user.id, 'investor_read', 'deck_traction').catch(() => null)]);
  // REQ-092 (5844): investments repaid in blended monthly payments
  const blended = await door<BlendedPlan[]>(user.id, 'investor_read', 'investment_schedules').catch(() => [] as BlendedPlan[]);
  const today = torontoToday();
  const plan = investorPlan(h, rows, today);
  // what needs the investor first (portal cleanup, October 23, 2026), then the numbers
  const attention: ActionTileItem[] = [
    ...(toSign ? [{ key: 'sign', title: HOME.toSign(toSign), note: HOME.toSignNote, href: '/investor/documents?tab=sign', cta: HOME.toSignCta, testId: 'investor-to-sign', icon: 'sign' as const, urgent: true }] : []),
    ...h.redemptions.map((r, i) => ({ key: `r${i}`, title: HOME.redemption(c(r.amount_cents), day(r.redemption_date)), note: HOME.redemptionNote(day(r.notice_date)), href: '/investor/profile', cta: HOME.redemptionCta, icon: 'doc' as const })),
    ...h.held.map((r, i) => ({ key: `h${i}`, title: HOME.held(month(r.return_month), c(r.return_cents)), note: r.hold_reason ?? undefined, href: '/investor/documents', cta: HOME.heldCta, icon: 'alert' as const }))
  ];
  const reinvesting = h.investments.length > 0 && h.investments.every((x) => x.mode === 'reinvest');
  return (
    <div className="stack-lg iv-home">
      {/* what needs the investor comes first (r27 portals): a document to sign, a notice, a return on hold */}
      <ActionTiles items={attention} title={HOME.needsYou} />
      <PortalHero testId="investor-hero" titleId="investor-name-h" kicker={HOME.kicker(h.agreement?.agreement_number ?? null)}
        title={<span data-testid="investor-name">{h.investor.legal_name}</span>}
        lead={h.investments.length ? `${reinvesting ? HOME.leadReinvest : HOME.leadPaid} ${HOME.leadRecords}` : HOME.leadNone}
        stats={h.investments.length ? <>
          <StatCard label={HOME.invested} value={plan.investedCents} format="cents" size="lg" testId="investor-total-invested" />
          <StatCard label={reinvesting ? HOME.reinvestedToDate : HOME.paidToDate} value={reinvesting ? plan.reinvestedCents : plan.paidCents} format="cents" testId="investor-paid-to-date"
            sub={plan.earnedCents > 0 ? HOME.earnedInAll(c(plan.earnedCents)) : HOME.firstAfterLockup} />
          <StatCard label={reinvesting ? HOME.nextReturn : HOME.nextPayment} value={plan.next ? plan.next.cents : HOME.notSetYet} format="cents" testId="investor-next-payment"
            sub={plan.next ? HOME.nextSub(plan.next.estimated, reinvesting, day(plan.next.date)) : undefined} />
        </> : undefined}
        media={plan.chart.labels.length > 1 ? (
          <div className="iv-hero-chart pu-on-ink">
            <p className="pu-eyebrow">{HOME.chartEyebrow}</p>
            <LineChart testId="investor-growth" title={HOME.chartTitle} labels={plan.chart.labels} fmt={(v) => money(Math.round(v / 100) * 100)}
              series={[
                { key: 'inv', label: HOME.chartInvested, values: plan.chart.invested, tone: 'ink' },
                { key: 'ret', label: HOME.chartReturns, values: plan.chart.returns, tone: 'accent', fill: true },
                { key: 'proj', label: HOME.chartProjected, values: plan.chart.projected, tone: 'dash' }
              ]} />
          </div>) : undefined} />
      {/* REQ-677: the live visitor map and the visitor totals, anonymous */}
      <More summary="Visitors on the site" testId="investor-visitors-more"><VisitorPulse /></More>
      <div className="pu-grid-2 pu-grid-2--wide">
        <div className="stack-lg">
          {newestFirst(h.investments, 'investment_date').map((x) => {
            const locked = x.lockup_end_date > today;
            const total = Math.max(1, (Date.parse(x.lockup_end_date) - Date.parse(x.investment_date)) / 86_400_000);
            const gone = Math.max(0, Math.min(total, (Date.parse(today) - Date.parse(x.investment_date)) / 86_400_000));
            return (
              <section key={x.id} className="pu-panel iv-inv" data-testid="investment" data-guide="investment" aria-labelledby={`iv-${x.id}`}>
                <div className="iv-inv__head">
                  <div><p className="pu-eyebrow">{HOME.investmentKicker(x.is_initial === false, day(x.investment_date))}</p>
                    <h2 className="d4" id={`iv-${x.id}`}>{HOME.invested} <span className="iv-inv__amount" data-testid="invested-amount" data-guide="invested-amount">{c(x.invested_amount_cents)}</span></h2></div>
                  {locked ? <ProgressRing value={gone} max={total} title={HOME.lockupRing(Math.round((gone / total) * 100), day(x.lockup_end_date))} label={`${Math.round((gone / total) * 100)}%`} sub={HOME.lockupSub} accent />
                    : <ProgressRing value={1} max={1} title={HOME.earningRing} label={<PuIcon name="check" />} sub={HOME.earningSub} />}
                </div>
                <dl className="pt-dl">
                  <div><dt>{HOME.yearlyPercentage}<InfoTip k="yearly_percentage" topic="the Yearly Percentage" /></dt><dd>{(x.yearly_bps / 100).toFixed(2)}%</dd></div>
                  <div><dt>{HOME.returns}<InfoTip k="returns_mode" topic="how returns are handled" /></dt><dd>{x.mode === 'reinvest' ? HOME.reinvested : HOME.paidMonthly}</dd></div>
                  <div><dt>{HOME.nextPaymentDate}</dt><dd>{day(x.next_payment_date)}</dd></div>
                </dl>
                <More summary={HOME.more}>
                  <dl className="pt-dl">
                    <div><dt>{HOME.principal}</dt><dd>{c(x.principal_cents)}</dd></div><div><dt>{HOME.reinvestedToDate}</dt><dd>{c(x.reinvested_cents)}</dd></div>
                    <div><dt>{HOME.redeemedToDate}</dt><dd>{c(x.redeemed_cents)}</dd></div>
                    <div><dt>{HOME.investmentDate}</dt><dd>{day(x.investment_date)}</dd></div>
                    <div><dt>{HOME.lockupEndDate}<InfoTip k="lockup_end" topic="the lockup" /></dt><dd>{day(x.lockup_end_date)}{locked ? HOME.lockupNoReturn : ''}</dd></div>
                  </dl>
                </More>
              </section>
            );
          })}
          <section className="stack" aria-labelledby="ls-t"><h2 className="pt-section-title" id="ls-t">{HOME.latest}</h2>
            {h.latest ? <DocumentList testId="investor-latest" label={HOME.latest}>
                <DocumentRow href={`/investor/statements/${h.latest.id}`} badge="ST" title={HOME.statementFor(month(h.latest.return_month))}
                  meta={<span>{statementState(h.latest)}</span>}
                  amount={c(h.latest.return_cents)} action={<Link className="link small" href={`/investor/statements/${h.latest.id}`}>{HOME.open}</Link>} />
              </DocumentList>
              : <p className="small">{HOME.firstStatement(h.investments[0] ? day(h.investments[0].lockup_end_date) : null)}</p>}
            {h.latest && <p className="small"><Link className="link" href="/investor/documents">{HOME.everyStatement}</Link></p>}
          </section>
        </div>
        <div className="stack-lg">
          {plan.schedule.length > 0 && (
            <section className="pu-panel" aria-labelledby="iv-sched" data-testid="investor-schedule" data-guide="investor-schedule">
              <div className="pu-panel__head"><h2 className="pu-title" id="iv-sched">{reinvesting ? HOME.returnSchedule : HOME.paymentSchedule}</h2></div>
              <Timeline label={reinvesting ? HOME.returnSchedule : HOME.paymentSchedule}>
                {/* order: a payment schedule by date */ plan.schedule.map((s) => (
                  <TimelineItem key={s.key} date={s.date} dateLabel={day(s.date)} state={s.state} title={s.title} amount={c(s.cents)}
                    meta={<><span>{s.note}</span>{s.estimated && <span>{HOME.estimated}</span>}</>} />
                ))}
              </Timeline>
              <p className="pu-chart__cap">{HOME.scheduleCaption}</p>
              <p className="small"><Link className="link" href="/investor/model" data-testid="to-live-sheets">{HOME.toSheets}</Link></p>
            </section>
          )}
          {blended.length > 0 && (
            <section className="pu-panel" aria-labelledby="iv-blended" data-testid="investor-blended">
              <div className="pu-panel__head"><h2 className="pu-title" id="iv-blended">{HOME.blended}</h2></div>
              <BlendedSchedule plans={blended} />
            </section>
          )}
          {deck && <section className="pu-panel pu-panel--ink iv-deck" data-testid="deck-promo" aria-labelledby="dk-t">
            <p className="pu-eyebrow">{HOME.deckEyebrow}</p>
            <h2 className="d3" id="dk-t">{HOME.deckTitle}</h2>
            {/* r35: the terms of the 2026 deck (features/deck/pitch.ts), the same on every investor page */}
            <div className="iv-deck__figs pu-on-ink">
              <StatCard label={HOME.deckOption1} value={HOME.deckRange(RAISE.option1.lowPct, RAISE.option1.highPct)} testId="deck-tile-option-1" />
              <StatCard label={HOME.deckOption2} value={HOME.deckRange(RAISE.option2.lowPct, RAISE.option2.highPct)} testId="deck-tile-option-2" />
            </div>
            <p className="xs muted">{HOME.deckNotice}</p>
            <p className="small muted">{HOME.deckLead}</p>
            <p><Link href="/investor/deck" prefetch={false} className="btn btn--primary btn--sm iv-deck__cta"><PuIcon name="play" />{HOME.deckOpen}</Link></p>
          </section>}
          <More summary="Traction and what is new" testId="investor-traction-more"><Traction t={traction} today={today} portal /><WhatsNewFeed limit={3} compact /></More>
          {h.requests.length > 0 && <section className="pu-panel" aria-labelledby="rq-t"><h2 className="pu-title" id="rq-t">{HOME.notices}</h2><ul className="small">{newestFirst(h.requests, 'created_at').map((r, i) => <li key={i}>{HOME.notice(when(r.created_at), r.title, r.status === 'done')}</li>)}</ul></section>}
        </div>
      </div>
      <p className="small muted">{HOME.footer}</p>
    </div>
  );
}
