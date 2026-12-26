// The App Store Connect API with the repository's key (ASC_KEY_*): crash-reports.mjs, store-status.mjs, store-withdraw.mjs.
import { createSign } from 'node:crypto';

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 } = process.env;
export const APP = '6843872517';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
const token = `${head}.${createSign('SHA256').update(head).sign({ key: ASC_KEY_P8, dsaEncoding: 'ieee-p1363' }, 'base64url')}`;

/** One call; a refusal is printed and gives null. */
async function call(path, init = {}) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.log(`${path.split('?')[0]}: ${r.status} ${j.errors?.[0]?.code ?? ''} ${j.errors?.[0]?.detail ?? ''}`); return null; }
  return j;
}
export const get = (path) => call(path);
export const patch = (path, data) => call(path, { method: 'PATCH', body: JSON.stringify({ data }) });
