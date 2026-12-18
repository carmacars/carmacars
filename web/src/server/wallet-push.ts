import 'server-only';
import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import { googleAccessToken, googleUpdateCard, googleWalletReady } from '@/server/google-wallet';
import { loyaltyFacts } from '@/server/wallet-card';
import { walletReady } from '@/server/wallet';

// The hourly wallet job (queue 240, /api/jobs/wallet): every stamp card whose stamps changed since its phones were told.
//   Apple   an empty push to each registered phone through APNs (the pass certificate is the client certificate, the Pass Type
//           ID the topic); the phone then asks the pass web service for the new card. Needs Node (HTTP/2 with a client
//           certificate): on a runtime without it the push fails and the card updates the next time the phone refreshes.
//   Google  the saved card is updated through the Wallet Objects API.
// A card is marked told when every one of its phones answered. Nothing runs until the wallets are set up.
interface Pending { serial: string; user_id: string; type: string; device: string; push: string | null }

async function apnsPush(tokens: string[]): Promise<Map<string, number>> {
  const e = env();
  const out = new Map<string, number>();
  const http2 = await import('node:http2');
  const pem = (v: string) => v.replace(/\\n/g, '\n');
  const client = http2.connect('https://api.push.apple.com', { cert: pem(e.WALLET_PASS_CERT!), key: pem(e.WALLET_PASS_KEY!) });
  client.on('error', () => undefined);
  try {
    await Promise.all(tokens.map((t) => new Promise<void>((resolve) => {
      const req = client.request({ ':method': 'POST', ':path': `/3/device/${t}`, 'apns-topic': e.WALLET_PASS_TYPE_ID!, 'apns-push-type': 'background', 'apns-priority': '5' });
      let status = 0;
      req.on('response', (h) => { status = Number(h[':status'] ?? 0); });
      req.on('data', () => undefined);
      req.on('end', () => { out.set(t, status); resolve(); });
      req.on('error', () => { out.set(t, 0); resolve(); });
      req.setTimeout(10000, () => { req.close(); });
      req.end('{}');
    })));
  } finally { client.close(); }
  return out;
}

export async function runWalletJob(): Promise<Record<string, unknown>> {
  const apple = walletReady(), google = googleWalletReady();
  if (!apple && !google) return { ok: true, skipped: 'no wallet is set up' };
  await rpc('server_wallet_touch_admin', {}, { role: 'service_role' }).catch(() => undefined); // the Admin pass: every 15 minutes
  const rows = ((await rpc('server_wallet_pending', {}, { role: 'service_role' })) as unknown as Pending[]) ?? [];
  const bad = new Set<string>();
  let apns = 0, gup = 0;
  const appleRows = rows.filter((r) => r.type !== 'google' && r.push);
  if (appleRows.length && apple) {
    const res = await apnsPush([...new Set(appleRows.map((r) => r.push!))]).catch(() => null);
    for (const r of appleRows) {
      const s = res?.get(r.push!) ?? 0;
      if (s === 200) apns += 1;
      else if (s === 410) await rpc('server_wallet_unregister', { p_device: r.device, p_type: r.type, p_serial: r.serial }, { role: 'service_role' }).catch(() => undefined);
      else bad.add(r.serial);
    }
  } else for (const r of appleRows) bad.add(r.serial);
  const googleRows = rows.filter((r) => r.type === 'google' && r.serial.startsWith('loyalty-'));
  if (googleRows.length && google) {
    const token = await googleAccessToken().catch(() => null);
    for (const r of googleRows) {
      try {
        const f = token ? await loyaltyFacts(r.user_id) : null;
        if (!f || !token) { bad.add(r.serial); continue; }
        const o = await googleUpdateCard(r.user_id, f, token);
        if (o === 'gone') await rpc('server_wallet_unregister', { p_device: r.device, p_type: 'google', p_serial: r.serial }, { role: 'service_role' });
        gup += 1;
      } catch { bad.add(r.serial); }
    }
  } else for (const r of googleRows) bad.add(r.serial);
  const done = [...new Set(rows.map((r) => r.serial))].filter((s) => !bad.has(s));
  if (done.length) await rpc('server_wallet_pushed', { p_serials: done }, { role: 'service_role' });
  return { ok: true, pending: rows.length, apple_pushed: apns, google_updated: gup, retry: bad.size };
}
