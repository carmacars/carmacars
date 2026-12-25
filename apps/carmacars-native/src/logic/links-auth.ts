// REQ-844 slice 1: the site paths this screen group opens natively. path: the path without query, hash or a trailing
// slash; full: the path as linked (with ?query#hash); hash: after #. Answer the app screen's href, or null. No imports.
const LINK_TYPES = ['invite', 'recovery', 'email', 'signup', 'magiclink'];

/** Only the named query values, each checked, as a query string for the screen ("" when none is kept). */
function keep(full: string, names: Record<string, RegExp>): string {
  const q = new URLSearchParams(full.includes('?') ? full.slice(full.indexOf('?') + 1).split('#')[0] : '');
  const out: string[] = [];
  for (const [k, re] of Object.entries(names)) { const v = q.get(k); if (v && re.test(v)) out.push(`${k}=${encodeURIComponent(v)}`); }
  return out.length ? `?${out.join('&')}` : '';
}

export function authTarget(path: string, full: string, hash: string): string | null {
  void hash;
  let m: RegExpExecArray | null;
  if (path === '/sign-in') return `/sign-in${keep(full, { locked: /^inactivity$/, method: /^(phone|email)$/ })}`;
  if (path === '/create-account') return `/auth/create-account${keep(full, { method: /^(phone|email)$/ })}`;
  if (path === '/reset-password') return '/auth/reset-password';
  if (path === '/update-password') return `/auth/update-password${keep(full, { token: /^[A-Za-z0-9_-]{10,200}$/ })}`;
  if (path === '/link-expired') return `/auth/link-expired${keep(full, { kind: /^(confirm|invite|password)$/ })}`;
  // an email link (confirm the address, an invitation, choose a password): the app turns it into a session itself; any
  // other kind (a change of email, a provider's return) stays with the site
  if (path === '/auth/callback') {
    const type = /[?&]type=([a-z_]{3,20})(?:[&#]|$)/.exec(full)?.[1] ?? '';
    const q = keep(full, { token_hash: /^[A-Za-z0-9_-]{10,200}$/, type: /^[a-z_]{3,20}$/ });
    return LINK_TYPES.includes(type) && q.includes('token_hash=') ? `/auth/callback${q}` : null;
  }
  if (path === '/two-step') return '/two-step';
  if (path === '/two-step/setup') return '/auth/two-step-setup';
  if (path === '/choose-portal') return `/auth/choose-portal${keep(full, { password: /^1$/ })}`;
  if (path === '/verify') return '/auth/verify';
  if (path === '/alerts/call') return `/auth/alert-call${keep(full, { to: /^\+?[0-9]{7,15}$/ })}`;
  // an Admin's "view as" exists only on the website; the app has none, so nothing it does can land on Read only
  if (path === '/read-only') return '/';
  // the customer tablet (REQ-1306): started by staff, the same cars and request form with nothing else around them
  if (path === '/kiosk') return '/kiosk';
  if ((m = /^\/careers\/book\/([0-9a-f]{64})(\/confirm)?$/.exec(path))) return m[2] ? `/careers/book/${m[1]}/confirm${keep(full, { seq: /^\d{1,6}$/ })}` : `/careers/book/${m[1]}`;
  if ((m = /^\/careers\/interview\/([0-9a-f]{64})$/.exec(path))) return `/careers/interview/${m[1]}`;
  if ((m = /^\/careers\/sales-yes\/([A-Za-z0-9_-]{16,80})$/.exec(path))) return `/careers/sales-yes/${m[1]}`;
  if ((m = /^\/call\/i\/([0-9a-f]{64})$/.exec(path))) return `/careers/call/${m[1]}`;
  return null;
}
