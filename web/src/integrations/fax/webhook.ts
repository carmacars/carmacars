// Telnyx webhooks (REQ-694): each delivery is signed with Ed25519 over `${telnyx-timestamp}|${raw body}`; the public key is the
// one of Telnyx Mission Control > Keys & Credentials > Public Key (base64). A delivery older than five minutes is refused.
const b64 = (s: string) => Uint8Array.from(atob(s.trim().replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function verifyTelnyx(raw: string, signature: string | null, timestamp: string | null, publicKeyB64: string, nowSec = Math.floor(Date.now() / 1000)): Promise<boolean> {
  if (!signature || !timestamp || !publicKeyB64) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300) return false;
  try {
    const key = await crypto.subtle.importKey('raw', b64(publicKeyB64), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, b64(signature), new TextEncoder().encode(`${timestamp}|${raw}`));
  } catch { return false; }
}

export interface FaxReceipt { id: string; status: 'queued' | 'sent' | 'delivered' | 'failed'; error: string | null }

/** The fax id and answer of a Telnyx fax event, or null for any other event. */
export function faxReceipt(body: unknown): FaxReceipt | null {
  const d = (body as { data?: { event_type?: string; payload?: { fax_id?: string; id?: string; failure_reason?: string; status?: string } } })?.data;
  const type = d?.event_type ?? '';
  const id = d?.payload?.fax_id ?? d?.payload?.id;
  if (!type.startsWith('fax.') || !id) return null;
  if (type === 'fax.delivered') return { id, status: 'delivered', error: null };
  if (type === 'fax.failed') return { id, status: 'failed', error: d?.payload?.failure_reason ?? 'The fax could not be delivered' };
  if (type === 'fax.sending.started' || type === 'fax.media.processed') return { id, status: 'sent', error: null };
  return null;
}
