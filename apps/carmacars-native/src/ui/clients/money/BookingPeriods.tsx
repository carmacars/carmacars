import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { money, when } from './pure';
import { Btn, Panel, refusal, Small, useMoneyAct, useRun } from './parts';

// REQ-842: web/src/features/money/BookingPeriods.tsx#BookingPeriods: the periods of a long rental, each with its agreement.
export type PeriodRow = { seq: number; starts_at: string; ends_at: string; days: number; amount_cents: number; status: 'upcoming' | 'opening' | 'issued' | 'cancelled';
  issued_at: string | null; attempts: number; last_error: string | null; sends_on: string | null; charge?: 'pending' | 'charged' | 'failed' | 'nothing_due' | 'no_card' | null; agreement: { number: string; status: string; signed_at: string | null } | null };
const CHARGE: Record<string, string> = { pending: 'card being charged', charged: 'charged to the saved card', failed: 'card declined: Finance has a task', nothing_due: 'nothing open', no_card: 'no saved card: Finance has a task' };
const AGREEMENT: Record<string, string> = { open: 'sent, not signed yet', signed: 'signed', completed: 'signed', superseded: 'signed (earlier period)', voided: 'replaced' };

export const BookingPeriods: ClientComp<{ rows: PeriodRow[]; booking: string }> = ({ p }) => <Periods rows={p.rows} booking={p.booking} />;

function Periods({ rows, booking }: { rows: PeriodRow[]; booking: string }) {
  const { fn } = useMoneyAct();
  const [pending, run] = useRun();
  const [msg, setMsg] = useState<string | null>(null);
  if (rows.length < 2) return null;
  const next = rows.find((r) => r.status === 'upcoming');
  return (
    <Panel title={`Monthly periods (${rows.length})`} testID="booking-periods">
      <Small muted>A rental this long is cut into periods. Each later period gets its own version of the agreement (CarmaCars&apos; and Blind Spot&apos;s), sent to the renter to sign a few days before it starts, with what is due for it.</Small>
      {rows.map((r) => (
        <View key={r.seq} testID="period-row" style={{ paddingVertical: space.sm, borderBottomWidth: 0.5, borderBottomColor: color.line, gap: 2 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
            <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>Period {r.seq}</Text>
            <Text style={[type.body, { fontFamily: font.semi, color: color.ink, fontVariant: ['tabular-nums'] }]}>{money(r.amount_cents)}</Text>
          </View>
          <Text style={type.small}>{when(r.starts_at, false)} to {when(r.ends_at, false)} · {r.days} days{r.charge ? ` · ${CHARGE[r.charge]}` : ''}</Text>
          <Text style={type.small}>Agreement: {r.status === 'cancelled' ? 'Cancelled' : r.status === 'upcoming' ? `Sent on ${when(r.sends_on, false)}${r.attempts ? ` (not made: ${r.last_error ?? 'try again'})` : ''}`
            : r.status === 'opening' ? 'Being made' : r.agreement ? `${r.agreement.number}: ${AGREEMENT[r.agreement.status] ?? r.agreement.status}` : r.seq === 1 ? 'The booking\'s agreement' : 'Sent'}</Text>
        </View>))}
      {next ? <View>
        <Btn kind="ghost" label={`Send the agreement for period ${next.seq} now`} disabled={pending} busy={pending} testID="period-send-now"
          onPress={() => run(async () => { const r = await fn<{ seq: number }>('money.periodSendNow', { booking }); setMsg(r.ok ? `The agreement for period ${r.data.seq} goes out within five minutes.` : refusal(r)); })} />
        {msg ? <Text accessibilityLiveRegion="polite" style={type.small}>{msg}</Text> : null}
      </View> : null}
    </Panel>
  );
}
