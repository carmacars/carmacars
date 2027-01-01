/** REQ-1525: a rental is priced in days of 24 hours, and a part of a day counts as a day. Where the days on the price are longer than the
 *  time booked ("2 days" on a rental of 39 hours), the count alone reads as a later return, so it says "rental days" and the return time
 *  stands beside it. 60 minutes: the change of the clocks is no part day. The database says the same on receipts (app.rental_days_words, 7944). */
export function partDay(days: number, from: string, to: string): boolean {
  return days > 0 && days * 86_400_000 - (Date.parse(to) - Date.parse(from)) > 60 * 60_000;
}
export const rentalDays = (days: number, from: string, to: string): string => `${days} ${partDay(days, from, to) ? 'rental ' : ''}${days === 1 ? 'day' : 'days'}`;
