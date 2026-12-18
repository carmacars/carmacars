import 'server-only';
import { rolesOf } from '@/server/door';
import { adminPassJson, incidentPassJson, salesPassJson, trackerPassJson } from '@/features/wallet/pkpass';
import { buildKindPass } from '@/server/wallet';
import { adminPassFacts, appleToken, appleWebService, incidentPassFacts, passSerial, salesPassFacts, trackerPassFacts, type PassKind } from '@/server/wallet-card';

// REQ-1179 / REQ-1180: the passes beyond the booking, the stamp card and the owner pass, built in one place for the app's link
// (/api/wallet/pass/[token]) and for Apple's web service (a phone asking for the newest copy). Who may hold which kind is
// decided here from the account's roles; a kind the account may not hold is null (404 at the route).
export async function mayHold(kind: PassKind, userId: string): Promise<boolean> {
  if (kind === 'incident') return true;
  if (kind === 'tracker') return true; // the facts are empty (null) unless the account owns trackers
  const r = await rolesOf(userId).catch(() => null);
  if (!r) return false;
  if (kind === 'admin') return !!r.admin;
  return !!r.admin || r.va === 'sales' || !!r.va_functions?.includes('sales');
}

export async function kindPass(kind: PassKind, userId: string): Promise<Uint8Array | null> {
  if (!(await mayHold(kind, userId))) return null;
  const serial = passSerial(kind, userId);
  const ws = kind === 'incident' ? undefined : { url: appleWebService(), token: await appleToken(serial) };
  if (kind === 'sales') { const f = await salesPassFacts(userId); return f ? buildKindPass((ids) => salesPassJson(f, ids), ws) : null; }
  if (kind === 'admin') { const f = await adminPassFacts(userId); return f ? buildKindPass((ids) => adminPassJson(f, ids), ws) : null; }
  if (kind === 'tracker') { const f = await trackerPassFacts(userId); return f ? buildKindPass((ids) => trackerPassJson(f, ids), ws) : null; }
  const f = await incidentPassFacts(userId);
  return f ? buildKindPass((ids) => incidentPassJson(f, ids)) : null;
}

/** The app shows "Add to Wallet" only when the pass can be made (the right role, and facts to show). */
export async function passAvailable(kind: PassKind, userId: string): Promise<boolean> {
  if (!(await mayHold(kind, userId))) return false;
  if (kind === 'sales') return !!(await salesPassFacts(userId));
  if (kind === 'admin') return !!(await adminPassFacts(userId));
  if (kind === 'tracker') return !!(await trackerPassFacts(userId));
  return !!(await incidentPassFacts(userId));
}
