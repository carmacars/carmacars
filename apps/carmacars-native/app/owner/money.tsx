import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { cash, day, dollars as dollarsOf, monthOf, type MonthToDate, type OwnerMoney } from '@/logic/owner-money';
import { color, font, space, type } from '@/theme';
import { Appear, Badge, Busy, Card, Failed, Pair, Row, Screen, Small, Wrap } from '@/ui/kit';
import { Nothing, Pill } from '@/ui/look';
import { CombineStep, DocRow, PayoutChoiceBlock, PayoutWaitingBlock, useOwnerMoney, MoneyRow, More, Stat, Tabs } from '@/ui/owner-money';
import { EXTRAS, FLEET_LEASE, INVOICES, LEDGER, MONEY, MTD, MTD_LINE } from '../../../../web/src/features/app-words/owner-money.ts';
import { foldLines, leftOf, moneyLines, moneyNumbers, OWNER_LINKS, showOf, type MoneyKind, type MoneyLine } from '../../../../web/src/features/owner-money/ledger.ts';
import { invoiceStatus, invoiceTitle } from '../../../../web/src/features/owner/types.ts';
import { SortedList } from '@/ui/sorted-list';
import { newestFirst } from '../../../../web/src/lib/sort.ts';

// Money (web app/owner/money/page.tsx, REQ-1175): three numbers (earned this month, billed and still open, what you receive
// next) and one list of every statement, invoice and payout, from the same pure module as the web page and Admin. A partner
// rental company and a fleet supplier pay no fees, so they have no billed number or lines; a fleet supplier's lease shows on top.
export default function MoneyScreen() {
  const { show: asked, tab } = useLocalSearchParams<{ show?: string; tab?: string }>();
  const router = useRouter();
  const m = useOwnerMoney();
  if (m.loading) return <Screen grouped><Busy label="Loading your money" /></Screen>;
  if (!m.data) return <Failed message={m.error ?? 'This page could not be loaded.'} onRetry={m.reload} />;
  const d = m.data;
  const home = d.home;
  const nofees = home.kind === 'partner' || !!home.fleet_supplier;
  // a partner whose rentals we buy one by one has no statement, commission or payout (web app/owner/money/page.tsx)
  if (home.partner?.payout_basis === 'purchase') return (
    <Screen onRefresh={m.reload} refreshing={m.refreshing} testID="owner-money" grouped><Stack.Screen options={{ title: MONEY.title }} /><Nothing icon="wallet" title={LEDGER.purchase[0]!} body={LEDGER.purchase[1]} /></Screen>
  );
  const show = showOf({ show: asked, tab });
  const n = moneyNumbers(home, d.month_to_date as never);
  const { first, older } = foldLines(moneyLines(home, OWNER_LINKS, show).filter((l) => !(nofees && l.kind === 'billed')));
  const lines = [...first, ...older];
  const kinds = (['all', 'earned', 'billed', 'paid'] as Array<MoneyKind | 'all'>).filter((k) => !(nofees && k === 'billed')).map((key) => ({ key, label: LEDGER.show[key] }));
  const can = home.combinable ?? 0;
  const openInvoice = (num: string) => router.push(`/owner/invoices/${encodeURIComponent(num)}` as never);
  const row = (l: MoneyLine, i: number) => (
    <Appear key={l.key} delay={Math.min(i, 6) * 40}>
      <DocRow testID="money-line" badge={LEDGER.badge[l.kind]} accent={l.due}
        title={l.kind === 'earned' ? `${l.number} · ${monthOf(l.title)}` : l.invoice ? `${l.number} · ${invoiceTitle({ kind: l.invoice.kind ?? '', period_month: l.invoice.period_month ?? null, title: l.invoice.title }, monthOf)}` : LEDGER.payoutKind[l.title] ?? l.title.replace(/_/g, ' ')}
        meta={[day(l.date), ...(l.invoice ? [l.invoice.vehicle_name] : []), ...(leftOf(l) !== null ? [LEDGER.left(cash(leftOf(l)!))] : [])]} amount={`${l.kind === 'billed' ? '-' : ''}${cash(l.cents)}`}
        status={<Pill label={l.invoice ? invoiceStatus({ ...l.invoice, pending: !!l.invoice.pending }).label : LEDGER.status[l.status] ?? l.status.replace(/_/g, ' ')} tone={l.status === 'paid' ? 'ok' : l.due ? 'red' : 'grey'} />}
        action={l.due ? <Text style={{ color: color.red, fontFamily: font.semi, marginTop: space.xs }} onPress={() => router.push(l.href as never)}>{LEDGER.payNow}</Text> : null}
        onPress={() => router.push((l.kind === 'paid' ? '/owner/money?show=paid' : l.href) as never)} />
    </Appear>
  );
  return (
    <Screen onRefresh={m.reload} refreshing={m.refreshing} testID="owner-money" grouped>
      <Stack.Screen options={{ title: MONEY.title }} />
      {home.fleet_lease ? <FleetLeaseCard d={d} /> : null}
      {/* REQ-1323: what comes next to the owner first, in one black card; then what is earned and what is billed */}
      <Wrap style={{ gap: space.md, marginBottom: space.md }}>
        <Stat lead icon="calendar" testID="money-receive" label={LEDGER.receive} value={n.receive.cents ?? day(n.receive.date)} sub={LEDGER.payout(n.receive.state, day(n.receive.date))} />
        <Stat icon="chart" testID="money-earned" label={n.earned.final ? LEDGER.earnedFinal : LEDGER.earned} value={n.earned.cents ?? LEDGER.onStatement} sub={n.earned.cents !== null && !n.earned.final ? LEDGER.provisional : undefined} />
        {!nofees ? <Stat icon="file" testID="money-billed" label={LEDGER.billed} value={n.billed.cents} sub={LEDGER.open(n.billed.count)} /> : null}
      </Wrap>
      <PayoutWaitingBlock steps={home.payout_waiting_on} />
      {!nofees && home.payout_choice ? <PayoutChoiceBlock c={home.payout_choice} needed={(home.payout_waiting_on ?? []).some((s) => s.code === 'invoice_choice')} onDone={m.reload} /> : null}
      {!nofees && can >= 2 ? <CombineStep action="combine" label={INVOICES.combine(can)} how={INVOICES.combineHow} yes={INVOICES.combineYes} testID="owner-combine" onDone={openInvoice} /> : null}
      <More summary={LEDGER.monthSoFar}>
        <MonthToDateCard m={d.month_to_date} />
        {d.extras ? (
          <Card testID="owner-profit-extras">
            <Text style={[type.h3, { marginBottom: space.sm }]}>{EXTRAS.title(day(d.extras.from), day(d.extras.to))}</Text>
            {d.extras.lines.length ? d.extras.lines.map((l) => <Pair key={l.line} k={l.line} v={cash(l.cents)} />) : <Small>{EXTRAS.nothing}</Small>}
            {newestFirst(d.extras.repairs, 'on_date').map((r) => <Small key={r.id}>{`${day(r.on_date)} · ${r.car} · ${r.description} · ${cash(r.cents)} · ${EXTRAS.paidBy} ${r.paid_by_label.toLowerCase()}`}</Small>)}
          </Card>
        ) : null}
      </More>
      <Tabs tabs={kinds} current={show} onChange={(k) => router.setParams({ show: k, tab: undefined } as never)} />
      {lines.length ? (
        <View testID="owner-money-lines" accessibilityLabel={LEDGER.listLabel}>
          <SortedList list="owner-ledger" order rows={lines} fold={first.length} foldId="owner-money-older">{row}</SortedList>
        </View>
      ) : <Nothing icon="wallet" title={LEDGER.empty} />}
    </Screen>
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
