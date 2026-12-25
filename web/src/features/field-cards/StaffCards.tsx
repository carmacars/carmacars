import { Act } from '@/features/admin/Act';
import { $, Card, Table, d } from '@/features/admin/ui';

// REQ-1129 (6760): the field staff expense cards. Each card is frozen unless the person is clocked in on a field job, or an
// Admin switches it on for a while. The page shows who has a card, whether it is on now and why, and the last purchases.
export type StaffCardRow = {
  id: string; user_id: string; name: string; state: 'requested' | 'holder_pending' | 'issued' | 'closing' | 'closed'; last4: string | null; is_on: boolean;
  want: { on: boolean; why: string; limit_cents: number }; manual_until: string | null; error: string | null;
  txns: Array<{ merchant: string | null; amount_cents: number; at: string; status: string | null; vendor_invoice_id: string | null }>;
};
export interface StaffCardsView { switch_on: boolean; limit_cents: number; cards: StaffCardRow[]; staff: Array<{ id: string; name: string; email: string }> }

const WHY: Record<string, string> = { manual: 'An Admin switched it on', job: 'On a field job', idle: 'No job now', switch_off: 'Cards are switched off' };
const STATE: Record<string, string> = { requested: 'Waiting for details', holder_pending: 'Airwallex is checking the person', issued: 'Ready', closing: 'Closing' };
const REFRESH = ['/admin/field-jobs'];

export function StaffCards({ v }: { v: StaffCardsView }) {
  const issued = v.cards.filter((c) => c.state === 'issued');
  return (
    <Card title="Field staff cards" testId="staff-cards">
      <div className="row" data-testid="staff-cards-status">
        <b>{v.switch_on ? 'Cards can be switched on' : 'Cards are held off until Airwallex Issuing is enabled'}</b>
        <span className="muted"> {issued.filter((c) => c.is_on).length} on now, limit {$(v.limit_cents)}</span>
        <Act ops action="staff_cards_settings" label={v.switch_on ? 'Settings' : 'Turn cards on'} variant={v.switch_on ? 'quiet' : 'primary'} refresh={REFRESH} done="Saved." testId="staff-cards-settings"
          fields={[{ name: 'on', label: 'Cards can be switched on', type: 'bool', value: v.switch_on }, { name: 'limit_cents', label: 'Spend limit while on (per purchase and per day)', type: 'money', value: v.limit_cents, required: true }]} />
      </div>
      <Table<StaffCardRow> order="one row a person" testId="staff-cards-table" rows={v.cards} empty="No field staff has a card yet."
        cols={[{ key: 'name', label: 'Person' },
          { key: 'state', label: 'Card', render: (r) => r.state === 'issued' ? `Ends ${r.last4 ?? '....'}` : STATE[r.state] ?? r.state },
          { key: 'is_on', label: 'Now', render: (r) => r.state !== 'issued' ? '' : r.is_on ? `ON, ${WHY[r.want.why] ?? r.want.why}${r.manual_until ? ` until ${d(r.manual_until)}` : ''}` : `Frozen. ${WHY[r.want.why] ?? ''}` },
          { key: 'act', label: '', render: (r) => r.state === 'issued' ? (<>
              {r.is_on && r.want.why === 'manual'
                ? <Act ops action="staff_card_do" payload={{ act: 'off', id: r.id }} label="Freeze" refresh={REFRESH} done="Frozen." testId="staff-card-off" />
                : <Act ops action="staff_card_do" payload={{ act: 'on', id: r.id }} label="Switch on" variant="primary" refresh={REFRESH} done="Switched on." disabled={!v.switch_on} disabledWhy="Turn cards on first" testId="staff-card-on"
                    fields={[{ name: 'minutes', label: 'How long (minutes)', type: 'number', value: 240, min: 15, max: 1440, required: true }]} />}
              <Act ops action="staff_card_do" payload={{ act: 'close', id: r.id }} label="Close card" variant="quiet" confirm="Close this card for good? It cannot be opened again." refresh={REFRESH} done="Closing." testId="staff-card-close" />
            </>) : r.error ? <span className="alert alert--error" role="alert">{r.error}</span> : '' }]} />
      {v.cards.some((c) => c.txns.length > 0) && (
        <details data-testid="staff-card-purchases"><summary>Last purchases</summary>
          <ul>{v.cards.flatMap((c) => c.txns.map((t, i) => <li key={`${c.id}${i}`}>{c.name}: {t.merchant ?? 'Purchase'} {$(t.amount_cents)}, {d(t.at)}{t.vendor_invoice_id ? ' (in Expenses, receipt needed)' : ''}</li>))}</ul>
        </details>)}
      {v.staff.length > 0 && (
        <details><summary>Issue a card</summary>
          {v.staff.map((s) => {
            const [first, ...rest] = s.name.split(' ');
            return <Act key={s.id} ops action="staff_card_issue" payload={{ user: s.id, email: s.email }} label={`Issue to ${s.name}`} variant="ghost" refresh={REFRESH} done="Sent to Airwallex." testId="staff-card-issue"
              fields={[{ name: 'first_name', label: 'First name', required: true, value: first }, { name: 'last_name', label: 'Last name', required: true, value: rest.join(' ') },
                { name: 'date_of_birth', label: 'Date of birth (Airwallex checks it, we do not keep it)', type: 'date', required: true },
                { name: 'line1', label: 'Street address', required: true }, { name: 'city', label: 'City', required: true }, { name: 'state', label: 'Province', value: 'ON' }, { name: 'postcode', label: 'Postal code', required: true }]} />;
          })}
        </details>)}
    </Card>
  );
}
