// REQ-1106 (owner Dec 12): the profile page shows exactly which details are missing, with a bar and one action each. Pure
// (no imports): the web Profile tab and the phone app read the same words. The data is public.server_profile_missing (7531).
export interface MissingItem { key: string; label: string; done: boolean; state?: string }
export interface ProfileMissing { complete: boolean; items: MissingItem[]; requests: Array<{ booking_number: string; /** the car can be booked at once (7918) */ instant?: boolean }> }

export function missingSummary(m: ProfileMissing): { done: number; total: number; percent: number; left: MissingItem[]; line: string } {
  const total = m.items.length;
  const left = m.items.filter((i) => !i.done);
  const done = total - left.length;
  const open = m.requests.some((r) => r.instant === true);
  const line = m.complete
    ? 'Your profile is complete.'
    : open
      ? `${done} of ${total} done. Finish the rest and your request turns into an instant booking by itself.`
      : `${done} of ${total} done. Finish the rest and you can book cars marked for instant booking at once.`;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0, left, line };
}

/** One action per missing item: contact details are on this page; name, birth date and ID are checked with the ID photos. */
export function missingAction(i: MissingItem, requests: ProfileMissing['requests']): { text: string; href: string } | { text: string; href: null } {
  if (i.done) return { text: 'Done', href: null };
  const verify = requests[0] ? `/account/bookings/${requests[0].booking_number}/verify` : null;
  switch (i.key) {
    case 'mobile': case 'address_line1': case 'city': case 'postal_code': return { text: 'Add it below', href: '#pt-contact' };
    case 'identity':
      if (i.state === 'pending') return { text: 'We are checking your photos', href: null };
      return verify ? { text: i.state === 'rejected' ? 'Send new photos' : 'Verify my ID', href: verify } : { text: 'Verified with your first request', href: null };
    case 'legal_name': case 'date_of_birth': return verify ? { text: 'Add it with your ID', href: verify } : { text: 'Taken from your ID with your first request', href: null };
    default: return { text: 'Add it', href: '#pt-contact' };
  }
}
