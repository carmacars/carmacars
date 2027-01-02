import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useAct, useApp, useLoad } from '@/app-state';
import { cash, day } from '@/logic/owner-money';
import { openSite } from '@/native';
import { space, type } from '@/theme';
import { Appear, Busy, Button, Card, Failed, H1, Line, Notice, Pair, Screen, Small } from '@/ui/kit';
import { Dl, MoneyRow, PayoutWaitingBlock } from '@/ui/owner-money';
import { FeeBreakdownCard } from '@/ui/owner-fees';
import type { FeeBreakdown } from '../../../../../web/src/features/owner-fees/model.ts';
import { STATEMENT, statementLine } from '../../../../../web/src/features/app-words/owner-money.ts';

// One monthly statement as stored (web app/owner/statements/[id]/page.tsx): owner totals, then each vehicle with every line and
// the booking or invoice behind it, and the PDF the site serves at /files/owner_statement/<id>.
type Line = Parameters<typeof statementLine>[0] & { id: string };
interface StatementPage {
  statement: { id: string; statement_number: string; statement_month: string; payout_date: string; is_final: boolean; vehicles_payable_cents: number; kickbacks_earned_cents: number;
    hst_on_payout_cents: number; balance_brought_forward_cents: number; payout_cents: number; balance_carried_forward_cents: number };
  vehicles: Array<{ vehicle_id: string; name: string; plate: string | null; management_mode: string; totals: Record<string, number | undefined>; lines: Line[] }>;
  owner_lines: Line[];
  payout: { method: string; paid_at: string | null; reference: string | null; scheduled_for: string } | null;
  not_collected?: { line: string | null; bookings: Array<{ booking_id: string; booking_number: string; vehicle_id: string; cents: number; reason_label: string }> };
  fee_waived?: { at: string } | null;
  forecast?: { text?: string | null } | null;
  fees?: FeeBreakdown | null;
  view: { period: string; lead?: string; partial: string | null; debit_day_text: string; modes: Record<string, string>; waiting?: Array<{ code: string; label: string; href: string }> };
}
const c = (v?: number) => (v === undefined || v === null ? '' : cash(v));
const Lines = ({ lines }: { lines: Line[] }) => <>{lines.map((l) => { const w = statementLine(l, c, day); return <MoneyRow key={l.id} title={w.title} amount={c(l.amount_cents)} meta={w.detail} />; })}</>;

