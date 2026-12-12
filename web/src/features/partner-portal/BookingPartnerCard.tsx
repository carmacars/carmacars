import { door } from '@/server/door';
import { Act } from '@/features/admin/Act';
import { $, Card, Kv } from '@/features/admin/ui';
import { partyLines, ruleLines, type BookingParties } from './rules';

type PartnerMoney = { basis: 'purchase'; charge_cents: number; cost_cents: number | null; profit_cents: number | null; margin_bps: number | null; cost_note: string | null;
  cost_set_at: string | null; cost_set_by: string | null; listed_cents: number | null; partner: string | null } | null;

// REQ-989 (6433) and REQ-997 (6434), staff's booking page, on a partner's car: whose car it is, who the contract is with, whose
// insurance applies, the partner's rules, and (a partner we buy from) what we pay it and the profit, with the form to write it.
export async function BookingPartnerCard({ userId, booking, refresh, aal, va, showMoney }: { userId: string; booking: string; refresh: string[]; aal?: 'aal1' | 'aal2' | null; va?: string | null; showMoney: boolean }) {
  const x = va ? { _va: va } : {};
  const [q, m] = await Promise.all([
    door<BookingParties | null>(userId, 'ops_read', 'booking_parties', { booking_number: booking, ...x }, aal).catch(() => null),
    showMoney ? door<PartnerMoney>(userId, 'ops_read', 'partner_booking_money', { booking_number: booking, ...x }, aal).catch(() => null) : null]);
  if (!q || q.supply_type !== 'partner') return null;
  const rules = ruleLines(q.rules ?? null);
  return (
    <Card title="Partner car" testId="booking-partner-card" tone={m && m.cost_cents == null ? 'next' : q.policy_source === 'partner_missing' ? 'warn' : undefined}>
      <Kv rows={partyLines(q, { staff: true })} />
      {rules.length > 0 && <><p className="small"><b>The partner&apos;s rules</b></p><Kv rows={rules} /></>}
      {m && <>
        <Kv rows={[['Charged to the renter (before HST)', $(m.charge_cents)], ['We pay the partner', m.cost_cents == null ? 'Not written yet' : `${$(m.cost_cents)}${m.cost_note ? ` (${m.cost_note})` : ''}`],
          ['Profit', m.profit_cents == null ? '' : `${$(m.profit_cents)}${m.margin_bps != null ? ` (${(m.margin_bps / 100).toFixed(1)}%)` : ''}`]]} />
        {m.listed_cents != null && m.cost_cents == null && <p className="small muted">Their listed rate comes to {$(m.listed_cents)} for these days.</p>}
        <Act ops action="partner_cost_set" payload={{ booking_number: booking }} label={m.cost_cents == null ? 'Write the partner cost' : 'Change the partner cost'} variant={m.cost_cents == null ? 'primary' : 'ghost'}
          testId="partner-cost-set" refresh={refresh} fields={[{ name: 'cost_cents', label: `What we pay ${m.partner ?? 'the partner'} for this booking, before HST`, type: 'money', value: m.cost_cents ?? m.listed_cents, required: true },
            { name: 'note', label: 'Note (how it was agreed)', type: 'text', value: m.cost_note }]} />
        <p className="small muted">It is recorded as a company expense (Partner car rental cost). The partner gets no statement for this booking.</p>
      </>}
    </Card>
  );
}
