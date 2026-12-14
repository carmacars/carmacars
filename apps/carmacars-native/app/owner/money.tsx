import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { cash, day, dollars as dollarsOf, monthOf, monthShort, type MonthToDate, type OwnerMoney } from '@/logic/owner-money';
import { color, font, space, type } from '@/theme';
import { Appear, Badge, Busy, Card, Failed, H1, H2, Pair, Row, Screen, Small, Wrap } from '@/ui/kit';
import { Bars, CombineStep, DocRow, PayoutChoiceBlock, PayoutWaitingBlock, useOwnerMoney, MoneyRow, More, Purpose, Stat, StatusBadge, Tabs, TimelineRow } from '@/ui/owner-money';
import { EXTRAS, FLEET_LEASE, INVOICES, MONEY, MTD, MTD_LINE, PAYOUT_STATUS, PAYOUTS, STATEMENTS } from '../../../../web/src/features/app-words/owner-money.ts';

// Money (web app/owner/money/page.tsx): Statements (the month so far, then one statement a month), Payouts, Invoices. A
// partner rental company and a fleet supplier pay no fees, so they have no Invoices; a fleet supplier's lease shows above his statements.
type Tab = 'statements' | 'payouts' | 'invoices';

export default function MoneyScreen() {
  const { tab: asked } = useLocalSearchParams<{ tab?: string }>();
  const router = useRouter();
  const m = useOwnerMoney();
  if (m.loading) return <Busy label="Loading your money" />;
  if (!m.data) return <Failed message={m.error ?? 'This page could not be loaded.'} onRetry={m.reload} />;
  const d = m.data;
  const nofees = d.home.kind === 'partner' || !!d.home.fleet_supplier;
  const tabs = ([['statements', MONEY.tabs.statements], ['payouts', MONEY.tabs.payouts], ['invoices', MONEY.tabs.invoices]] as Array<[Tab, string]>)
    .filter(([k]) => !(k === 'invoices' && nofees)).map(([key, label]) => ({ key, label }));
  const tab: Tab = tabs.find((t) => t.key === asked)?.key ?? 'statements';
  const due = d.home.invoices.filter((i) => i.payable).length;
  return (
    <Screen onRefresh={m.reload} refreshing={m.refreshing} testID="owner-money">
      <Stack.Screen options={{ title: MONEY.title }} />
      <H1>{MONEY.title}</H1>
      <PayoutWaitingBlock steps={d.home.payout_waiting_on} />
      <Tabs tabs={tabs} current={tab} counts={{ invoices: due }} onChange={(k) => router.setParams({ tab: k })} />
      {d.home.fleet_lease && tab === 'statements' ? <FleetLeaseCard d={d} /> : null}
      {tab === 'payouts' ? <PayoutsTab d={d} /> : tab === 'invoices' ? <InvoicesTab d={d} reload={m.reload} /> : <StatementsTab d={d} />}
    </Screen>
  );
}

