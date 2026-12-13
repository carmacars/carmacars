/** REQ-390 (answered Nov 29: "email"): a pay link, a deposit hold link or a later charge link goes by email when the renter
 *  has an email, by text only when there is no email, and on this device when there is neither. Web and app Money tabs. */
export type LinkContact = { renter_has_email?: boolean; renter_has_mobile?: boolean };

export function linkChannel(c: LinkContact): 'email' | 'text' | null {
  if (c.renter_has_email) return 'email';
  if (c.renter_has_mobile) return 'text';
  return null;
}
