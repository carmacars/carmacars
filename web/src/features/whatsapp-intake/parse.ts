// REQ-890: what a staff member's WhatsApp message to the CarmaCars number asks for. Pure: the server's intake and its unit
// test share it, and infra/vps/wa-relay/relay.mjs keeps a copy of WORTH_FORWARDING so other chatter never leaves the server.
// A fleet number (CC 4219) sends the photos to that car's gallery. check-in = the pickup (the car handed to the renter), check-out = the return (REQ-803).

export type Intake =
  | { kind: 'bug'; text: string }
  | { kind: 'receipt' }
  | { kind: 'car'; code: string }
  | { kind: 'photos'; booking: string; shot: 'pickup' | 'return' | null };

// A fleet number is CC plus 3 or 4 digits (CC 4219); a booking number is CC plus 5 or more (CC-10692)
const BOOKING = /\bCC[-\s]?(\d{5,7})\b/i;
const CAR = /\bCC[-\s]?(\d{3,4})\b/i;
const OUT = /\b(check[\s-]?out|checkout|out|return(?:ed)?|drop[\s-]?off)\b/i;
const IN = /\b(check[\s-]?in|checkin|in|pick[\s-]?up|pickup)\b/i;

/** The booking number written in the text as CC-12345, or null. */
export const bookingIn = (text: string): string | null => { const m = BOOKING.exec(text); return m ? `CC-${m[1]}` : null; };

export function parseIntake(raw: string): Intake | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  const bug = /^bug\b[\s:,.-]*([\s\S]*)$/i.exec(text);
  if (bug) return { kind: 'bug', text: (bug[1] ?? '').trim() };
  if (/^receipt\b/i.test(text)) return { kind: 'receipt' };
  const car = CAR.exec(text);
  const booking = bookingIn(text);
  if (!booking && car) return { kind: 'car', code: `CC${car[1]}` };
  if (!booking) return null;
  const rest = text.replace(BOOKING, ' ');
  const out = OUT.test(rest), inn = IN.test(rest);
  return { kind: 'photos', booking, shot: out === inn ? null : out ? 'return' : 'pickup' };
}

/** Text worth sending to the site from a chat with no photo: only these ever leave the server's poster. */
export const WORTH_FORWARDING = /^\s*(bug|receipt)\b|\bCC[-\s]?\d{3,7}\b/i;

/** REQ-1555: with our number on Meta's platform too, the linked phone keeps what it alone can do (several photos at once, bug reports, receipts):
 *  a photo that says so or has no words, and words that only announce photos ("CC-12345 in"). Everything else, a request that names a booking
 *  too, is the webhook's. */
export const linkedPhoneTakes = (words: string, picture: boolean): boolean =>
  picture ? !words.trim() || WORTH_FORWARDING.test(words)
    : /^\s*(bug|receipt)\b/i.test(words) || (WORTH_FORWARDING.test(words) && !/[a-z0-9]/i.test(words.replace(BOOKING, ' ').replace(CAR, ' ').replace(/\b(check|checkin|checkout|in|out|pick|pickup|up|drop|off|return|returned|photos?|pictures?|pics?|for|the|of)\b/gi, ' ')));
