// REQ-469: the "Before pickup" steps on the renter's Licence, selfie and coverage page. The additional-driver step shows only
// when the booking has an additional driver, and an approved licence reads "reviewed and approved" (the owner: "why does it
// say the additional driver is done as a step when there is only 1 driver and why doesn't it say the drivers license is
// reviewed and approved"). Pure: unit tested in verify-steps.test.ts.
export interface VerifyStep { key: string; text: string; done: boolean; /** sent, and we are checking it: never asked again */ checking?: boolean }

const TODO: Record<string, string> = {
  primary_driver_ontario_licence: 'A main driver with an Ontario licence', identity: 'Licence photos and selfie for every driver', coverage: 'Proof of coverage',
  additional_driver_acceptance: 'Each additional driver accepts the agreement', deposit: 'Deposit, a hold on the day of pickup', calendar_switch: 'Final check by our team',
  pickup_condition_report: 'Condition Report, done at pickup' };
const DONE: Record<string, string> = { identity: 'Driver\'s licence reviewed and approved', coverage: 'Proof of coverage reviewed and approved' };

const CHECKING: Record<string, string> = { identity: 'Licence photos and selfie received: our team is checking them', coverage: 'Proof of coverage received: our team is checking it' };

/** REQ-1430: which of the two steps the renter has sent all of (the team has not approved them yet). A driver the licence
 *  check asked something of, or whose licence number or expiry date is missing, still has something to send. */
export function sentSteps(uploads: Array<{ kind: string; driver_id: string | null; status: string }>,
  drivers: Array<{ driver_id: string; licence_number: string | null; licence_expiry: string | null; ask?: string | null }>,
  cov: { confirmed?: boolean; option: number | null; needs?: unknown[]; opcf27_missing?: unknown[] } | null): string[] {
  const has = (k: string, d: string) => { const u = uploads.filter((x) => x.kind === k && x.driver_id === d).pop(); return !!u && u.status !== 'rejected'; };
  const identity = drivers.length > 0 && drivers.every((d) => !d.ask && !!d.licence_number && !!d.licence_expiry && ['licence_front', 'licence_back', 'selfie'].every((k) => has(k, d.driver_id)));
  const coverage = !!cov && !cov.confirmed && (cov.option === 1 || cov.option === 2) && !(cov.needs?.length || cov.opcf27_missing?.length);
  return [...(identity ? ['identity'] : []), ...(coverage ? ['coverage'] : [])];
}

/** REQ-1430: the read licence details to confirm: only when the photo reader read a number or a date, and not beside the
 *  form that asks the same driver for them. */
export const licencesToConfirm = <D extends { driver_id: string; read: boolean; confirmed_at: string | null; licence_number: string | null; licence_expiry: string | null }>(drivers: D[], formFor: string | null): D[] =>
  drivers.filter((d) => d.read && !d.confirmed_at && !!(d.licence_number || d.licence_expiry) && d.driver_id !== formFor);

// REQ-1288: what stops an offer's acceptance is a photo not sent, never a detail nobody has read yet. An unread expiry
// date (the licence reader, or nobody typed it) is filled in at signing and checked before handover.
export const acceptMissing = (missing: string[]) => missing.filter((m) => m !== 'licence expiry date');

/** The renter agrees to the identity check by signing: said as done only once they have signed. */
export const idConsentWords = (agreement: string | null | undefined) => (['signed', 'completed'].includes(agreement ?? '')
  ? 'You agreed to identity verification when you signed.' : 'Signing the rental agreement includes your consent to identity verification.');

export function verifySteps(missing: string[], drivers: Array<{ role: string }>, sent: string[] = []): VerifyStep[] {
  const extra = drivers.some((d) => d.role !== 'renter');
  return Object.keys(TODO)
    .filter((k) => (k !== 'primary_driver_ontario_licence' || missing.includes(k)) && (k !== 'additional_driver_acceptance' || extra))
    .map((k, _i, keys) => { // the team's final check is the last step: never done while another step is open
      const done = !missing.includes(k) && (k !== 'calendar_switch' || !keys.some((x) => missing.includes(x)));
      const checking = !done && sent.includes(k);
      return { key: k, done, text: done ? DONE[k] ?? TODO[k]! : checking ? CHECKING[k]! : TODO[k]!, ...(checking ? { checking } : {}) }; });
}
