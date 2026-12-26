// How a person's ID check reads on their own profile, website and app (REQ-1456). A verified person whose licence has run
// out is refused at the next booking, so the page says that and not "Verified".
const STATUS: Record<string, string> = {
  verified: 'Verified', pending: 'In review', unverified: 'Not verified yet', rejected: 'Needs new photos',
  // the database's own words (identity_status): "not_started" stood on the page
  not_started: 'Not verified yet', failed: 'Needs new photos', expired: 'Expired: send new photos'
};

/** `today` and `expiry` as YYYY-MM-DD, Toronto. */
export const licenceExpired = (expiry: string | null | undefined, today: string): boolean => !!expiry && expiry.slice(0, 10) < today;

export function identityWord(status: string, expiry: string | null | undefined, today: string): string {
  if (status === 'verified' && licenceExpired(expiry, today)) return 'Licence expired: send photos of the new one with your next booking';
  return STATUS[status] ?? status;
}