function StatementsTab({ d }: { d: OwnerMoney }) {
  const router = useRouter();
  const { home } = d;
  const chart = home.statements.slice(0, 12).reverse();
  const year = new Date().toISOString().slice(0, 4);
  const payoutDay = home.auto_debit.terms.payout_day_text;
  return (
    <Appear>
      <Purpose>{STATEMENTS.purpose(payoutDay)}</Purpose>
      <MonthToDateCard m={d.month_to_date} />
      {d.extras ? (
        <Card testID="owner-profit-extras">
          <Text style={[type.h3, { marginBottom: space.sm }]}>{EXTRAS.title(day(d.extras.from), day(d.extras.to))}</Text>
          {d.extras.lines.length ? d.extras.lines.map((l) => <Pair key={l.line} k={l.line} v={cash(l.cents)} />) : <Small>{EXTRAS.nothing}</Small>}
          {d.extras.repairs.map((r) => <Small key={r.id}>{`${day(r.on_date)} · ${r.car} · ${r.description} · ${cash(r.cents)} · ${EXTRAS.paidBy} ${r.paid_by_label.toLowerCase()}`}</Small>)}
        </Card>
      ) : null}
      {home.statements.length ? (
        <>
          <Card>
            <Text style={[type.h3, { marginBottom: space.md }]}>{STATEMENTS.chart}</Text>
            <Bars testID="statements-chart" title={STATEMENTS.chart} selected={chart[chart.length - 1]?.id}
              bars={chart.map((s) => ({ key: s.id, label: monthOf(s.statement_month), short: monthShort(s.statement_month), value: s.payout_cents, display: dollarsOf(s.payout_cents) }))} />
          </Card>
          <Wrap style={{ gap: space.md, marginBottom: space.md }}>
            <Stat label={STATEMENTS.paidOutIn(year)} value={home.statements.filter((s) => s.status === 'paid' && s.payout_date.startsWith(year)).reduce((t, s) => t + s.payout_cents, 0)} />
            <Stat label={STATEMENTS.latest} value={home.statements[0]!.payout_cents} sub={monthOf(home.statements[0]!.statement_month)} />
          </Wrap>
          <View testID="owner-statements" accessibilityLabel={STATEMENTS.listLabel}>
            {home.statements.map((s, i) => (
              <Appear key={s.id} delay={Math.min(i, 6) * 40}>
                <DocRow badge="ST" title={d.view.periods[s.id] ?? monthOf(s.statement_month)} meta={[s.statement_number, STATEMENTS.payoutOn(day(s.payout_date))]} amount={cash(s.payout_cents)}
                  status={<Badge label={s.status === 'paid' ? STATEMENTS.paid : STATEMENTS.approved} tone={s.status === 'paid' ? 'dark' : 'muted'} />}
                  onPress={() => router.push(`/owner/statements/${s.id}` as never)} />
              </Appear>
            ))}
          </View>
        </>
      ) : <Small style={{ marginVertical: space.lg }}>{STATEMENTS.empty(payoutDay)}</Small>}
    </Appear>
  );
}

/** The month so far (MonthToDate, 0151): provisional until the statement is approved, then a link to it. */
function MonthToDateCard({ m }: { m: MonthToDate | null }) {
  const router = useRouter();
  if (!m) return null;
  if (m.final) {
    return (
      <Card testID="owner-mtd">
        <Text style={type.h3}>{monthOf(m.month)}</Text>
        <Text style={type.body}>{MTD.approved} <Text style={{ color: color.red, fontFamily: font.semi }} onPress={() => router.push(`/owner/statements/${m.statement_id}` as never)}>{m.statement_number}</Text>{MTD.approvedPayout(cash(m.payout_cents), day(m.payout_date))}</Text>
      </Card>
    );
  }
  const t = m.totals;
  return (
    <Card testID="owner-mtd">
      <Row style={{ flexWrap: 'wrap' }}><Text style={type.h3}>{MTD.soFar(monthOf(m.month))}</Text><Badge label={MTD.provisional} tone="muted" /></Row>
      <Small style={{ marginVertical: space.sm }}>{MTD.lead}</Small>
      {t ? (
        <View testID="owner-mtd-totals">
          <Pair k={MTD.ownerRevenue} v={cash(t.owner_revenue_cents)} />
          <Pair k={MTD.revenueShare} v={cash(-t.revenue_share_cents)} />
          {t.deductions_cents > 0 ? <Pair k={MTD.deductions} v={cash(-t.deductions_cents)} /> : null}
          {t.kickbacks_earned_cents > 0 ? <Pair k={MTD.kickbacks} v={cash(t.kickbacks_earned_cents)} /> : null}
          {t.balance_brought_forward_cents !== 0 ? <Pair k={MTD.broughtForward} v={cash(t.balance_brought_forward_cents)} /> : null}
          <Pair k={MTD.expected} v={`${cash(t.payout_cents)}${m.payout_date ? MTD.on(day(m.payout_date)) : ''}`} strong />
        </View>
      ) : <Small>{m.unavailable ? MTD.unavailable : MTD.nothing}</Small>}
      {(m.held_back ?? 0) > 0 ? <Small style={{ marginTop: space.sm }}>{MTD.heldBack(m.held_back ?? 0)}</Small> : null}
      {(m.vehicles ?? []).filter((v) => v.lines.length).map((v) => (
        <View key={v.vehicle_id} style={{ marginTop: space.md }}>
          <Text style={type.label}>{v.name}{v.plate ? ` · ${v.plate}` : ''}</Text>
          {v.lines.map((l, i) => <MoneyRow key={i} title={`${MTD_LINE[l.line_type] ?? l.line_type.replace(/_/g, ' ')}${l.booking_number ? ` · ${l.booking_number}` : ''}${l.starts_on ? ` · ${day(l.starts_on)} to ${day(l.ends_on)}` : ''}`} amount={cash(l.amount_cents ?? 0)} />)}
        </View>
      ))}
      {m.in_progress.length ? (
        <View style={{ marginTop: space.md }} testID="owner-mtd-live">
          <Text style={type.label}>{MTD.underWay}</Text>
          {m.in_progress.map((b, i) => <MoneyRow key={b.booking_number ?? `u${i}`} title={`${b.vehicle_name}${b.booking_number ? ` · ${b.booking_number}` : ''}`}
            meta={[`${day(b.pickup_at)} to ${day(b.return_at)}`, b.status === 'unavailable' ? MTD.unavailableBooking : b.status === 'on_rent' ? MTD.onRent : MTD.booked]} />)}
          <Small style={{ marginTop: space.xs }}>{MTD.joins}</Small>
        </View>
      ) : null}
    </Card>
  );
}

