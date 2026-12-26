// REQ-1446: what the Admin's page shows for money that releases itself.
export type Mode = 'off' | 'report' | 'on';
export interface Check { k: string; label: string; ok: boolean; wait: boolean }
export interface AutoRow {
  kind: 'deposit' | 'refund' | 'payout'; id: string; at: string; amount_cents: number; rail: string; passed: boolean; outcome: string;
  checks: Check[]; booking_number: string | null; payee: string | null;
}
export interface MoneyAutoView {
  mode: Mode; on_since: string | null; set_by: string | null; set_at: string | null;
  renter_item_cap_cents: number; renter_day_cap_cents: number; payout_item_cap_cents: number; payout_day_cap_cents: number;
  items: AutoRow[];
}
export const KIND = { deposit: 'Deposit', refund: 'Refund', payout: 'Payout' } as const;
export const RAIL: Record<string, string> = { card_hold: 'releases the hold', card_refund: 'back to the card', interac: 'e-Transfer', payout: 'bank transfer', person: 'a person sends it' };
