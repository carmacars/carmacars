// REQ-165 (Nov 29, owner [person 66]: Google sign-in ends on the error page, the reset email does not come): the deploy's check
// of sign-in on the company server, and the Amazon SES SMTP password for GoTrue's sign-in emails (REQ-147).
//
//   node scripts/deploy/auth-check.mjs check [--recover-only] < auth-config.json
//     env SB_URL (the API this runner reaches), SB_ANON_KEY, SB_SERVICE_KEY, APP_URL. Prints {fails, warns, notes} as
//     JSON; exits 1 when something fails. Checks: SITE_URL is the site; Google is on in /auth/v1/settings; Google
//     accepts the client id and secret (a token call with a code that cannot be valid: "invalid_grant" means the
//     client is accepted, "invalid_client" means the secret is wrong); /auth/v1/recover answers 200 for the probe account.
//   node scripts/deploy/auth-check.mjs smtp-pass
//     env AWS_SES_SECRET_ACCESS_KEY, AWS_SES_REGION: prints the SES SMTP password (AWS's documented derivation).
// Never prints a secret other than the one asked for by smtp-pass.
import crypto from 'node:crypto';

/** Amazon SES SMTP password from an IAM secret access key (AWS docs, "Obtaining Amazon SES SMTP credentials"). */
export function sesSmtpPassword(secret, region) {
  const h = (key, msg) => crypto.createHmac('sha256', key).update(msg, 'utf8').digest();
  let sig = h(Buffer.from(`AWS4${secret}`, 'utf8'), '11111111');
  for (const m of [region, 'ses', 'aws4_request', 'SendRawEmail']) sig = h(sig, m);
  return Buffer.concat([Buffer.from([0x04]), sig]).toString('base64');
}

/** The probe account's address: one the sender in use accepts and never delivers to a person (both count as test accounts, app.email_is_test). */
export function probeEmail(smtpHost) {
  const h = String(smtpHost ?? '');
  if (/amazonaws\.com$/.test(h)) return 'success+verify-authcheck@simulator.amazonses.com';
  if (/resend\.com$/.test(h)) return 'delivered+verify-authcheck@resend.dev';
  return null;
}

/** Google's answer to a token call with an impossible code: null when the client id and secret are accepted, else why not. */
export function googleTokenVerdict(status, body) {
  const e = body && typeof body === 'object' ? String(body.error ?? '') : '';
  if (e === 'invalid_grant') return null;
  if (e === 'invalid_client' || e === 'unauthorized_client') return `Google refused the client id or secret (${e}: ${String(body.error_description ?? '').slice(0, 80)})`;
  return `Google answered ${status} ${e || 'without an error code'}`;
}

/** /auth/v1/recover: null on 200, else the auth server's reason. */
export function recoverVerdict(status, body) {
  if (status === 200) return null;
  const why = body && typeof body === 'object' ? String(body.msg ?? body.message ?? body.error_description ?? body.error ?? '') : '';
  return `answered ${status}${body?.error_code ? ` ${body.error_code}` : ''}${why ? `: ${why.slice(0, 160)}` : ''}`;
}

/** The checks of the stored settings alone (no network). */
export function configFindings(cfg, appUrl) {
  const fails = [], warns = [];
  const site = String(cfg.site_url ?? '').replace(/\/$/, '');
  if (site !== appUrl.replace(/\/$/, '')) fails.push(`SITE_URL is '${site}', expected ${appUrl} (every email link starts with it)`);
  const allow = String(cfg.uri_allow_list ?? '').split(',');
  if (!allow.includes(`${appUrl}/auth/callback`)) fails.push(`the redirect allow list lacks ${appUrl}/auth/callback`);
  if (cfg.external_google_enabled !== true) fails.push('Google sign-in is off in the server settings');
  else if (!cfg.external_google_client_id || !cfg.external_google_secret) fails.push('Google sign-in has no client id or no client secret');
  else if (/^[0-9a-f]{64}$/.test(String(cfg.external_google_secret))) fails.push('the Google client secret is a 64-character hash (as the hosted project\'s API shows secrets), not the secret');
  const n = Number(cfg.rate_limit_email_sent ?? 0);
  if (n > 0 && n < 30) warns.push(`rate_limit_email_sent is ${n} an hour for every sign-in email together`);
  return { fails, warns };
}