export default function StatementScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useApp();
  const pdf = useAct();
  const r = useLoad<StatementPage>(`owner.statementPage:${id}`, () => api.call('owner.statementPage', { params: { id } }) as Promise<{ ok: true; data: StatementPage } | { ok: false; code: string; message: string }>);
  if (r.loading) return <Screen grouped><Busy label="Loading the statement" /></Screen>;
  if (!r.data) return <Failed message={r.error ?? 'This statement could not be loaded.'} onRetry={r.reload} />;
  const s = r.data;
  const st = s.statement;
  const download = () => void pdf.act('pdf', () => api.call('owner.fileLink', { body: { kind: 'owner_statement', id: st.id } })).then((x) => { if (x.ok) void openSite((x.data as { url: string }).url); });
  // REQ-973 (6570): the fee breakdown's PDF and CSV, through the same five-minute link as the statement PDF
  const feeFile = (csv: boolean) => void pdf.act(csv ? 'fees-csv' : 'fees-pdf', () => api.call('owner.fileLink', { body: { kind: 'owner_fee_breakdown', id: st.id } }))
    .then((x) => { if (x.ok) void openSite(`${(x.data as { url: string }).url}${csv ? '&format=csv' : ''}`); });
  return (
    <Screen grouped onRefresh={r.reload} refreshing={r.refreshing} testID="statement">
      <Stack.Screen options={{ title: STATEMENT.title }} />
      <Appear>
        <Text style={[type.label, { marginBottom: space.xs }]}>{STATEMENT.kicker(st.statement_number, st.is_final)}</Text>
        <H1>{s.view.period}</H1>
        <Small style={{ marginBottom: space.md }}>{s.view.lead ?? STATEMENT.lead(day(st.payout_date), s.view.debit_day_text)}</Small>
        <PayoutWaitingBlock steps={s.view.waiting} />
        {s.view.partial ? <Notice>{s.view.partial}</Notice> : null}
        {s.fee_waived ? <Notice>{STATEMENT.feeWaived}</Notice> : null}
        {s.forecast?.text ? <Small style={{ marginBottom: space.md }}>{s.forecast.text}</Small> : null}
        <Button label={STATEMENT.pdf} variant="outline" busy={pdf.busy === 'pdf'} onPress={download} testID="statement-pdf" />
        {pdf.error ? <Notice tone="bad">{pdf.error}</Notice> : null}
      </Appear>
      {s.vehicles.map((v, i) => {
        const t = v.totals;
        const flat = (t.flat_payment_cents ?? 0) > 0;
        const ded = (t.fees_deducted_cents ?? 0) + (t.late_fees_deducted_cents ?? 0) + (t.owner_costs_deducted_cents ?? 0) + (t.refund_chargeback_deducted_cents ?? 0);
        return (
          <Appear key={v.vehicle_id} delay={Math.min(i + 1, 6) * 50}>
            <Card>
              <Text style={type.h3}>{v.name}</Text>
              <Small style={{ marginBottom: space.sm }}>{[v.plate, s.view.modes[v.management_mode]].filter(Boolean).join(' · ')}</Small>
              {v.lines.length ? <Lines lines={v.lines} /> : <Small>{STATEMENT.noRentals}</Small>}
              <View style={{ marginTop: space.sm }}>
                {flat ? <Pair k={STATEMENT.flat} v={c(t.flat_payment_cents)} /> : null}
                {!(flat && !t.owner_revenue_cents && !t.revenue_share_cents) ? <><Pair k={STATEMENT.ownerRevenue} v={c(t.owner_revenue_cents)} /><Pair k={STATEMENT.revenueShare} v={c(-(t.revenue_share_cents ?? 0))} /></> : null}
                <Pair k={STATEMENT.net} v={c(t.net_earnings_cents)} />
                {ded > 0 ? <Pair k={STATEMENT.deductions} v={c(-ded)} /> : null}
                <Pair k={STATEMENT.vehiclePayable} v={c(t.payable_cents)} strong />
              </View>
            </Card>
          </Appear>
        );
      })}
      {s.fees ? <FeeBreakdownCard data={s.fees} busy={pdf.busy} onPdf={() => feeFile(false)} onCsv={() => feeFile(true)} /> : null}
      {s.owner_lines.length ? <Card><Text style={[type.h3, { marginBottom: space.sm }]}>{STATEMENT.across}</Text><Lines lines={s.owner_lines} /></Card> : null}
      <Appear delay={60}>
        <Card>
          <Text style={[type.h3, { marginBottom: space.sm }]}>{STATEMENT.totals}</Text>
          <Pair k={STATEMENT.vehiclesPayable} v={c(st.vehicles_payable_cents)} />
          {st.kickbacks_earned_cents !== 0 ? <Pair k={STATEMENT.kickbacks} v={c(st.kickbacks_earned_cents)} /> : null}
          {st.hst_on_payout_cents !== 0 ? <Pair k={STATEMENT.hst} v={c(st.hst_on_payout_cents)} /> : null}
          {st.balance_brought_forward_cents !== 0 ? <Pair k={STATEMENT.broughtForward} v={c(st.balance_brought_forward_cents)} /> : null}
          <Line />
          <Pair k={st.balance_carried_forward_cents < 0 ? STATEMENT.owing : STATEMENT.payout} v={c(st.balance_carried_forward_cents < 0 ? -st.balance_carried_forward_cents : st.payout_cents)} strong />
          {s.not_collected?.line ? (
            <View testID="statement-not-collected" style={{ marginTop: space.sm }}>
              <Text style={type.small}><Text style={type.label}>{s.not_collected.line}</Text>{STATEMENT.notCollected}</Text>
              {s.not_collected.bookings.map((b) => <MoneyRow key={`${b.booking_id}-${b.vehicle_id}`} title={STATEMENT.booking(b.booking_number)} amount={c(b.cents)} meta={[b.reason_label]} />)}
            </View>
          ) : null}
          {s.payout ? <View style={{ marginTop: space.sm }}><Dl rows={[[STATEMENT.paid, s.payout.paid_at ? day(s.payout.paid_at) : STATEMENT.scheduled(day(s.payout.scheduled_for))], [STATEMENT.method, s.payout.method.replace('_', ' ')], [STATEMENT.reference, s.payout.reference ?? '']]} /></View> : null}
        </Card>
      </Appear>
    </Screen>
  );
}
