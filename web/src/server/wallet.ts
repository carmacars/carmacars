import 'server-only';
import { env } from '@/lib/env';
import { zip } from '@/lib/zip';
import { rpc } from '@/lib/db/repo';
import { getSettings } from '@/lib/site';
import { bytes, cmsSignedData, loyaltyPassJson, ownerPassJson, passJson, pemToDer, signedAttrs, type LoyaltyFacts, type OwnerPassFacts, type PassFacts, type PassIds } from '@/features/wallet/pkpass';
import { WALLET_IMAGES } from '@/features/wallet/brand-images';
import { b64url, googleObject, googleObjectId, jwtSigningInput, saveClaims } from '@/features/wallet/google-booking';
import { googleAccessToken, googleWalletReady } from '@/server/google-wallet';

// Apple Wallet passes for a confirmed booking (Release 22). Signing needs CarmaCars' own Pass Type ID certificate from the
// Apple Developer account; until the five WALLET_* values are set, walletReady() is false: the button is hidden and Admin >
// Settings lists the step under setup.
export function walletReady(): boolean {
  const e = env();
  return !!(e.WALLET_PASS_CERT && e.WALLET_PASS_KEY && e.WALLET_WWDR_CERT && e.WALLET_PASS_TYPE_ID && e.WALLET_TEAM_ID);
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const pem = (v: string) => v.replace(/\\n/g, '\n');
const buf = (b: Uint8Array) => new Uint8Array(b);

/** REQ-351 (5845): with the pass's token the phone registers for updates at <site>/api/wallet and fetches it again after a change. */
export async function buildPass(f: PassFacts, authenticationToken?: string): Promise<Uint8Array> {
  const e = env();
  if (!walletReady()) throw new Error('Apple Wallet is not set up');
  const service = authenticationToken ? { webServiceURL: `${f.site.replace(/\/$/, '')}/api/wallet`, authenticationToken } : {};
  return signPass(passJson(f, { passTypeId: e.WALLET_PASS_TYPE_ID!, teamId: e.WALLET_TEAM_ID!, ...service }));
}

/** The loyalty stamp card (queue 240). Same signing; off until the five WALLET_* values are set. */
export async function buildLoyaltyPass(f: LoyaltyFacts, ws?: { url: string; token: string }): Promise<Uint8Array> {
  const e = env();
  if (!walletReady()) throw new Error('Apple Wallet is not set up');
  return signPass(loyaltyPassJson(f, { passTypeId: e.WALLET_PASS_TYPE_ID!, teamId: e.WALLET_TEAM_ID! }, ws));
}

/** The owner's earnings pass (REQ-780). Same signing; off until the five WALLET_* values are set. */
export async function buildOwnerPass(f: OwnerPassFacts, ws?: { url: string; token: string }): Promise<Uint8Array> {
  const e = env();
  if (!walletReady()) throw new Error('Apple Wallet is not set up');
  return signPass(ownerPassJson(f, { passTypeId: e.WALLET_PASS_TYPE_ID!, teamId: e.WALLET_TEAM_ID!, ...(ws ? { webServiceURL: ws.url, authenticationToken: ws.token } : {}) }));
}

/** REQ-1179/1180: any pass kind: the caller's builder gets this server's Pass Type ID and Team ID. */
export async function buildKindPass(make: (ids: PassIds) => Record<string, unknown>, ws?: { url: string; token: string }): Promise<Uint8Array> {
  const e = env();
  if (!walletReady()) throw new Error('Apple Wallet is not set up');
  return signPass(make({ passTypeId: e.WALLET_PASS_TYPE_ID!, teamId: e.WALLET_TEAM_ID!, ...(ws ? { webServiceURL: ws.url, authenticationToken: ws.token } : {}) }));
}

async function signPass(json: Record<string, unknown>): Promise<Uint8Array> {
  const e = env();
  const files: Array<{ name: string; data: Uint8Array }> = [
    { name: 'pass.json', data: bytes(JSON.stringify(json)) },
    // the brand's app icon and white logo (release 28)
    ...WALLET_IMAGES.map((i) => ({ name: i.name, data: i.data() }))
  ];
  const manifest: Record<string, string> = {};
  for (const x of files) manifest[x.name] = hex(await crypto.subtle.digest('SHA-1', buf(x.data)));
  const manifestBytes = bytes(JSON.stringify(manifest));
  const at = new Date();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buf(manifestBytes)));
  const key = await crypto.subtle.importKey('pkcs8', buf(pemToDer(pem(e.WALLET_PASS_KEY!))), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, buf(signedAttrs(digest, at))));
  const cms = cmsSignedData({ signerCert: pemToDer(pem(e.WALLET_PASS_CERT!)), chain: [pemToDer(pem(e.WALLET_WWDR_CERT!))], digest, at, signature });
  return zip([...files, { name: 'manifest.json', data: manifestBytes }, { name: 'signature', data: cms }]);
}

// ---------------------------------------------------------------------------------------------- REQ-351 (5845)
const SR = { role: 'service_role' as const };

export { googleWalletReady };

