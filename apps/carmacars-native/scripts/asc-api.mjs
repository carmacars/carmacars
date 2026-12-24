// The App Store Connect API with the repository's key (ASC_KEY_*), read only: crash-reports.mjs and store-status.mjs.
import { createSign } from 'node:crypto';

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 } = process.env;
export const APP = '6843872517';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
const token = `${head}.${createSign('SHA256').update(head).sign({ key: ASC_KEY_P8, dsaEncoding: 'ieee-p1363' }, 'base64url')}`;
export async function get(path) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { headers: { authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.log(`${path.split('?')[0]}: ${r.status} ${j.errors?.[0]?.code ?? ''} ${j.errors?.[0]?.detail ?? ''}`); return null; }
  return j;
}
