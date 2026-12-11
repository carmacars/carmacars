import type { RequestData, RequestRules } from './schema';

// Release 45 (2860): a signed-in renter's request fills itself from their profile (public.server_request_profile), and
// staff picking an existing renter see the same profile (ops_read renter_profile_fill). Only empty fields are filled, so
// a draft or what the person typed always wins; what is out of date is flagged for them to update.
import type { ProfileDriver, RenterProfile } from './profile-words.ts';
export { addressWords, licenceWords, profileFlags, type ProfileDriver, type RenterProfile } from './profile-words.ts';

const dobParts = (iso: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? { dobY: m[1]!, dobM: String(Number(m[2])), dobD: String(Number(m[3])) } : null;
};

/** The request with every empty field the profile has filled; `filled` names the fields it filled. */
export function fillFromProfile(d: RequestData, p: RenterProfile, rules: Pick<RequestRules, 'licenceClasses' | 'otherLicence'>): { data: RequestData; filled: string[] } {
  const x: RequestData = { ...d };
  const filled: string[] = [];
  if (!x.first && p.first) { x.first = p.first; filled.push('first'); }
  if (!x.last && p.last) { x.last = p.last; filled.push('last'); }
  const dob = dobParts(p.date_of_birth);
  if (dob && !x.dobY && !x.dobM && !x.dobD) { Object.assign(x, dob); filled.push('dob'); }
  const cls = (p.licence?.class ?? '').trim();
  if (!x.licClass && cls) {
    const known = rules.licenceClasses.find((c) => c.toUpperCase() === cls.toUpperCase());
    if (known) { x.licClass = known; filled.push('licClass'); }
    else if (rules.otherLicence) { x.licClass = 'other'; filled.push('licClass'); if (!x.licIssuer && p.licence?.issuer) { x.licIssuer = p.licence.issuer; filled.push('licIssuer'); } }
  }
  if (!x.notifyChannel && p.notify_channel) { x.notifyChannel = p.notify_channel; filled.push('notifyChannel'); }
  return { data: x, filled };
}

/** The additional drivers on file not on the request yet (the person adds them with one tap: each may add a fee). */
export function driversToOffer(d: RequestData, p: RenterProfile): ProfileDriver[] {
  const on = new Set(d.drivers.map((x) => `${x.first} ${x.last}`.trim().toLowerCase()));
  return p.drivers.filter((x) => x.full_name && !on.has(`${x.first} ${x.last}`.trim().toLowerCase()));
}

/** A driver on file as a row of the request's drivers. */
export function driverRow(x: ProfileDriver): RequestData['drivers'][number] {
  const dob = dobParts(x.date_of_birth) ?? { dobY: '', dobM: '', dobD: '' };
  return { first: x.first, last: x.last, email: x.email ?? '', licClass: x.licence_class ?? '', ...dob };
}
