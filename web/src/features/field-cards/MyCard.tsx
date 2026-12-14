import { door } from '@/server/door';
import { FieldButton } from '@/features/field/FieldButton';

// REQ-1129 (6760): the field person's own expense card on their Today page: whether it is on now, never a number.
interface Mine { can_request?: boolean; state: string; last4: string | null; is_on: boolean; why: string; limit_cents: number; receipts_missing: number }
export async function MyCardCard({ userId }: { userId: string }) {
  const m = await door<Mine | null>(userId, 'field_read', 'staff_card_mine', {}).catch(() => null);
  if (!m) return null;
  if (m.state === 'none' && m.can_request) return (
    <section className="pt-card" data-testid="my-card" aria-label="Your expense card">
      <FieldButton action="staff_card_request" payload={{}} label="Get an expense card" testId="my-card-request" sheet={{ confirm: 'Request card', title: 'Your date of birth and home address go to Airwallex once. We do not keep them.' }}
        fields={[{ name: 'date_of_birth', label: 'Date of birth (year-month-day)', required: true }, { name: 'line1', label: 'Street address', required: true }, { name: 'city', label: 'City', required: true },
          { name: 'state', label: 'Province' }, { name: 'postcode', label: 'Postal code', required: true }]} />
    </section>
  );
  if (m.state === 'requested' || m.state === 'holder_pending') return <section className="pt-card" data-testid="my-card"><p><b>Your expense card is being set up</b></p></section>;
  if (m.state !== 'issued') return null;
  const limit = `$${(m.limit_cents / 100).toFixed(0)}`;
  return (
    <section className="pt-card" data-testid="my-card" aria-label="Your expense card">
      <p><b>{m.is_on ? `Your expense card is ON (limit ${limit})` : 'Your expense card is off'}</b></p>
      <p className="muted">{m.is_on ? 'Pay with it in Apple Pay. It freezes when your job ends.' : 'It switches on by itself when you clock in on a job.'}{m.receipts_missing > 0 ? ` Send the receipt for ${m.receipts_missing} purchase${m.receipts_missing === 1 ? '' : 's'}.` : ''}</p>
    </section>
  );
}
