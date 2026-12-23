import type { PaymentsAdapter } from './types';

/** The renter's customer at the card processor in use (REQ-1271). Never the customer id on file: a renter who paid before Dec 2026
 *  has one of the closed processor, and Airwallex refuses every payment that carries it. createCustomer finds the renter's own
 *  customer or makes it, so every payment a renter opens asks here. */
export async function renterCustomer(p: Pick<PaymentsAdapter, 'createCustomer'>, r: { id: string; legal_name: string; email: string | null }): Promise<string> {
  return (await p.createCustomer({ email: r.email ?? '', name: r.legal_name, renterId: r.id, idempotencyKey: `customer:${r.id}` })).id;
}
