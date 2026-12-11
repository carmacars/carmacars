// The owner choice rules (who sees a charge, deductions), with no imports so the app shares them (REQ-844).

// On Add a rental and on an offer (migration 0156): what the car's owner sees of the booking, set from Program settings
// and changed here by those who may (an Admin, customer service, fleet); and on Add a rental the booking's documented
// owner deductions (an expense line, a Revenue Share for this booking), for those who may change fees. The database
// checks each again.
export interface OwnerDefaults { default: string; visibility: string; may: boolean; may_deduct?: boolean; may_override?: boolean }
export interface OwnerChoiceValue { visibility: string; reason: string; exp_category: string; exp_amount: string; exp_reason: string; exp_receipt: string; share: string; share_reason: string; above: boolean }
export const ownerChoiceInitial = (d: OwnerDefaults | null | undefined, visibility?: string): OwnerChoiceValue => ({
  visibility: visibility ?? d?.visibility ?? 'shown', reason: '', exp_category: 'cleaning', exp_amount: '', exp_reason: '', exp_receipt: '', share: '', share_reason: '', above: false });
export const VISIBILITY: Array<[string, string]> = [
  ['shown', 'Show to the owner right away'], ['until_return', 'Hide from the owner until the return'],
  ['until_statement', 'Hide from the owner until the statement is approved'], ['never', 'Not shown to the owner (no owner revenue: shows as unavailable)']];
export const CATS: Array<[string, string]> = [['cleaning', 'Cleaning'], ['repair', 'Repair'], ['fuel', 'Fuel'], ['platform_fee', 'Platform fee'], ['other', 'Other']];
const cents = (v: string) => { const n = Number(v.replace(/[$,\s]/g, '')); return v.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : undefined; };

/** What the form sends: only what the person may set. */
export function ownerChoicePayload(v: OwnerChoiceValue, d: OwnerDefaults | null | undefined, withDeductions = false): Record<string, unknown> {
  if (!d) return {};
  const out: Record<string, unknown> = {};
  if (d.may) { out.owner_visibility = v.visibility; if (v.reason.trim()) out.owner_visibility_reason = v.reason.trim(); }
  if (withDeductions && d.may_deduct) {
    const a = cents(v.exp_amount);
    if (a) out.owner_expenses = [{ category: v.exp_category, amount_cents: a, reason: v.exp_reason.trim(), receipt_ref: v.exp_receipt.trim() || undefined }];
    const pct = Number(v.share.replace('%', ''));
    if (v.share.trim() && Number.isFinite(pct)) out.owner_share = { bps: Math.round(pct * 100), reason: v.share_reason.trim(), above_terms: v.above || undefined };
  }
  return out;
}

