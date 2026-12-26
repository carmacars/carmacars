import { jwtVerify, type JWTVerifyGetKey } from 'jose';

// Who may read the site's two counts (REQ-1464): a signer whose public keys we fetch. The token is EdDSA only, lives at
// most two minutes and is made for this feed. No shared secret exists, so none can leak from either side.
export const COUNTS_ISSUER = 'https://hub.almash.ca';
export const COUNTS_AUDIENCE = 'carmacars-counts';

export async function countsAllowed(authorization: string | null, keys: JWTVerifyGetKey, issuer: string = COUNTS_ISSUER): Promise<boolean> {
  const token = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(authorization ?? '')?.[1];
  if (!token) return false;
  try {
    await jwtVerify(token, keys, { issuer, audience: COUNTS_AUDIENCE, algorithms: ['EdDSA'], maxTokenAge: '2m', clockTolerance: 30, requiredClaims: ['exp', 'iat'] });
    return true;
  } catch { return false; }
}
