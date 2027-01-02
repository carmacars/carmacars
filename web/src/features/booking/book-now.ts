// REQ-1420: "Book right away" is the final step of a request: once the details and the ID are in, the request turns into
// an offer by itself (app.request_instant_path, 7790, says what is left and when it cannot). One wording for the page after
// a request, the pop-up, Do this next and the finish page, on the site and in the app. No imports: the app reads this file.
export type InstantState = 'no' | 'todo' | 'checking' | 'ready';
export interface InstantItem { key: string; state: 'done' | 'missing' | 'again' | 'checking' }
export interface InstantPath { state: InstantState; items: InstantItem[]; booking_number?: string; status?: string }

export const BOOK_NOW = {
  kicker: 'Final step', title: 'Book right away', full: 'Final step: book right away',
  sent: 'Request sent', offer: 'Your offer: approve, sign and pay',
  finish: 'Finish and book right away', get: 'Get my offer now', working: 'Making your offer', skip: 'Not now', see: 'Review my offer',
  skipNote: 'You can skip this. Your request is with us, and a person replies with an offer.',
  depends: 'The car must still be available at the same price.',
  signIn: 'Not signed in on this phone? Open the link in the email we just sent you: it signs you in and opens this step.',
  readyTitle: 'Your offer is ready', readyText: 'Approve it, sign and pay, and the car is booked.',
  booked: 'Your request has moved on', bookedText: 'Your booking shows where it is now and what is next.', open: 'Open my booking',
  person: 'This one needs a person: we reply with your offer by email and here.',
  no: 'A person sends you an offer', noText: 'This request is answered by our team. Send your licence now and you can accept the offer the moment it arrives.'
} as const;

const LABEL: Record<string, string> = { address: 'Home address', mobile: 'Mobile number', licence: 'Driver’s licence, front and back', selfie: 'Selfie with your licence', licence_expiry: 'Licence number and expiry date' };
const STATE: Record<InstantItem['state'], string> = { done: 'done', missing: 'to do', again: 'send it again', checking: 'we are checking it' };
export const itemLabel = (i: InstantItem): string => LABEL[i.key] ?? i.key;
export const itemState = (i: InstantItem): string => STATE[i.state];

/** What to say about this request; null when a person answers it (nothing is promised). */
export function bookNowWords(p: InstantPath | null | undefined): { title: string; text: string; cta: string | null } | null {
  if (!p || p.state === 'no') return null;
  if (p.state === 'checking') return { title: 'We are checking your licence', text: 'You sent everything. The moment your licence is approved, your request turns into an offer to approve, sign and pay.', cta: null };
  if (p.state === 'ready') return { title: BOOK_NOW.full, text: 'Your profile is complete. Get your offer now, then approve, sign and pay.', cta: BOOK_NOW.get };
  return { title: BOOK_NOW.full, text: 'Finish your profile and your request turns into an offer by itself. Approve it, sign and pay, and the car is booked.', cta: BOOK_NOW.finish };
}

/** The pop-up shows for something the renter can do now, at most once a day for a request (seen: when it last showed). */
export const POPUP_EVERY = 24 * 3600e3;
export const popupKey = (number: string): string => `cc-book-now.${number}`;
export function popupDue(p: InstantPath | null | undefined, seen: string | null, now: number): boolean {
  if (!p || (p.state !== 'todo' && p.state !== 'ready')) return false;
  const at = Number(seen);
  return !seen || !Number.isFinite(at) || now - at >= POPUP_EVERY || at > now;
}
