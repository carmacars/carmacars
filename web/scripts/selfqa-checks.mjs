// The pure checks of the live self-check after a deploy (web/scripts/verify-live.mjs --selfqa; migration 2400). No network:
// each takes what a page answered. Tested by src/lib/selfqa-checks.test.ts.

/** A server failure: any 5xx, or Cloudflare's "Error 1101" (the Worker threw) on a page that otherwise answered. */
export function serverFailure(status, body, headers) {
  // REQ-148: the site's own reason for a 503 (x-carmacars-reason: timeout, database or error), when it gives one
  const why = headers && typeof headers.get === 'function' ? headers.get('x-carmacars-reason') : null;
  if (status >= 500) return `answered ${status}${why ? ` (reason: ${why})` : ''}`;
  if (/Error 1101|Worker threw exception/i.test(String(body ?? '').slice(0, 20000))) return 'Error 1101 (the Worker threw)';
  return null;
}

const STANDIN = /\/sample-photos\/studio\/[a-z]+\/[a-z]+\/[a-z0-9]+\/[^"'\s)<>]+\.svg/g;
/** The stand-in images on a page (unique, as addresses). */
const decoded = (html) => String(html ?? '').replace(/%2F/gi, '/');
export function standinUrls(html) {
  return [...new Set(decoded(html).match(STANDIN) ?? [])];
}
/** The car pages whose card on a list page shows a stand-in: from a car's first link up to the next car's link. */
export function standinSlugs(html) {
  const s = decoded(html);
  const links = [...s.matchAll(/href="\/cars\/([a-z0-9]+(?:-[a-z0-9]+)+)"/g)];
  const out = new Set(), seen = new Set();
  for (let k = 0; k < links.length; k++) {
    const slug = links[k][1];
    if (seen.has(slug)) continue;
    seen.add(slug);
    let n = k + 1;
    while (n < links.length && links[n][1] === slug) n++;
    const to = n < links.length ? links[n].index : Math.min(s.length, links[k].index + 6000);
    if (s.slice(links[k].index, to).includes('/sample-photos/studio/')) out.add(slug);
  }
  return [...out];
}

/** The model's name on a stand-in's wall: each large centred line must sit inside the panel (x 380 to 1420) and must not
 *  be squeezed past readability (its letters at least 70% of their natural width). Returns the problems found. */
export const PANEL = { left: 380, right: 1420 };
export function letteringOverflow(svg) {
  const out = [];
  for (const m of String(svg ?? '').matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)) {
    const a = m[1], text = m[2].trim();
    const num = (k) => { const r = new RegExp(`\\b${k}="([0-9.]+)"`).exec(a); return r ? Number(r[1]) : null; };
    const size = num('font-size'), x = num('x');
    if (!size || size < 50 || x === null || !/text-anchor="middle"/.test(a) || !text) continue;   // the slate and small print
    const natural = text.length * size * 0.62;
    const len = num('textLength') ?? natural;
    const left = x - len / 2, right = x + len / 2;
    if (left < PANEL.left - 2 || right > PANEL.right + 2) out.push(`"${text}" runs off the wall panel (${Math.round(left)} to ${Math.round(right)})`);
    else if (len < natural * 0.7) out.push(`"${text}" is squeezed to ${Math.round((len / natural) * 100)}% of its width`);
  }
  return out;
}

/** Whether a page asks not to be indexed (a robots meta tag or the X-Robots-Tag header). */
export function noindex(html, headers) {
  const h = headers?.get ? headers.get('x-robots-tag') : headers?.['x-robots-tag'];
  if (h && /noindex/i.test(h)) return true;
  for (const m of String(html ?? '').matchAll(/<meta\b[^>]*>/gi)) {
    if (/name=["'](robots|googlebot)["']/i.test(m[0]) && /content=["'][^"']*noindex/i.test(m[0])) return true;
  }
  return false;
}

/** 5430 (REQ-148): why a sitemap read past the CDN fails the deploy, or null: not 200 (404 allowed where the file may not
 *  exist, an index part on a small site) or slower than the limit. /sitemap.xml and every index part timed out on Nov 29. */
export function sitemapSlow(status, ms, { limitMs = 5000, allow404 = false } = {}) {
  if (status === 404 && allow404) return null;
  if (status !== 200) return status === 0 ? 'did not answer' : `answered ${status}`;
  return ms > limitMs ? `took ${Math.round(ms)} ms (limit ${limitMs} ms)` : null;
}

/** A sitemap's addresses (<loc>) and whether it is an index of other sitemaps. */
export function sitemapLocs(xml) {
  const s = String(xml ?? '');
  return { index: /<sitemapindex\b/i.test(s), locs: [...s.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&')) };
}

/** REQ-287 (the owner: "I'm seeing localhost on the bookmark saved to my home screen"): a local address in a page's head,
 *  the manifest or a response header (a canonical, an og:url, a redirect, a start_url) is a failure. Returns where, or null. */
const LOCAL = /(?:https?:)?\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?\b/i;
export function localAddress(body, headers) {
  if (headers && typeof headers.forEach === 'function') {
    let hit = null;
    headers.forEach((v, k) => { if (!hit && LOCAL.test(String(v))) hit = `header ${k}`; });
    if (hit) return hit;
  }
  const head = String(body ?? '').split(/<\/head>/i)[0].slice(0, 200000);
  const m = LOCAL.exec(head);
  return m ? `body has ${m[0]}` : null;
}

/** REQ-720 (incident #465): the Ontario place slugs linked from page or sitemap texts (/car-rental/<place> or
 *  /buy/<term>/<place>, one segment, ending in -on), as sibling pages of one family (`prefix` + slug), without `self`. */
export function familyPaths(prefix, self, texts, n = 50) {
  const out = new Set();
  for (const t of texts) {
    for (const m of String(t ?? '').matchAll(/\/(?:car-rental|buy\/[a-z0-9-]+)\/([a-z0-9]+(?:-[a-z0-9]+)*-on)(?=["'<\s?#])/g)) {
      const p = prefix + m[1];
      if (p !== self) out.add(p);
      if (out.size >= n) return [...out];
    }
  }
  return [...out];
}
