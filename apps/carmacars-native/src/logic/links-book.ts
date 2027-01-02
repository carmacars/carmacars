// REQ-844 slice 1: the site paths this screen group opens natively. path: the path without query, hash or a trailing
// slash; full: the path as linked (with ?query#hash); hash: after #. Answer the app screen's href, or null. No imports.
const SLUG = /^[a-z0-9-]{1,120}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** The query values a screen takes, checked; anything else is dropped. */
const KEEP: Record<string, RegExp> = { from: DAY, to: DAY, tf: TIME, tt: TIME, how: /^instant$/, deliver: /^(1|airport)$/, collect: /^(1|airport)$/,
  addons: /^[a-z0-9_:,]{2,400}$/, promo: /^[A-Za-z0-9-]{3,40}$/, car: SLUG, type: /^[a-z0-9_]{2,20}$/ };
function query(full: string, keys: string[]): string {
  const q = new URLSearchParams(full.includes('?') ? full.slice(full.indexOf('?') + 1).split('#')[0] : '');
  const out = keys.filter((k) => KEEP[k]!.test(q.get(k) ?? '')).map((k) => `${k}=${encodeURIComponent(q.get(k)!)}`);
  return out.length ? `?${out.join('&')}` : '';
}
export function bookTarget(path: string, full: string, hash: string): string | null {
  void hash;
  let m: RegExpExecArray | null;
  if (path === '/cars') return `/cars${query(full, ['from', 'to', 'tf', 'tt'])}`;
  if ((m = /^\/cars\/([a-z0-9-]{1,120})$/.exec(path))) return `/car/${m[1]}${query(full, ['from', 'to', 'tf', 'tt'])}`;
  if (path === '/book') {
    const q = new URLSearchParams(full.includes('?') ? full.slice(full.indexOf('?') + 1).split('#')[0] : '');
    const car = q.get('car') ?? '';
    return SLUG.test(car) ? `/book/${car}${query(full, ['from', 'to', 'tf', 'tt', 'how', 'deliver', 'collect', 'addons', 'promo'])}` : `/book${query(full, ['type', 'from', 'to', 'tf', 'tt', 'promo'])}`;
  }
  if ((m = /^\/book\/sent\/([A-Za-z0-9-]{3,30})$/.exec(path))) return `/book/sent/${m[1]!.toUpperCase()}`;
  if ((m = /^\/book\/([a-z0-9-]{1,120})$/.exec(path))) return `/book/${m[1]}${query(full, ['from', 'to', 'tf', 'tt', 'how', 'deliver', 'collect', 'addons', 'promo'])}`;
  if (path === '/saved') return '/saved';
  if (path === '/my-request') return '/my-request';
  return null;
}
