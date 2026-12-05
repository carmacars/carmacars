// Apple's PassKit web service (REQ-351, 5845): the requests a phone sends about a pass it holds, at
// <webServiceURL>/v1/... (webServiceURL is <site>/api/wallet). No imports: Worker and `node --test`.
//   POST   v1/devices/<device>/registrations/<passType>/<serial>   register for updates (body: {"pushToken"})
//   DELETE v1/devices/<device>/registrations/<passType>/<serial>   stop updates
//   GET    v1/devices/<device>/registrations/<passType>?passesUpdatedSince=<tag>   the serials changed since the tag
//   GET    v1/passes/<passType>/<serial>                           the latest pass
//   POST   v1/log                                                  the phone's error messages
// Requests about one pass carry "Authorization: ApplePass <token>", the pass's own token (wallet_passes.auth_token).

export type WalletCall =
  | { kind: 'register' | 'unregister'; device: string; passType: string; serial: string }
  | { kind: 'serials'; device: string; passType: string }
  | { kind: 'pass'; passType: string; serial: string }
  | { kind: 'log' };

const SEG = /^[A-Za-z0-9._-]{1,200}$/;

export function parseWalletCall(method: string, parts: string[]): WalletCall | null {
  const m = method.toUpperCase();
  if (!parts.every((p) => SEG.test(p))) return null;
  const [v, a, b, c, d, e] = parts;
  if (v !== 'v1') return null;
  if (a === 'log' && parts.length === 2 && m === 'POST') return { kind: 'log' };
  if (a === 'passes' && parts.length === 4 && m === 'GET') return { kind: 'pass', passType: b!, serial: c! };
  if (a === 'devices' && c === 'registrations') {
    if (parts.length === 6 && (m === 'POST' || m === 'DELETE')) return { kind: m === 'POST' ? 'register' : 'unregister', device: b!, passType: d!, serial: e! };
    if (parts.length === 5 && m === 'GET') return { kind: 'serials', device: b!, passType: d! };
  }
  return null;
}

/** The pass token of an "ApplePass <token>" header, or null. */
export function applePassToken(header: string | null | undefined): string | null {
  const t = /^ApplePass\s+([A-Za-z0-9]{16,200})$/.exec((header ?? '').trim());
  return t ? t[1]! : null;
}

/** passesUpdatedSince is our own tag: the epoch seconds of the last change the phone saw. */
export function sinceOf(tag: string | null | undefined): string | null {
  const n = Number(tag);
  return tag && Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null;
}
export const tagOf = (iso: string | null | undefined) => String(iso ? Math.floor(new Date(iso).getTime() / 1000) : 0);
