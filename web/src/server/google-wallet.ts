import 'server-only';
import { env } from '@/lib/env';
import { b64url, googleClass, googleObject, googleObjectFields, googleObjectId, saveClaims } from '@/features/wallet/google';
import { pemToDer } from '@/features/wallet/pkpass';
import type { LoyaltyFacts } from '@/features/wallet/pkpass';

// Google Wallet stamp card (queue 240). Free to issue. Off (hidden, 404) until GOOGLE_WALLET_ISSUER_ID, GOOGLE_WALLET_SA_EMAIL
// and GOOGLE_WALLET_SA_KEY are set; Admin > Settings lists the setup. The card is saved by the renter from a signed link and
// updated through the Wallet Objects API when a trip is stamped.
export function googleWalletReady(): boolean {
  const e = env();
  return !!(e.GOOGLE_WALLET_ISSUER_ID && e.GOOGLE_WALLET_SA_EMAIL && e.GOOGLE_WALLET_SA_KEY);
}
const pem = (v: string) => v.replace(/\\n/g, '\n');

async function signJwt(claims: Record<string, unknown>): Promise<string> {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(claims));
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(pem(env().GOOGLE_WALLET_SA_KEY!)) as unknown as BufferSource, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url(sig)}`;
}

/** The "Save to Google Wallet" link for this renter's card. */
export async function googleSaveUrl(userId: string, f: LoyaltyFacts): Promise<string> {
  const e = env();
  const site = e.NEXT_PUBLIC_APP_URL;
  const jwt = await signJwt(saveClaims(e.GOOGLE_WALLET_SA_EMAIL!, new URL(site).origin, googleClass(e.GOOGLE_WALLET_ISSUER_ID!, site), googleObject(e.GOOGLE_WALLET_ISSUER_ID!, userId, f), Date.now()));
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

async function accessToken(): Promise<string> {
  const e = env();
  const now = Math.floor(Date.now() / 1000);
  const assertion = await signJwt({ iss: e.GOOGLE_WALLET_SA_EMAIL, scope: 'https://www.googleapis.com/auth/wallet_object.issuer', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3000 });
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }), signal: AbortSignal.timeout(10000) });
  const j = (await r.json().catch(() => null)) as { access_token?: string } | null;
  if (!r.ok || !j?.access_token) throw new Error(`Google token ${r.status}`);
  return j.access_token;
}

/** Update a saved card after a stamp. 'gone' when the renter removed it (404): the registration is then dropped. */
export async function googleUpdateCard(userId: string, f: LoyaltyFacts, token?: string): Promise<'ok' | 'gone'> {
  const t = token ?? (await accessToken());
  const id = googleObjectId(env().GOOGLE_WALLET_ISSUER_ID!, userId);
  const r = await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: JSON.stringify(googleObjectFields(f)), signal: AbortSignal.timeout(10000) });
  if (r.status === 404) return 'gone';
  if (!r.ok) throw new Error(`Google update ${r.status}`);
  return 'ok';
}
export { accessToken as googleAccessToken };
