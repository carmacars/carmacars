// REQ-1045: how templated are our pages? For pairs of paths (same kind of page, other place or car), prints for the first of each
// pair the words and the share of its three-word phrases that the second also has: the whole page, and the page's own text
// (without the blocks every page has: the cookie notice, the car cards, About CarmaCars and More from CarmaCars).
//   node scripts/diag/page-duplication.mjs https://carmacars.ca /car-rental/suv-rental/the-annex-toronto-on /car-rental/suv-rental/high-park-swansea-toronto-on
// A page of about 2 KB titled "One moment" is the bot check, not the page: this script's own user agent gets the page.
const [base, ...paths] = process.argv.slice(2);
if (!base || paths.length < 2 || paths.length % 2) { console.error('usage: page-duplication.mjs <base> <path> <other path> [<path> <other path> ...]'); process.exit(2); }
const SITE_BLOCK = /^(cookies on|about carmacars|more from carmacars|cars for |our .* cars$|ready to book)/;
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const grams = (t) => { const w = t.match(/[a-z0-9']+/g) ?? []; return new Set(w.slice(2).map((_, i) => w.slice(i, i + 3).join(' '))); };
async function page(p) {
  const r = await fetch(base + p, { headers: { 'user-agent': 'CarmaCars duplication check' } });
  const html = (await r.text()).replace(/<(script|style|noscript|nav|header|footer)[\s\S]*?<\/\1>/gi, ' ');
  if (!r.ok || html.length < 5000) throw new Error(`${p}: ${r.status}, ${html.length} characters`);
  const own = html.split(/(?=<h2\b)/i).filter((s) => !SITE_BLOCK.test(text(s.match(/^<h2\b[\s\S]*?<\/h2>/i)?.[0] ?? '')));
  return { p, all: text(html), own: text(own.join(' ')) };
}
const share = (a, b) => { const x = grams(a), y = grams(b); return `${a.split(' ').length} words, ${x.size ? Math.round((100 * [...x].filter((g) => y.has(g)).length) / x.size) : 0}% shared`; };
for (let i = 0; i < paths.length; i += 2) {
  const [a, b] = await Promise.all([page(paths[i]), page(paths[i + 1])]);
  console.log(`${a.p}\twhole page: ${share(a.all, b.all)}\town text: ${share(a.own, b.own)}`);
}