async function signRs256(claims: Record<string, unknown>): Promise<string> {
  const input = jwtSigningInput(claims);
  const key = await crypto.subtle.importKey('pkcs8', buf(pemToDer(pem(env().GOOGLE_WALLET_SA_KEY!))), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  return `${input}.${b64url(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, bytes(input))))}`;
}

/** The "Add to Google Wallet" link of a booking. */
export async function googleSaveUrl(f: PassFacts): Promise<string> {
  const e = env();
  const jwt = await signRs256(saveClaims(f, { issuerId: e.GOOGLE_WALLET_ISSUER_ID!, serviceEmail: e.GOOGLE_WALLET_SA_EMAIL! }, Math.floor(Date.now() / 1000)));
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

interface FactsRow { renter_user?: string | null; number: string; status: string; car: string; pickup: string; ret: string; place: string; return_place: string | null; changed_at: string | null }

/** What a pass shows, from the database (server_booking_wallet_facts), for the web service and the job. */
export async function passFactsOf(bookingId: string): Promise<{ facts: PassFacts; status: string; changedAt: string | null } | null> {
  const r = (await rpc('server_booking_wallet_facts', { p_booking: bookingId }, SR)) as unknown as FactsRow | null;
  if (!r) return null;
  const s = await getSettings().catch(() => null);
  // REQ-1179: the renter's Rewards tier and points colour the pass
  const rw = r.renter_user ? await rpc('my_rewards', {}, { role: 'authenticated', userId: r.renter_user }).then((x) => x as unknown as { enabled: boolean; renter: boolean; balance: number; tier: { name: string } }).catch(() => null) : null;
  const tier = rw?.enabled && rw.renter ? { tier: rw.tier.name, points: rw.balance } : {};
  return { status: r.status, changedAt: r.changed_at,
    facts: { ...tier, number: r.number, car: r.car, pickup: r.pickup, ret: r.ret, place: r.place, returnPlace: r.return_place, phone: s?.phone_display ?? s?.phone ?? null, site: env().NEXT_PUBLIC_APP_URL } };
}

/** Apple: an empty push to each device of the pass (topic: the Pass Type ID), over HTTP/2 with the pass certificate.
 *  Node only (the company server); elsewhere the phone still fetches the pass when it next refreshes. */
async function applePush(tokens: string[]): Promise<number> {
  if (!tokens.length) return 0;
  const e = env();
  const http2 = await import('node:http2').catch(() => null);
  if (!http2?.connect) return 0;
  const client = http2.connect('https://api.push.apple.com', { cert: pem(e.WALLET_PASS_CERT!), key: pem(e.WALLET_PASS_KEY!) });
  client.on('error', () => undefined);
  let sent = 0;
  try {
    for (const t of tokens) {
      sent += await new Promise<number>((resolve) => {
        const req = client.request({ ':method': 'POST', ':path': `/3/device/${encodeURIComponent(t)}`, 'apns-topic': e.WALLET_PASS_TYPE_ID!, 'content-type': 'application/json' });
        req.on('response', (h) => resolve(h[':status'] === 200 ? 1 : 0));
        req.on('error', () => resolve(0));
        req.setTimeout(10_000, () => { req.close(); resolve(0); });
        req.end('{}');
      });
    }
  } finally { client.close(); }
  return sent;
}

interface DueRow { id: string; booking_id: string; platform: 'apple' | 'google'; serial: string; push_tokens: string[] }

/** The booking pass job (/api/jobs/wallet, when server_jobs_due says wallet): each pass whose booking changed is updated. */
export async function runBookingWalletJob(limit = 50): Promise<{ apple: number; google: number; pushed: number; failed: number }> {
  const due = ((await rpc('server_booking_wallet_due', { p_limit: limit }, SR)) as unknown as DueRow[]) ?? [];
  const done: string[] = [];
  const bad: string[] = [];
  let apple = 0, google = 0, failed = 0;
  let token: string | null = null;
  for (const d of due) {
    try {
      if (d.platform === 'apple') {
        if (walletReady()) apple += await applePush(d.push_tokens ?? []);
      } else if (googleWalletReady()) {
        const p = await passFactsOf(d.booking_id);
        if (p) {
          token ??= await googleAccessToken();
          const id = googleObjectId(env().GOOGLE_WALLET_ISSUER_ID!, d.serial);
          const live = ['confirmed', 'on_rent'].includes(p.status);
          const r = await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/eventTicketObject/${encodeURIComponent(id)}`, {
            method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            body: JSON.stringify(googleObject(p.facts, env().GOOGLE_WALLET_ISSUER_ID!, live ? 'ACTIVE' : 'INACTIVE')) });
          // 404: the renter never saved it to a phone, nothing to update
          if (!r.ok && r.status !== 404) throw new Error(`Google Wallet: ${r.status}`);
          if (r.ok) google += 1;
        }
      }
      done.push(d.id);
    } catch { failed += 1; bad.push(d.id); }
  }
  const pushed = done.length ? Number(await rpc('server_booking_wallet_pushed', { p_ids: done }, SR)) : 0;
  // a failed push is counted; after 5 the pass is given up until its booking changes (5845), so it never blocks the queue
  if (bad.length) await rpc('server_booking_wallet_failed', { p_ids: bad }, SR);
  return { apple, google, pushed, failed };
}
