// The staff Today board (REQ-190, migration 5800): the bookings that are confirmed and still have a step open, each with its
// two steps (the payment and the pickup) said in plain words. Pure (board.test.ts).

export interface BoardRow {
  booking_number: string; vehicle: string; renter: string | null; pickup_at: string; return_at: string; blocks_calendar: boolean;
  payment_open: boolean; due_cents: number; pickup_open: boolean; pickup_late: boolean;
}
export interface BoardStep { key: 'payment' | 'pickup'; label: string; open: boolean; late?: boolean }

const dollars = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The two steps of a booking on the board, in the order the work goes: payment, then pickup. */
export function boardSteps(r: Pick<BoardRow, 'payment_open' | 'due_cents' | 'pickup_open' | 'pickup_late'>): BoardStep[] {
  return [
    { key: 'payment', open: r.payment_open, label: r.payment_open ? `Payment not recorded: ${dollars(r.due_cents)} due` : 'Payment recorded' },
    { key: 'pickup', open: r.pickup_open, late: r.pickup_open && r.pickup_late, label: r.pickup_open ? (r.pickup_late ? 'Pickup not recorded: the time has passed' : 'Pickup not recorded yet') : 'Picked up' }
  ];
}

/** The count of open steps on the board (the card's title). */
export const openSteps = (rows: BoardRow[]): number => rows.reduce((n, r) => n + boardSteps(r).filter((s) => s.open).length, 0);
