// REQ-165: the deploy's sign-in check and the SES SMTP password (scripts/deploy/auth-check.mjs).
//   node --test --experimental-strip-types src/lib/auth-check.test.ts   (npm run test:unit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
// @ts-expect-error the check is plain JavaScript (the deploy runs it without a build)
import { configFindings, googleTokenVerdict, probeEmail, recoverVerdict, sesSmtpPassword } from '../../../scripts/deploy/auth-check.mjs';

test('the SES SMTP password follows AWS\'s derivation (HMAC chain checked with openssl, version byte 4)', () => {
  const secret = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
  const hmac = (hexKey: string, msg: string) => execFileSync('openssl', ['dgst', '-sha256', '-mac', 'HMAC', '-macopt', `hexkey:${hexKey}`, '-hex'], { input: msg }).toString().trim().split(/\s+/).pop()!;
  let k = Buffer.from(`AWS4${secret}`).toString('hex');
  for (const m of ['11111111', 'ca-central-1', 'ses', 'aws4_request', 'SendRawEmail']) k = hmac(k, m);
  const want = Buffer.concat([Buffer.from([4]), Buffer.from(k, 'hex')]).toString('base64');
  assert.equal(sesSmtpPassword(secret, 'ca-central-1'), want);
  assert.equal(Buffer.from(want, 'base64')[0], 4);
  assert.notEqual(sesSmtpPassword(secret, 'us-east-1'), want, 'the region is part of the password');
});

test('Google: invalid_grant means the client secret is accepted; invalid_client means it is wrong', () => {
  assert.equal(googleTokenVerdict(400, { error: 'invalid_grant', error_description: 'Malformed auth code.' }), null);
  assert.match(googleTokenVerdict(401, { error: 'invalid_client', error_description: 'Unauthorized' }) ?? '', /refused the client id or secret/);
  assert.match(googleTokenVerdict(500, {}) ?? '', /answered 500/);
});

test('the recover endpoint: 200 passes; a refusal names the auth server\'s reason', () => {
  assert.equal(recoverVerdict(200, {}), null);
  assert.equal(recoverVerdict(500, { code: 500, error_code: 'unexpected_failure', msg: 'Error sending recovery email' }), 'answered 500 unexpected_failure: Error sending recovery email');
});

test('the probe address is a test address the sender in use accepts and never delivers', () => {
  assert.equal(probeEmail('email-smtp.ca-central-1.amazonaws.com'), 'success+verify-authcheck@simulator.amazonses.com');
  assert.equal(probeEmail('smtp.resend.com'), 'delivered+verify-authcheck@resend.dev');
  assert.equal(probeEmail(''), null);
});

test('the stored settings: SITE_URL, the allow list, Google on with a real secret (not the hosted API\'s hash)', () => {
  const ok = { site_url: 'https://carmacars.ca', uri_allow_list: 'https://carmacars.ca/auth/callback,https://carmacars.ca/update-password',
    external_google_enabled: true, external_google_client_id: 'id.apps.googleusercontent.com', external_google_secret: 'GOCSPX-abc', rate_limit_email_sent: 30 };
  assert.deepEqual(configFindings(ok, 'https://carmacars.ca'), { fails: [], warns: [] });
  const hashed = configFindings({ ...ok, external_google_secret: 'a'.repeat(64) }, 'https://carmacars.ca');
  assert.match(hashed.fails[0] ?? '', /hash/);
  const bad = configFindings({ ...ok, site_url: 'http://localhost:3000', uri_allow_list: '', external_google_enabled: false, rate_limit_email_sent: 2 }, 'https://carmacars.ca');
  assert.equal(bad.fails.length, 3);
  assert.match(bad.warns[0] ?? '', /rate_limit_email_sent is 2/);
});
