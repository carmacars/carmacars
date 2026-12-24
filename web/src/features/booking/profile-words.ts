// A renter's profile on file and its words (out of date flags, the licence and address in a line). No imports, so the
// app shares it (REQ-844); profile-fill.ts fills a request from it.
export interface ProfileDriver { full_name: string; first: string; last: string; date_of_birth: string | null; email: string | null; licence_class: string | null }
export interface RenterProfile {
  /** null: a new account that has not booked yet (7399) */ renter_id: string | null; legal_name: string; first: string; last: string; date_of_birth: string | null; email: string | null; mobile: string | null;
  notify_channel: 'email' | 'text' | 'both' | null;
  address: { line1: string; line2: string | null; city: string | null; province: string | null; postal_code: string | null; country: string | null; updated_at: string | null } | null;
  licence: { class: string | null; issuer: string | null; expiry: string | null; number?: string | null; number_end: string | null } | null;
  drivers: ProfileDriver[];
  /** REQ-1289 (7422), staff only: requests of theirs still waiting for an offer */ open_requests?: Array<{ booking_number: string; car: string | null; pickup_at: string; return_at: string }>;
  stale: { licence_expired: boolean; address_old: boolean; address_max_months: number };
}

const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));

/** What on file is out of date (an expired licence, one that expires before the return, an old address), in the words of
 *  the renter's own form, or of staff (staff: true) who ask the renter about it. */
export function profileFlags(p: RenterProfile, ctx: { todayIso: string; returnIso?: string | null; staff?: boolean }): Array<{ key: 'licence' | 'address'; message: string }> {
  const out: Array<{ key: 'licence' | 'address'; message: string }> = [];
  const your = ctx.staff ? 'The renter\'s' : 'Your';
  const where = ctx.staff ? 'Ask them for the new one.' : 'Update it in your profile before pickup.';
  const exp = p.licence?.expiry ?? null;
  if (exp && (p.stale.licence_expired || exp < ctx.todayIso)) out.push({ key: 'licence', message: `${your} licence on file expired on ${day(exp)}. ${where}` });
  else if (exp && ctx.returnIso && /^\d{4}-\d{2}-\d{2}$/.test(ctx.returnIso) && exp < ctx.returnIso) out.push({ key: 'licence', message: `${your} licence on file expires on ${day(exp)}, before the return. ${where}` });
  if (p.address && p.stale.address_old) out.push({ key: 'address', message: `${your} home address on file was last updated over ${p.stale.address_max_months} months ago. ${ctx.staff ? 'Check it with them.' : 'Check it in your profile.'}` });
  return out;
}

/** The licence on file in a few words: "Class G, ON, ending 1234, expires March 3, 2030". */
export function licenceWords(l: RenterProfile['licence'], full = false): string {
  if (!l) return '';
  return [l.class ? `Class ${l.class}` : '', l.issuer ?? '', full && l.number ? l.number : l.number_end ? `ending ${l.number_end}` : '', l.expiry ? `expires ${day(l.expiry)}` : ''].filter(Boolean).join(', ');
}

/** The address on file in one line. */
export function addressWords(a: RenterProfile['address']): string {
  if (!a) return '';
  return [a.line1, a.line2, a.city, a.province, a.postal_code].filter((x) => x && String(x).trim()).join(', ');
}
