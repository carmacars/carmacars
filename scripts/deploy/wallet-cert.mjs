#!/usr/bin/env node
// REQ-1179: the Apple Wallet certificate through the App Store Connect API, so nobody opens Apple's certificate page or copies a
// key. Run by apps-native.yml (platform wallet-cert) with the App Store Connect key the iOS build uses.
//   node scripts/deploy/wallet-cert.mjs <dir>   the key and its request are in <dir> (pass.key, pass.csr); writes pass.cer, wwdr.cer
// Finds the Pass Type ID (registers it when Apple does not have it), then has Apple sign the request. Prints no key and no secret.
// POST /v1/passTypeIds and POST /v1/certificates with a passTypeId relationship:
// https://developer.apple.com/documentation/appstoreconnectapi/pass-type-id
import { createPrivateKey, sign, X509Certificate } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8, PASS_TYPE = 'pass.ca.carmacars.booking' } = process.env;
const fail = (m) => { console.log(`::error title=wallet-cert::${m}`); process.exit(1); };
if (!dir || !ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_P8) fail('needs a folder and the repository secrets ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8');

const b64 = (v) => Buffer.from(v).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64(JSON.stringify({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' }))}.${b64(JSON.stringify({ iss: ASC_ISSUER_ID, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' }))}`;
  return `${head}.${sign('sha256', Buffer.from(head), { key: createPrivateKey(ASC_KEY_P8.replace(/\\n/g, '\n')), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
async function apple(method, path, body) {
  const r = await fetch(`https://api.appstoreconnect.apple.com/v1/${path}`, { method, headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) fail(`Apple answered ${r.status} to ${method} ${path.split('?')[0]}: ${(j.errors ?? []).map((e) => `${e.title}: ${e.detail}`).join('; ').slice(0, 400)}${r.status === 403 ? ' (the App Store Connect key needs the Admin role for certificates)' : ''}`);
  return j;
}

const found = (await apple('GET', `passTypeIds?filter[identifier]=${encodeURIComponent(PASS_TYPE)}&limit=200`)).data?.find((x) => x.attributes?.identifier === PASS_TYPE);
const id = found ?? (await apple('POST', 'passTypeIds', { data: { type: 'passTypeIds', attributes: { name: 'CarmaCars passes', identifier: PASS_TYPE } } })).data;
console.log(`Pass Type ID ${PASS_TYPE}: ${found ? 'already registered' : 'registered'}`);
const cert = (await apple('POST', 'certificates', { data: { type: 'certificates', attributes: { certificateType: 'PASS_TYPE_ID', csrContent: readFileSync(join(dir, 'pass.csr'), 'utf8') },
  relationships: { passTypeId: { data: { type: 'passTypeIds', id: id.id } } } } })).data;
const der = Buffer.from(cert.attributes.certificateContent, 'base64');
const x = new X509Certificate(der);
if (!x.checkPrivateKey(createPrivateKey(readFileSync(join(dir, 'pass.key'), 'utf8')))) fail('Apple\'s certificate does not belong to the new key');
if (!x.subject.includes(PASS_TYPE)) fail('Apple\'s certificate is for another Pass Type ID');
writeFileSync(join(dir, 'pass.cer'), der);

// Apple's intermediate that signed it (WWDR G4 for passes today): read from Apple by the name in the certificate, and checked
const g = /OU=(G\d)/.exec(x.issuer)?.[1];
const w = await fetch(`https://www.apple.com/certificateauthority/AppleWWDRCA${g ?? 'G4'}.cer`, { signal: AbortSignal.timeout(60_000) });
if (!w.ok) fail(`Apple's intermediate certificate (${g}) answered ${w.status}`);
const wwdr = Buffer.from(await w.arrayBuffer());
if (!x.verify(new X509Certificate(wwdr).publicKey)) fail('the intermediate certificate did not sign the pass certificate');
writeFileSync(join(dir, 'wwdr.cer'), wwdr);
console.log(`::notice title=wallet-cert::Apple made the Wallet certificate for ${PASS_TYPE}, valid to ${x.validTo}`);