/** The fleet supplier's lease (FleetLeaseCard, 0710): each car, its tier and lease a month; no fees. */
function FleetLeaseCard({ d }: { d: OwnerMoney }) {
  const router = useRouter();
  const lease = d.home.fleet_lease!;
  const on = lease.cars.filter((c) => c.status === 'on_lease');
  const monthly = on.reduce((t, c) => t + (c.monthly_cents ?? 0), 0);
  const [, tier, perMonth, since, next] = FLEET_LEASE.head;
  return (
    <Card testID="owner-fleet-lease">
      <Text style={[type.h3, { marginBottom: space.sm }]}>{FLEET_LEASE.title}</Text>
      <Text style={type.body}>
        {on.length ? <>{FLEET_LEASE.leases(on.length)}<Text style={{ fontFamily: font.semi }}>{dollarsOf(monthly)}</Text>{FLEET_LEASE.aMonth}</> : null}
        {lease.next_payment_on ? <>{FLEET_LEASE.next}<Text style={{ fontFamily: font.semi }}>{day(lease.next_payment_on)}</Text>{FLEET_LEASE.forMonthBefore}</> : null}
        {FLEET_LEASE.noFees}
      </Text>
      {lease.cars.length ? lease.cars.map((c) => (
        <Card key={c.vehicle_id} onPress={() => router.push(`/owner/vehicles/${c.vehicle_id}` as never)} label={c.name} style={{ marginTop: space.md, marginBottom: 0 }}>
          <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{c.name}{c.plate ? ` · ${c.plate}` : ''}</Text>
          <Pair k={tier!} v={c.tier === 'troubled' ? FLEET_LEASE.troubled : c.tier === 'regular' ? FLEET_LEASE.regular : '-'} />
          <Pair k={perMonth!} v={c.monthly_cents !== null ? dollarsOf(c.monthly_cents) : '-'} />
          <Pair k={since!} v={c.delivered_on ? day(c.delivered_on) : FLEET_LEASE.waiting} />
          <Pair k={next!} v={c.next_payment_on ? day(c.next_payment_on) : '-'} />
        </Card>
      )) : <Small style={{ marginTop: space.sm }}>{FLEET_LEASE.noCar} <Text style={{ color: color.red }} onPress={() => router.push('/list-your-car/apply' as never)}>{FLEET_LEASE.addCar}</Text>.</Small>}
      <Small style={{ marginTop: space.md }}>{FLEET_LEASE.foot} <Text style={{ color: color.red }} onPress={() => router.push('/owner/documents' as never)}>{FLEET_LEASE.documents}</Text>.</Small>
    </Card>
  );
}

