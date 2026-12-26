// REQ-814: a text or email sent by a machine (a login or verification code, a bank or service alert, a no-reply sender) is
// not a person asking for anything. It never becomes a lead, an unread inbox item or an AI auto-reply. The same rules are in
// the database (app.sender_is_automated, migration 6140): keep both in step (automated.test.ts and the 99 test).

const CODE_WORD = /\b(verification|verify|security|login|log-?in|sign-?in|one[- ]time|otp|2fa|passcode|auth(?:entication)?|confirmation|access)\s+(?:code|pin|number)\b|\b(?:code|pin|passcode)\s*(?:is|:)|\byour\s+\S+\s+code\b|\bis your [\w' ]{0,25}code\b|\bdon'?t share\b|\bdo not share (?:this|the|your) (?:code|pin)\b|\bnever share (?:this|the|your) (?:code|pin)\b|\bexpires? in \d+ ?(?:min|minutes|mins|seconds)\b/i;
// REQ-1412: codes worded without "code is" (an OTP, "use 123456 to verify", G-123456, French)
const CODE_MORE = /\b\d{4,8} is your\b[^\n]{0,30}\b(code|otp|passcode|pin)\b|\byour otp\b|\botp\b[^\n]{0,20}\d{4,8}|\b(use|enter|type|input)\s+(code\s+)?\d{4,8}\s+to\s+(verify|log ?in|sign ?in|authenticate)\b|\bcode (for|to) (your )?[^.\n]{0,30}\b(log ?in|account|verification|sign[- ]?in)\b[^.\n]{0,20}(\bis\b|:)|\bcode de (v[ée]rification|s[ée]curit[ée])/i;
const BOOKING_NO = /\bCC-?\d{4,6}\b/i;
const DIGITS = /(?<![\d])(?:\d{4,8}|\d{3}[- ]\d{3})(?![\d])/;
const CODE_ONLY = /^\W*(?:[A-Z]{1,3}-)?\d{4,8}\W*$/i;
const NO_REPLY = /(^|[<\s])(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?|notifications?|alerts?|verify|verification|security|auto-?mailer)(\+[^@\s]*)?@/i;

/** A text that is only a code, or a message that gives a code and says so ("Your Airwallex code is 123456"). */
export function isCodeText(body: string | null | undefined): boolean {
  const t = (body ?? '').trim();
  if (!t) return false;
  if (CODE_ONLY.test(t)) return true;
  return (CODE_WORD.test(t) || (CODE_MORE.test(t) && !BOOKING_NO.test(t))) && DIGITS.test(t);
}

/** A sender that cannot be a person: a short code (3 to 8 digits), an alphanumeric sender id, or a no-reply email address. */
export function isMachineSender(sender: string | null | undefined): boolean {
  const s = (sender ?? '').trim();
  if (!s) return false;
  if (s.includes('@')) return NO_REPLY.test(s);
  if (/[a-z]/i.test(s)) return true;
  const d = s.replace(/\D/g, '');
  return d.length > 0 && d.length <= 8;
}

/** One answer for a text or an email: from a machine, or a code-only message. `known` = the sender is a renter, owner, staff member or has a booking: never treated as automated. */
export function isAutomated(sender: string | null | undefined, body: string | null | undefined, known = false): boolean {
  if (known) return false;
  return isMachineSender(sender) || isCodeText(body);
}
