import type { OweRow } from '../mobile-api/renter-views.ts';
// What a renter still owes beside the price of their booking (7526, REQ-1346), one list for the site and the app: charges after
// the return (a toll, fuel, extra kilometres) and an invoice of its own sent to them, each with its Pay; and the credit that
// waits when they paid more than the booking now costs (7525, REQ-1335). public.renter_balance and public.renter_owed.
export type { OweRow };
export interface OwedInvoice { invoice_number: string; booking_number: string | null; balance_cents: number; due_on: string | null; overdue: boolean; what: string | null; path: string }
export interface RenterBalance { balance_cents: number; later_cents?: number; credit_cents?: number; invoices?: OwedInvoice[] }
export interface RenterOwed { trips: Array<{ booking_number: string; cents: number }>; invoices: OwedInvoice[] }

export const dollars = (cents: number) => `$${(cents / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** The bookings whose page asks for what is owed: every one that was ever booked, also after it ended or expired. */
export const OWED_STATUSES = ['confirmed', 'on_rent', 'returned', 'closed', 'cancelled', 'expired', 'no_show'];
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const invoiceRow = (i: OwedInvoice, withBooking: boolean): OweRow => ({ key: i.invoice_number, title: i.what ?? `Invoice ${i.invoice_number}`,
  note: [`Invoice ${i.invoice_number}`, withBooking && i.booking_number ? `booking ${i.booking_number}` : null, i.overdue ? 'overdue' : i.due_on ? `due ${day(i.due_on)}` : null].filter(Boolean).join(' · '),
  cents: i.balance_cents, href: i.path, pay: `Pay ${dollars(i.balance_cents)}` });

/** On one booking's page: the charges after the rental first, then its invoices. */
export function oweRows(b: RenterBalance | null): OweRow[] {
  const later = b?.later_cents ?? 0;
  return [...(later > 0 ? [{ key: 'later', title: 'Charges after your rental', note: 'The details are on your statement below', cents: later, href: null, pay: `Pay ${dollars(later)}` }] : []),
    ...(b?.invoices ?? []).map((i) => invoiceRow(i, false))];
}
/** On the page of the trips: each booking with charges after it, then the invoices. */
export function homeOweRows(o: RenterOwed | null): OweRow[] {
  return [...(o?.trips ?? []).map((t) => ({ key: t.booking_number, title: 'Charges after your rental', note: `Booking ${t.booking_number}`, cents: t.cents,
    href: `/account/bookings/${encodeURIComponent(t.booking_number)}#pt-owed`, pay: `Pay ${dollars(t.cents)}` })), ...(o?.invoices ?? []).map((i) => invoiceRow(i, true))];
}
export const creditWords = (cents: number): string | null => (cents > 0 ? `You have paid ${dollars(cents)} more than your new total. Our team checks it and sends it back the way you paid.` : null);
