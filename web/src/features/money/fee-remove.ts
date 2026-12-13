// REQ-1146 (6790): what Edit the booking sends for the fees and the short-notice waiver. A fee typed 0 is removed (the
// database voids a line it does not price itself, and lead_time 0 takes the short-notice line off); removing a fee needs
// the reason. An Admin waives the short-notice line on any edit, staff only when the return moves later (extensions).
// The app's money form (apps/carmacars-native/src/ui/clients/money/pure.ts) imports the same rules from its mirror.
export interface WaiveInput {
  lines: Record<string, number>; reason: string; admin: boolean; extending: boolean;
  shortNotice: boolean; waive: boolean; waiveReason: string;
}
export type WaiveOut = { error: string } | { lines: Record<string, number>; reason: string; waive_short_notice?: true; short_notice_waive_reason?: string };

/** May this edit show the "Waive short-notice upcharge" switch? */
export const mayWaiveHere = (shortNotice: boolean, extending: boolean, admin: boolean) => shortNotice && (extending || admin);

export function feeEditPayload(x: WaiveInput): WaiveOut {
  const lines = { ...x.lines };
  let reason = x.reason.trim();
  const waiving = x.waive && mayWaiveHere(x.shortNotice, x.extending, x.admin);
  if (waiving && x.waiveReason.trim().length < 3) return { error: 'Type why the short-notice upcharge is waived, or switch it off.' };
  if (waiving && !x.extending) {
    // not an extension: the line itself comes off (an Admin), with the waiver's reason
    lines.lead_time = 0;
    reason = reason || x.waiveReason.trim();
  }
  if (Object.values(lines).some((c) => c === 0) && reason.length < 3) return { error: 'Type why the fee is removed (kept with the booking).' };
  return { lines, reason, ...(waiving && x.extending ? { waive_short_notice: true as const, short_notice_waive_reason: x.waiveReason.trim() } : {}) };
}
