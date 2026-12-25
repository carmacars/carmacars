import { Act } from './Act';
import { d } from './ui';

export type PayCheck = { id: string; name: string; shown: string; at: string };

// REQ-1338 (7554): new pay details wait for an Admin's check here; a person hired without an application had no Verify button anywhere.
export function PayCheckCard({ items, refresh }: { items: PayCheck[]; refresh: string[] }) {
  if (!items.length) return null;
  return (
    <section className="pt-card adm-card" id="pay-check" aria-labelledby="pc-t" data-testid="pay-check-card">
      <h2 className="d4" id="pc-t">Pay details to check</h2>
      {/* order: the one that waits longest first */ items.map((x) => (
        <div key={x.id} className="stack" data-testid="pay-check-item">
          <p><b>{x.name}</b>: {x.shown}, entered {d(x.at)}</p>
          <div className="adm-actions">
            <Act action="staff_payout_verify" payload={{ id: x.id }} label="Verify" variant="primary" fields={[{ name: 'method', label: 'How you checked them', type: 'text', required: true, placeholder: 'For example a call' }]} refresh={refresh} done="Verified." testId="pay-check-verify" />
          </div>
        </div>))}
    </section>
  );
}
