// REQ-613 refined (REQ-1072, Abbas Dec 12): staff may send OUR OWN phone number (the main line, with an extension in any
// format) and our own email addresses (carmacars.ca); every other phone number or email address is blocked.
// The database is the authority (app.contact_leaks, the triggers on chat_messages, messages and phone_outbox: the same
// regexes as here). This pure copy lets the screens, the academy practice runs and the app say the same thing before sending.
// Imports nothing, so the website, the app (src/shared.ts) and the unit tests read it as it is.

/** Our own numbers come from Site settings, never from code. The website reads the page's cc-contact meta tag (the layout
 *  writes it); the app passes them with setCompanyPhones. Unknown: no number passes here, and the database still decides. */
let set: string[] = [];
export function setCompanyPhones(...phones: Array<string | null | undefined>): void { set = phones.filter((p): p is string => !!p).map((p) => digitsOf(p)); }
function companyPhones(): string[] {
  if (set.length) return set;
  try {
    const raw = (globalThis as { document?: { querySelector(s: string): { getAttribute(n: string): string | null } | null } }).document?.querySelector('meta[name="cc-contact"]')?.getAttribute('content');
    const phone = raw ? (JSON.parse(raw) as { phone?: string | null }).phone : null;
    return phone ? [digitsOf(phone)] : [];
  } catch { return []; }
}
export const COMPANY_EMAIL_DOMAIN = 'carmacars.ca';

const EMAIL = /([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;
const PHONE = /((?<![0-9A-Za-z\-$#.])(?:\+?1[ .-]?)?\(?[2-9][0-9]{2}\)?[ .-]?[2-9][0-9]{2}[ .-]?[0-9]{4}(?![0-9])|(?<![0-9A-Za-z$#.])\+[0-9]{1,3}[ .-]?[0-9]{2,4}[ .-]?[0-9]{3,4}[ .-]?[0-9]{3,4}(?![0-9]))/g;

/** The ten digits of a North American number (a leading 1 dropped), or all its digits. */
const digitsOf = (s: string): string => { const d = s.replace(/\D/g, ''); return d.length === 11 && d.startsWith('1') ? d.slice(1) : d; };

/** Every phone number and email address in the text that is not the company's own, as written. An extension (1 to 4 digits after
 *  "ext", "x", "extension" or written alone) is never a phone number. */
export function contactLeaks(text: string, ownPhones: readonly string[] = companyPhones()): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(EMAIL)) {
    const e = m[1]!.toLowerCase();
    if (e.endsWith(`@${COMPANY_EMAIL_DOMAIN}`)) continue;
    out.push(m[1]!);
  }
  for (const m of text.matchAll(PHONE)) {
    if (ownPhones.includes(digitsOf(m[1]!))) continue;
    out.push(m[1]!);
  }
  return out;
}

export const hasContact = (text: string): boolean => contactLeaks(text).length > 0;
