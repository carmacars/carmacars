import { newestFirst } from '@/lib/sort';
import { Act } from '@/features/admin/Act';
import { day } from '@/features/owner/Blocks';
import { buyoutStatus, type BuyoutRow } from '@/features/owner/buyout';
import { money } from '@/lib/format';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

// REQ-172 (5322): Admin > Owners > the owner: the exit terms in force, the cars under exit notice and the buyout
// requests with the end of their 2-month notice. The Admin enters the Canadian Black Book value (the price follows:
// value plus the Buyout Premium), then accepts or declines; an accepted sale is closed here once done.
export interface LeavingData {
  terms: { exit_notice_months: number; free_retransfer_months: number; buyout_premium_bps: number; exit_notice?: { basis: string; text: string } };
  exits: Array<{ id: string; vehicle_id: string; vehicle_name: string; status: string; notice_received_at: string; exit_date: string; retransfer_fees_paid_by: string | null }>;
  buyouts: BuyoutRow[];
}
const months = (n: number) => `${n} month${n === 1 ? '' : 's'}`;

/** REQ-172 (7112): staff (customer service, fleet) see the same card without the Admin's answer buttons */
export function LeavingCard({ data, refresh, decide = true }: { data: LeavingData; refresh: string[]; decide?: boolean }) {
  const t = data.terms;
  return (
    <section className="pt-card stack" id="leaving" aria-labelledby="adm-leaving" data-testid="admin-leaving">
      <h2 className="d4" id="adm-leaving">Leaving and buyouts</h2>
      <p className="small">This owner gives {t.exit_notice?.text ?? months(t.exit_notice_months)}&apos; notice to take a car back or to have us buy it{t.exit_notice?.basis === 'old_agreement' ? ` (the old agreement, until they accept the new version with ${months(t.exit_notice_months)})` : t.exit_notice?.basis === 'fleet_lease' ? ' (their fleet lease)' : ''}. Buyout price: Canadian Black Book value plus {t.buyout_premium_bps / 100}%, plus any sales tax; buying is our choice.</p>
      {data.exits.length === 0 && data.buyouts.length === 0 && <p className="small muted">No exit notice or buyout request.</p>}
      {/* cars: one owner's cars */ newestFirst(data.exits, 'notice_received_at').map((e) => (
        <p key={e.id} className="small" data-testid="admin-exit"><b>{e.vehicle_name}</b>: {e.status === 'notice' ? 'exit notice' : 'exited'} given {day(e.notice_received_at)}, Exit Date <b>{day(e.exit_date)}</b>. Transfer-back fees: {e.retransfer_fees_paid_by === 'carmacars' ? 'CarmaCars' : 'the owner'}.</p>
      ))}
      <CarBar rows={data.buyouts} />
      {<CarItems rows={newestFirst(data.buyouts, 'offered_on')}>{(b) => {
        const open = decide && (b.status === 'offered' || b.status === 'accepted');
        return (
          <div key={b.id} className="stack" data-testid="admin-buyout">
            <p className="small"><b>{b.vehicle_name}</b>: {buyoutStatus(b.status)}. Asked {day(b.offered_on)}, notice ends <b>{day(b.closes_by)}</b>.
              {' '}Value {b.black_book_value_cents !== null ? money(b.black_book_value_cents, { cents: true }) : 'not entered'}; price {b.price_cents !== null ? <b>{money(b.price_cents, { cents: true })}</b> : 'after the value'}.
              {b.note ? ` Owner: ${b.note}.` : ''}{b.decision_note ? ` Answer: ${b.decision_note}.` : ''}</p>
            {open && <div className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}>
              <Act action="owner_buyout_decide" payload={{ buyout_id: b.id }} label={b.black_book_value_cents === null ? 'Enter the value' : 'Change the value'} title="Canadian Black Book value"
                testId="buyout-value" submitLabel="Save" done="Saved." refresh={refresh}
                fields={[{ name: 'black_book_value_cents', label: 'Canadian Black Book value', type: 'money', required: true, value: b.black_book_value_cents ?? undefined,
                  hint: `Average trade-in value for a matching car on ${day(b.offered_on)}. The price is this plus ${b.premium_bps / 100}%.` }]} />
              {b.status === 'offered' && <Act action="owner_buyout_decide" payload={{ buyout_id: b.id, decision: 'accepted' }} label="Accept" title="Accept the buyout" testId="buyout-accept"
                submitLabel="Accept" done="Accepted. The owner is told." refresh={refresh} fields={[{ name: 'note', label: 'Note to the owner (optional)', type: 'text' }]} />}
              <Act action="owner_buyout_decide" payload={{ buyout_id: b.id, decision: 'declined' }} label="Decline" title="Decline the buyout" testId="buyout-decline"
                submitLabel="Decline" done="Declined. The owner is told." refresh={refresh} fields={[{ name: 'note', label: 'Why (the owner sees it)', type: 'text', required: true }]} />
              {b.status === 'accepted' && <Act action="owner_buyout_decide" payload={{ buyout_id: b.id, decision: 'closed' }} label="Sale done" title="Close the sale" testId="buyout-close"
                submitLabel="Close" done="Closed." refresh={refresh} fields={[{ name: 'note', label: 'Note (optional)', type: 'text' }]} />}
            </div>}
          </div>
        );
      }}</CarItems>}
    </section>
  );
}
