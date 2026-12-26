import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { COUNTS_AUDIENCE, COUNTS_ISSUER, countsAllowed } from './verify.ts';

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
