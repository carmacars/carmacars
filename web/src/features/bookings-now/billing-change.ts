// REQ-686: what the one Billing schedule dialog changes. Pure: the dialog and the unit test share it.
export interface BillingNow { plan: string; rolling: boolean; checkins: boolean; fixed: number | null }
export type BillingWant = BillingNow;
export interface BillingMay { plan: boolean; rolling: boolean; checkins: boolean; fixed: boolean }
const PLAN_WORDS: Record<string, string> = { auto: 'automatic', whole: 'the whole rental at once', weekly: 'every week', biweekly: 'every 2 weeks', monthly: 'every month' };

export function billingChanges(now: BillingNow, want: BillingWant, may: BillingMay): Array<{ part: 'plan' | 'rolling' | 'checkins'; text: string }> {
  const out: Array<{ part: 'plan' | 'rolling' | 'checkins'; text: string }> = [];
  if (may.plan && (want.plan !== now.plan || (may.fixed && want.fixed !== now.fixed))) {
    const fixed = may.fixed && want.fixed ? `, ${(want.fixed / 100).toFixed(2)} dollars a payment` : '';
    out.push({ part: 'plan', text: `Payment plan: from ${PLAN_WORDS[now.plan] ?? now.plan} to ${PLAN_WORDS[want.plan] ?? want.plan}${fixed}. The total and the payments already made do not change.` });
  }
  if (may.rolling && want.rolling !== now.rolling) out.push({ part: 'rolling', text: want.rolling ? 'Long-term, paid weekly: turns on. The car stays out until the renter gives notice.' : 'Long-term, paid weekly: turns off. The car shows available after the current return.' });
  if (may.checkins && want.checkins !== now.checkins) out.push({ part: 'checkins', text: want.checkins ? 'Monthly check-in visits: turn on.' : 'Monthly check-in visits: turn off. No more visits or reminders.' });
  return out;
}
