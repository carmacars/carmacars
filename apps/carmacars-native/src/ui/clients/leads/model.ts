// The website's own pure rule files for leads, renter notes and the caller's mobile (no imports in them), read as they are.
// The integrator moves these lines into src/shared.ts and adds the folders to metro.config.js (sales-leads, caller, phone).
import { when } from '@/logic/format';
export { BEFORE_TODAY_FILTER, CALL_RESULTS, DEPOSIT_WORDS, FOLLOW_UPS, followUpAt, followUpFor, OUTCOME_LABEL, OUTCOMES, TRANSFER_METHODS, age, bulkWords, claimPaceWords, claimWords, contactLinks, contextLine, heatWords, holdWords, owedWords,
  phoneMasked, phoneOwner, signalGroup, type BulkResult, type CallResult, type FollowUpKey, type HeatReason, type LeadContext, type LeadDuplicate, type LeadRow, type Outcome, type OwnerSteps, type Person, type Signal } from '../../../../../../web/src/features/sales-leads/model.ts';
export { noteProblem, ROLE_WORDS, type CallerNote } from '../../../../../../web/src/features/caller/model.ts';
export { callView, checkMyNumber, type CallAnswer, type CallView } from '../../../../../../web/src/features/phone/my-number.ts';

// the Admin portal's t, d and $ (web/src/features/admin/ui.tsx) and dayClock (web/src/lib/clock.ts), in the app's format helpers
export const t = (iso: unknown) => (typeof iso === 'string' ? when(iso) : '');
export const d = (iso: unknown) => (typeof iso === 'string' ? when(iso.length === 10 ? `${iso}T12:00:00Z` : iso, false) : '');
export const $ = (c: unknown) => {
  if (c === null || c === undefined) return '';
  const v = Number(c) / 100;
  return (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Dec 7, 3:05 p.m." in Toronto. */
export function dayClock(iso: string): string {
  const x = new Date(iso);
  if (Number.isNaN(x.getTime())) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(x).map((q) => [q.type, q.value]));
  const h = Number(p.hour) % 24;
  return `${MON[Number(p.month) - 1]} ${Number(p.day)}, ${((h + 11) % 12) + 1}:${p.minute} ${h < 12 ? 'a.m.' : 'p.m.'}`;
}
/** A status as the Admin badge says it (web Badge: underscores to spaces, first letter up). */
export const statusWord = (s: string) => { const x = s === 'pending_payment' ? 'booked, payment due' : s.replace(/_/g, ' '); return x.charAt(0).toUpperCase() + x.slice(1); };
