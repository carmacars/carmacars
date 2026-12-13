import { door } from '@/server/door';

// REQ-1127 (6750): the field person's own expense card on their Today page: whether it is on now, never a number.
interface Mine { state: string; last4: string | null; is_on: boolean; why: string; limit_cents: number; receipts_missing: number }
export async function MyCardCard({ userId }: { userId: string }) {
  const m = await door<Mine | null>(userId, 'field_read', 'staff_card_mine', {}).catch(() => null);
  if (!m || m.state !== 'issued') return null;
  const limit = `$${(m.limit_cents / 100).toFixed(0)}`;
  return (
    <section className="pt-card" data-testid="my-card" aria-label="Your expense card">
      <p><b>{m.is_on ? `Your expense card is ON (limit ${limit})` : 'Your expense card is off'}</b></p>
      <p className="muted">{m.is_on ? 'Pay with it in Apple Pay. It freezes when your job ends.' : 'It switches on by itself when you clock in on a job.'}{m.receipts_missing > 0 ? ` Send the receipt for ${m.receipts_missing} purchase${m.receipts_missing === 1 ? '' : 's'}.` : ''}</p>
    </section>
  );
}