function PayoutsTab({ d }: { d: OwnerMoney }) {
  const { home } = d;
  const np = d.view.next;
  return (
    <Appear>
      <Purpose>{PAYOUTS.purpose(day(home.next_payout_date))}</Purpose>
      <More summary={PAYOUTS.howSummary}><Small>{PAYOUTS.how(home.auto_debit.terms.payout_day_text)}</Small></More>
      <Wrap style={{ gap: space.md, marginBottom: space.md }}>
        <Stat testID="owner-paid-to-date" label={PAYOUTS.paidToDate} value={home.payouts.filter((p) => p.status === 'paid').reduce((t, p) => t + p.amount_cents, 0)} />
        <Stat label={PAYOUTS.next} value={np.cents ?? day(np.date)} sub={np.cents !== null ? PAYOUTS.nextOn(day(np.date)) : PAYOUTS.onStatement} />
      </Wrap>
      {home.payouts.length ? (
        <Card testID="owner-payouts">
          <H2 style={{ marginTop: 0 }}>{PAYOUTS.every}</H2>
          {home.payouts.map((p, i) => (
            <Appear key={p.id} delay={Math.min(i, 6) * 40}>
              <TimelineRow date={day(p.scheduled_for)} state={p.status === 'paid' ? 'done' : p.status === 'failed' ? 'now' : 'future'} last={i === home.payouts.length - 1}
                title={p.kind === 'owner_statement' ? PAYOUTS.monthly : p.kind.replace(/_/g, ' ')} amount={cash(p.amount_cents)}
                meta={[p.method.replace('_', ' '), p.merged_into ? PAYOUTS.mergedInto(p.merged_into) : PAYOUT_STATUS[p.status] ?? p.status]} />
            </Appear>
          ))}
        </Card>
      ) : <Small style={{ marginVertical: space.lg }}>{PAYOUTS.empty}</Small>}
    </Appear>
  );
}

function InvoicesTab({ d, reload }: { d: OwnerMoney; reload: () => void }) {
  const { home } = d;
  return (
    <Appear>
      <Purpose>{INVOICES.purpose}</Purpose>
      <More summary={INVOICES.howSummary}><Small>{INVOICES.how(home.auto_debit.terms.debit_day_text, home.auto_debit.terms.late_fee_rule)}</Small></More>
      <InvoiceRows d={d} reload={reload} />
    </Appear>
  );
}

/** InvoiceRows (features/owner/Blocks.tsx): each invoice, its status and debit; Pay now on one that is due. */
function InvoiceRows({ d, reload }: { d: OwnerMoney; reload: () => void }) {
  const router = useRouter();
  const items = d.home.invoices;
  if (!items.length) return <Small style={{ marginVertical: space.lg }}>{INVOICES.empty}</Small>;
  const open = (n: string) => router.push(`/owner/invoices/${encodeURIComponent(n)}` as never);
  const can = d.home.combinable ?? 0;
  return (
    <View testID="invoice-rows" accessibilityLabel={INVOICES.listLabel}>
      {d.home.payout_choice ? <PayoutChoiceBlock c={d.home.payout_choice} onDone={reload} /> : null}
      {can >= 2 ? <CombineStep action="combine" label={INVOICES.combine(can)} how={INVOICES.combineHow} yes={INVOICES.combineYes} testID="owner-combine" onDone={open} /> : null}
      {items.map((i, k) => {
        const w = d.view.invoices[i.id];
        return (
          <Appear key={i.id} delay={Math.min(k, 6) * 40}>
            <DocRow testID="invoice-row" badge="INV" accent={i.payable} title={`${i.invoice_number} · ${w?.title ?? ''}`} amount={cash(i.total_cents)}
              meta={[i.vehicle_name, INVOICES.issued(day(i.billing_date)), w?.debit ?? '']}
              status={w ? <StatusBadge label={w.status} badge={w.badge} testID="invoice-status" /> : null}
              action={i.payable ? <Text style={{ color: color.red, fontFamily: font.semi, marginTop: space.xs }} onPress={() => open(i.invoice_number)}>{INVOICES.payNow}</Text> : null}
              onPress={() => open(i.invoice_number)} />
          </Appear>
        );
      })}
    </View>
  );
}
