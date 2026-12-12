// REQ-1043 (6575): the renter's deposit in its own words (app.deposit_line through server_deposit_line), once it is taken,
// waived, or set to e-Transfer or cash. null: the page keeps its card hold wording. One sentence for every renter page.
import { rpc } from '@/lib/db/repo';

export async function depositOwnLine(bookingId: string): Promise<string | null> {
  const line = await rpc('server_deposit_line', { p_booking: bookingId }, { role: 'service_role' }).catch(() => null);
  return typeof line === 'string' && line ? `Refundable deposit: ${line}. It is given back after the trip, less anything owed.` : null;
}
