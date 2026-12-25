// REQ-469: the "Before pickup" steps on the renter's Licence, selfie and coverage page. The additional-driver step shows only
// when the booking has an additional driver, and an approved licence reads "reviewed and approved" (the owner: "why does it
// say the additional driver is done as a step when there is only 1 driver and why doesn't it say the drivers license is
// reviewed and approved"). Pure: unit tested in verify-steps.test.ts.
export interface VerifyStep { key: string; text: string; done: boolean }

const TODO: Record<string, string> = {
  primary_driver_ontario_licence: 'A main driver with an Ontario licence', identity: 'Licence photos and selfie for every driver', coverage: 'Proof of coverage',
  additional_driver_acceptance: 'Each additional driver accepts the agreement', deposit: 'Deposit, a hold on the day of pickup', calendar_switch: 'Final check by our team',
  pickup_condition_report: 'Condition Report, done at pickup' };
const DONE: Record<string, string> = { identity: 'Driver\'s licence reviewed and approved', coverage: 'Proof of coverage reviewed and approved' };

// REQ-1288: what stops an offer's acceptance is a photo not sent, never a detail nobody has read yet. An unread expiry
// date (the licence reader, or nobody typed it) is filled in at signing and checked before handover.
export const acceptMissing = (missing: string[]) => missing.filter((m) => m !== 'licence expiry date');

/** The renter agrees to the identity check by signing: said as done only once they have signed. */
export const idConsentWords = (agreement: string | null | undefined) => (['signed', 'completed'].includes(agreement ?? '')
  ? 'You agreed to identity verification when you signed.' : 'Signing the rental agreement includes your consent to identity verification.');

export function verifySteps(missing: string[], drivers: Array<{ role: string }>): VerifyStep[] {
  const extra = drivers.some((d) => d.role !== 'renter');
  return Object.keys(TODO)
    .filter((k) => (k !== 'primary_driver_ontario_licence' || missing.includes(k)) && (k !== 'additional_driver_acceptance' || extra))
    .map((k, _i, keys) => { // the team's final check is the last step: never done while another step is open
      const done = !missing.includes(k) && (k !== 'calendar_switch' || !keys.some((x) => missing.includes(x))); return { key: k, done, text: done ? DONE[k] ?? TODO[k]! : TODO[k]! }; });
}
