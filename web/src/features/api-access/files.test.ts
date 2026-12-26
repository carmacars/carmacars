// r50 (3870): connector files become signed links; a marker naming another bucket or a path out of it is refused.   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FILE_TTL_SECONDS, fileRef, hasFiles, swapFiles } from './files.ts';
import { TOOLS } from './tools.ts';
import { baselineFn } from '../../lib/db/baseline-sql.ts';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { COUNTS_AUDIENCE, COUNTS_ISSUER, countsAllowed } from '../counts-feed/verify.ts';

const sign = async (f: { bucket: string; key: string }) => `https://x.test/f?${f.bucket}:${f.key}`;

test('every _file in an answer is swapped for a ten-minute link, nested or in lists', async () => {
  const out = await swapFiles({ a: 1, recording: { _file: { bucket: 'documents', key: 'calls/twilio/x.mp3', name: 'call 1.mp3' } },
    items: [{ id: 'p', image: { _file: { bucket: 'condition-photos', key: 'bookings/b/1.jpg' } } }] }, sign) as { a: number; recording: unknown; items: Array<{ image: { url: string } }> };
  assert.equal(out.a, 1);
  assert.deepEqual(out.recording, { url: 'https://x.test/f?documents:calls/twilio/x.mp3', name: 'call-1.mp3', expires_in_seconds: FILE_TTL_SECONDS });
  assert.equal(out.items[0]!.image.url, 'https://x.test/f?condition-photos:bookings/b/1.jpg');
  assert.equal(FILE_TTL_SECONDS, 600);
});

test('a marker outside the known buckets or with a path out of its bucket is not signed', async () => {
  assert.equal(fileRef({ _file: { bucket: 'secrets', key: 'a' } }), null);
  assert.equal(fileRef({ _file: { bucket: 'documents', key: '../identity/a' } }), null);
  assert.equal(fileRef({ _file: { bucket: 'documents', key: '/a' } }), null);
  assert.deepEqual(await swapFiles({ f: { _file: { bucket: 'vehicle-public', key: 'a' } } }, sign), { f: null });
  assert.ok(hasFiles({ x: [{ _file: {} }] }) && !hasFiles({ x: 1 }));
});

test('the evidence reads are Admin reads, read only', () => {
  for (const n of ['list_comms', 'get_call_recording', 'get_id_check', 'get_booking_invoice', 'list_chats']) {
    const t = TOOLS.find((x) => x.name === n);
    assert.ok(t && t.readOnly && t.scope === 'admin:read', n);
  }
  const lc = TOOLS.find((x) => x.name === 'list_comms')!.inputSchema as { properties: Record<string, unknown> };
  for (const p of ['booking', 'renter', 'from', 'to', 'kinds', 'cursor']) assert.ok(p in lc.properties, p);
  const ch = TOOLS.find((x) => x.name === 'list_chats')!.inputSchema as { properties: Record<string, unknown> };
  assert.ok('conversation' in ch.properties && 'renter' in ch.properties);
});

test('the migration keeps the reads read only and audits recordings and ID images', () => {
  const sql = ['api_call_pre4500', 'comms_agreement_files', 'comms_booking', 'comms_booking_invoice', 'comms_chat_threads', 'comms_doc_file', 'comms_file', 'comms_id_check', 'comms_list',
    'comms_listing_files', 'comms_photo_files', 'comms_recording', 'comms_redact', 'comms_renter', 'comms_staff_name'].map((f) => baselineFn(`app.${f}`)).join('\n');
  assert.match(sql, /api_key_check\(p_hash, 'admin:read'/);
  assert.match(sql, /'call_recording_access'/);
  assert.match(sql, /'id_images_access'/);
  assert.doesNotMatch(sql, /\b(insert into|update|delete from) (phone_activity|outbound_calls|messages|chat_messages|bookings|documents)\b/);
  for (const m of sql.matchAll(/SET search_path TO (.+)/g)) assert.match(m[1]!, /'pg_temp'$/);
});

// folded here (test budget): REQ-1467
test('only a fresh token of the signer, made for this feed, reads the counts', async () => {
  const ours = await generateKeyPair('EdDSA', { crv: 'Ed25519' }), other = await generateKeyPair('EdDSA', { crv: 'Ed25519' });
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(ours.publicKey)), kid: 'k1', alg: 'EdDSA' }] });
  const now = Math.floor(Date.now() / 1000);
  const token = async (o: { key?: typeof ours.privateKey; aud?: string; iss?: string; iat?: number } = {}) =>
    `Bearer ${await new SignJWT({}).setProtectedHeader({ alg: 'EdDSA', kid: 'k1' }).setIssuer(o.iss ?? COUNTS_ISSUER).setAudience(o.aud ?? COUNTS_AUDIENCE)
      .setIssuedAt(o.iat ?? now).setExpirationTime((o.iat ?? now) + 60).sign(o.key ?? ours.privateKey)}`;
  assert.equal(await countsAllowed(await token(), keys), true);
  assert.equal(await countsAllowed(await token({ key: other.privateKey }), keys), false);
  assert.equal(await countsAllowed(await token({ aud: 'ajar' }), keys), false);
  assert.equal(await countsAllowed(await token({ iss: 'https://example.test' }), keys), false);
  assert.equal(await countsAllowed(await token({ iat: now - 600 }), keys), false);
  assert.equal(await countsAllowed(await token({ iat: now + 5 }), keys), true);   // the signer's clock a little ahead
  // the signer builds its token by hand (no library): the same header and claims are read
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const input = `${part({ alg: 'EdDSA', kid: 'k1' })}.${part({ iss: COUNTS_ISSUER, aud: COUNTS_AUDIENCE, iat: now, exp: now + 60 })}`;
  const sig = Buffer.from(await crypto.subtle.sign({ name: 'Ed25519' }, ours.privateKey as CryptoKey, Buffer.from(input))).toString('base64url');
  assert.equal(await countsAllowed(`Bearer ${input}.${sig}`, keys), true);
  assert.equal(await countsAllowed(null, keys), false);
  assert.equal(await countsAllowed('Bearer not-a-token-at-all-000000', keys), false);
});