async function json(r) { const t = await r.text(); try { return JSON.parse(t); } catch { return { msg: t.slice(0, 160) }; } }

async function recoverProbe(cfg, env) {
  const email = probeEmail(cfg.smtp_host);
  if (!email) return { warn: `no probe address for the SMTP host '${cfg.smtp_host ?? ''}': the reset email was not tried` };
  const h = (k) => ({ apikey: k, authorization: `Bearer ${k}`, 'content-type': 'application/json' });
  // the probe account (made once; a 422 says it exists)
  const made = await fetch(`${env.SB_URL}/auth/v1/admin/users`, { method: 'POST', headers: h(env.SB_SERVICE_KEY),
    body: JSON.stringify({ email, email_confirm: true, user_metadata: { full_name: 'Deploy auth check' } }), signal: AbortSignal.timeout(20_000) });
  if (!made.ok && made.status !== 422) return { fail: `the probe account could not be made (${made.status})` };
  const r = await fetch(`${env.SB_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(`${env.APP_URL}/update-password`)}`, { method: 'POST', headers: h(env.SB_ANON_KEY),
    body: JSON.stringify({ email }), signal: AbortSignal.timeout(30_000) });
  const why = recoverVerdict(r.status, await json(r));
  if (!why) return { note: `recover 200 through ${cfg.smtp_host}` };
  if (r.status === 429) return { warn: `recover ${why} (a probe ran in the last minute)` };
  return { fail: `recover ${why}` };
}

async function check(cfg, env, { recoverOnly }) {
  const fails = [], warns = [], notes = [];
  if (!recoverOnly) {
    const c = configFindings(cfg, env.APP_URL);
    fails.push(...c.fails); warns.push(...c.warns);
    const s = await fetch(`${env.SB_URL}/auth/v1/settings`, { headers: { apikey: env.SB_ANON_KEY }, signal: AbortSignal.timeout(20_000) });
    const sj = await json(s);
    if (s.status !== 200 || sj?.external?.google !== true) fails.push(`/auth/v1/settings answered ${s.status} with google ${sj?.external?.google}`);
    else notes.push('google on');
    if (cfg.external_google_client_id && cfg.external_google_secret) {
      const g = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: 'deploy-auth-check-invalid', client_id: cfg.external_google_client_id, client_secret: cfg.external_google_secret,
          redirect_uri: `${cfg.__api_external_url ?? 'https://api.carmacars.ca'}/auth/v1/callback`, grant_type: 'authorization_code' }), signal: AbortSignal.timeout(20_000) });
      const why = googleTokenVerdict(g.status, await json(g));
      if (why) fails.push(why); else notes.push('Google accepts the client secret');
    }
  }
  const p = await recoverProbe(cfg, env);
  if (p.fail) fails.push(p.fail);
  if (p.warn) warns.push(p.warn);
  if (p.note) notes.push(p.note);
  return { fails, warns, notes };
}

const [mode] = process.argv.slice(2);
if (mode === 'smtp-pass') {
  const s = process.env.AWS_SES_SECRET_ACCESS_KEY;
  if (!s) { console.error('AWS_SES_SECRET_ACCESS_KEY is needed'); process.exit(2); }
  process.stdout.write(sesSmtpPassword(s, process.env.AWS_SES_REGION || 'ca-central-1'));
} else if (mode === 'check') {
  const fs = await import('node:fs');
  const cfg = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const env = { SB_URL: String(process.env.SB_URL ?? '').replace(/\/$/, ''), SB_ANON_KEY: process.env.SB_ANON_KEY, SB_SERVICE_KEY: process.env.SB_SERVICE_KEY,
    APP_URL: String(process.env.APP_URL ?? 'https://carmacars.ca').replace(/\/$/, '') };
  const r = await check(cfg, env, { recoverOnly: process.argv.includes('--recover-only') })
    .catch((e) => ({ fails: [`the check stopped: ${String(e?.message ?? e).slice(0, 160)}`], warns: [], notes: [] }));
  console.log(JSON.stringify(r));
  process.exit(r.fails.length ? 1 : 0);
}
