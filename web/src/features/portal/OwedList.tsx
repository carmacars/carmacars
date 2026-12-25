import Link from '@/components/Link';
import { renterPayBalance } from '@/server/actions/balance';
import type { OweRow } from './owed';

/** Still to pay (REQ-1346): what a renter owes beside the booking's price, one line each with its Pay button. `etransfer`:
 *  card payments are off, so the charges of the booking are paid by e-Transfer (an invoice's own page says how). */
export function OwedList({ rows, bookingId, number, etransfer }: { rows: OweRow[]; bookingId?: string; number?: string; etransfer?: string | null }) {
  if (!rows.length) return null;
  return (
    <section className="pu-panel pu-panel--next stack" aria-labelledby="pt-owed" data-testid="renter-owed"><h2 className="pu-title" id="pt-owed">Still to pay</h2>
      {rows.map((r) => (
        <div key={r.key} className="row" style={{ justifyContent: 'space-between' }} data-testid={`owed-${r.key}`}>
          <p><b>{r.title}</b><br /><span className="small muted">{r.note}</span></p>
          {r.href ? <Link prefetch={false} className="btn btn--primary" href={r.href}>{r.pay}</Link>
            : etransfer ? <p className="small">Send <b>{r.pay.replace('Pay ', '')}</b> by Interac e-Transfer to <b>{etransfer}</b> with <b>{number}</b> as the message.</p>
              : <form action={renterPayBalance}><input type="hidden" name="booking" value={bookingId} /><input type="hidden" name="covers" value="later" /><button className="btn btn--primary" type="submit" data-testid="renter-pay-later">{r.pay}</button></form>}
        </div>))}
    </section>
  );
}
