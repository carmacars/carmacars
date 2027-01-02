// REQ-844 slice 1: the site paths this screen group opens natively. path: the path without query, hash or a trailing
// slash; full: the path as linked (with ?query#hash); hash: after #. Answer the app screen's href, or null. No imports.
// The account pages keep their path; each link page (the token is the key) opens under /link. The server checks every token.
const ACCOUNT = ['documents', 'gift-cards', 'guide', 'incident', 'profile', 'rewards', 'notifications'];
const TOKEN = '([A-Za-z0-9._~-]{8,300})';
const LINKS: Array<[RegExp, string]> = [
  [new RegExp(`^/pay/${TOKEN}$`), 'pay'],
  [new RegExp(`^/pay/invoice/${TOKEN}$`), 'invoice'],
  [new RegExp(`^/review/${TOKEN}$`), 'review'],
  [new RegExp(`^/returned/${TOKEN}$`), 'returned'],
  [new RegExp(`^/sign/agreement/${TOKEN}$`), 'sign/agreement'],
  [new RegExp(`^/sign/document/${TOKEN}$`), 'sign/document'],
  [new RegExp(`^/sign/driver/${TOKEN}$`), 'sign/driver'],
  [new RegExp(`^/sign/owner/${TOKEN}$`), 'sign/owner'],
  [new RegExp(`^/gift-cards/card/${TOKEN}$`), 'gift-card'],
  [new RegExp(`^/meet/${TOKEN}$`), 'meet']
];

function query(full: string): URLSearchParams {
  const i = full.indexOf('?');
  return new URLSearchParams(i < 0 ? '' : full.slice(i + 1).split('#')[0]);
}

export function accountTarget(path: string, full: string, hash: string): string | null {
  void hash;
  const q = query(full);
  const a = /^\/account\/([a-z-]+)$/.exec(path);
  if (a && ACCOUNT.includes(a[1]!)) {
    const code = a[1] === 'gift-cards' ? q.get('code') : null;
    return `/account/${a[1]}${code ? `?code=${encodeURIComponent(code)}` : ''}`;
  }
  for (const [re, screen] of LINKS) {
    const m = re.exec(path);
    if (!m) continue;
    const done = screen === 'review' && q.get('done') === '1' ? '?done=1' : '';
    return `/link/${screen}/${m[1]}${done}`;
  }
  // a referral partner's own page: the partner's id and the link's key
  const pp = /^\/partners\/portal\/([0-9a-f-]{36})\/([0-9a-f]{40})$/.exec(path);
  if (pp) return `/link/partner/${pp[1]}/${pp[2]}`;
  if (path === '/unsubscribe') {
    const t = q.get('token') ?? '';
    return /^[0-9a-f-]{36}$/i.test(t) ? `/link/unsubscribe/${t}` : null;
  }
  return null;
}
