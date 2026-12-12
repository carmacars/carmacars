import { Text, View } from 'react-native';
import { cash, day } from '@/logic/owner-money';
import { space, type } from '@/theme';
import { Button, Card, Line, Small } from '@/ui/kit';
import { Dl, MoneyRow } from '@/ui/owner-money';
import { FEES } from '../../../../web/src/features/app-words/owner-money.ts';
import { bucketsUsed, moneyLines, pctOf, type FeeBreakdown, type FeeTotals } from '../../../../web/src/features/owner-fees/model.ts';

// REQ-973 (6570): a shareholder's statement, every fee booking by booking (web features/owner-fees/FeeBreakdown.tsx, same read and words).
const totalRows = (t: FeeTotals, used: ReturnType<typeof bucketsUsed>, split: boolean): Array<[string, string]> => [
  ...used.filter(([k]) => (t.buckets?.[k] ?? 0) !== 0).map(([k, l]) => [l, cash(t.buckets[k])] as [string, string]),
  ...moneyLines(t, { split }).map(([l, v]) => [l, cash(v)] as [string, string])
];

export function FeeBreakdownCard({ data, onPdf, onCsv, busy }: { data: FeeBreakdown; onPdf: () => void; onCsv: () => void; busy: string | null }) {
  const used = bucketsUsed(data);
  return (
    <Card testID="fee-breakdown">
      <Text style={[type.h3, { marginBottom: space.xs }]}>{FEES.title}</Text>
      <Small style={{ marginBottom: space.sm }}>{FEES.lead}</Small>
      <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.sm }}>
        <Button label={FEES.csv} variant="outline" busy={busy === 'fees-csv'} onPress={onCsv} testID="fee-breakdown-csv" />
        <Button label={FEES.pdf} variant="outline" busy={busy === 'fees-pdf'} onPress={onPdf} testID="fee-breakdown-pdf" />
      </View>
      {data.cars.length === 0 ? <Small>{FEES.none}</Small> : null}
      {data.cars.map((car) => (
        <View key={car.vehicle_id} style={{ marginBottom: space.md }}>
          <Text style={[type.label, { marginBottom: space.xs }]}>{car.vehicle_name}{car.plate ? ` · ${car.plate}` : ''}</Text>
          {car.bookings.map((r) => (
            <MoneyRow key={`${r.booking_id}-${r.vehicle_id}`} title={FEES.booking(r.booking_number)} amount={cash(r.total_cents)} meta={[
              `${day(r.pickup_at)} to ${day(r.return_at)}`,
              r.fees.map((f) => `${f.label} ${cash(f.amount_cents)}`).join(', '),
              ...moneyLines(r, { split: r.has_split, pct: pctOf(r.company_share_bps) }).map(([l, v]) => `${l} ${cash(v)}`),
              ...r.payments.map((p) => `${day(p.at)} ${p.kind === 'refund' ? FEES.refund : (p.method ?? '').replace(/_/g, ' ')} ${cash(p.amount_cents)}${p.reference ? ` ${FEES.ref(p.reference)}` : ''}`),
              r.payments.length || r.paid_cents !== 0 ? '' : FEES.noPayments
            ]} />
          ))}
          <Text style={[type.label, { marginTop: space.sm }]}>{FEES.carTotals}</Text>
          <Dl rows={totalRows(car.totals, used, car.bookings.some((r) => r.has_split))} />
        </View>
      ))}
      {data.cars.length > 1 ? <><Line /><Text style={type.label}>{FEES.allTotals}</Text><Dl rows={totalRows(data.totals, used, true)} /></> : null}
    </Card>
  );
}
