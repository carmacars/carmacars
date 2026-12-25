// App lock: Face ID, fingerprint or the phone's passcode when the app comes back after a while. No imports.
// REQ-1323 (the owner, Dec 24: "why does it say that Karma Cars is locked and makes me unlock it?"): the app opens straight in.
// The lock is off until a person turns it on. The keychain keeps a setting even after the app is deleted, so the first
// name of it ('lock', switched on in the early test builds) is not read any more.
export const LOCK_FLAG = 'lock.v2';
/** The steps that ask for the face, the finger or the passcode at that moment: money that leaves, and where it goes. */
const SENSITIVE = new Set(['payout_approve', 'payout_run_approve', 'payout_paid', 'payouts_switch', 'refund_approve', 'refund_issue', 'refund_decide', 'commission_payout', 'referral_partner_payout', 'partner_bank_verify', 'partner_payout_verify', 'money.settleDeposit']);
/** An assistant's button goes through one door ('common.va') that carries the step's own name inside. */
export const isSensitive = (action: string, p: Record<string, unknown> = {}): boolean => SENSITIVE.has(action === 'common.va' ? String(p.action) : action);
/** Asked once, then not again for this long. */
export const SURE_MS = 2 * 60_000;
export const LOCK_AFTER_MS = 5 * 60_000;
export interface LockState { enabled: boolean; signedIn: boolean; locked: boolean; backgroundAt: number | null }

/** The app went to the background: remember when. */
export const onBackground = (s: LockState, now: number): LockState => ({ ...s, backgroundAt: s.backgroundAt ?? now });
/** The app came back, or started (coldStart): locked when the lock is on, someone is signed in, and it was away long enough. */
export function onForeground(s: LockState, now: number, coldStart = false): LockState {
  const away = s.backgroundAt === null ? 0 : now - s.backgroundAt;
  const lock = s.enabled && s.signedIn && (coldStart || s.locked || away >= LOCK_AFTER_MS || away < 0);
  return { ...s, locked: lock, backgroundAt: null };
}
export const onUnlocked = (s: LockState): LockState => ({ ...s, locked: false, backgroundAt: null });
