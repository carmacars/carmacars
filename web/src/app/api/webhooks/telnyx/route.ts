import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { faxReceipt, verifyTelnyx } from '@/integrations/fax/webhook';

// REQ-694: Telnyx's webhook for faxes (Mission Control > Fax Application > webhook URL: https://carmacars.ca/api/webhooks/telnyx).
// Trusted only with a valid Ed25519 signature (TELNYX_PUBLIC_KEY; unset: nothing is read). A receipt moves the status of the
// fax kept in insurer_faxes and, when delivered or failed, writes it to the rental's history.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 100_000) return NextResponse.json({ error: 'too large' }, { status: 413 });
  const ok = await verifyTelnyx(raw, req.headers.get('telnyx-signature-ed25519'), req.headers.get('telnyx-timestamp'), env().TELNYX_PUBLIC_KEY ?? '');
  if (!ok) return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: 'not JSON' }, { status: 400 }); }
  const r = faxReceipt(body);
  if (r) await rpc('server_insurer_fax_update', { p_provider_id: r.id, p_status: r.status, p_error: r.error ?? '' }, { role: 'service_role' }).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
