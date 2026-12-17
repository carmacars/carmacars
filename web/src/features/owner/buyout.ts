// REQ-172 (5322): a buyout request as the database returns it (app.buyout_row) and the words for its status.
export interface BuyoutRow { id: string; vehicle_id: string; vehicle_name: string; status: 'offered' | 'accepted' | 'declined' | 'closed' | 'lapsed';
  offered_on: string; closes_by: string; black_book_value_cents: number | null; premium_bps: number; price_cents: number | null;
  note: string | null; decided_at: string | null; decision_note: string | null; closed_on: string | null; value_note: string }

const STATUS: Record<BuyoutRow['status'], string> = {
  offered: 'Buyout requested, waiting for our answer', accepted: 'Buyout accepted', declined: 'Buyout declined',
  closed: 'Buyout closed: the sale is done', lapsed: 'Buyout request lapsed'
};
export const buyoutStatus = (s: string): string => STATUS[s as BuyoutRow['status']] ?? s;

