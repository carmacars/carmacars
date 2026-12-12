// REQ-890: what a staff member's WhatsApp message to the CarmaCars number asks for. Pure: the server's intake and its unit
// test share it, and infra/vps/wa-relay/relay.mjs keeps a copy of WORTH_FORWARDING so other chatter never leaves the server.
// check-in = the pickup (the car handed to the renter), check-out = the return (REQ-803).

export type Intake =
  | { kind: 'bug'; text: string }
  | { kind: 'receipt' }
  | { kind: 'photos'; booking: string; shot: 'pickup' | 'return' | null };

const BOOKING = /\bCC-?\s?(\d{3,7})\b/i;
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
  const booking = bookingIn(text);
  if (!booking) return null;
  const rest = text.replace(BOOKING, ' ');
  const out = OUT.test(rest), inn = IN.test(rest);
  return { kind: 'photos', booking, shot: out === inn ? null : out ? 'return' : 'pickup' };
}

/** Text worth sending to the site from a chat with no photo: only these ever leave the server's poster. */
export const WORTH_FORWARDING = /^\s*(bug|receipt)\b|\bCC-?\s?\d{3,7}\b/i;
