// REQ-1045: how templated are our pages? For a list of paths, prints the words on each page and, for each page, the share of its
// three-word phrases that also appear on the next page of the list (same kind of page, other place or car). Target: under 20%.
//   node scripts/diag/page-duplication.mjs https://carmacars.ca /car-rental/suv-rental/the-annex-toronto-on /car-rental/suv-rental/high-park-swansea-toronto-on
// carmacars.ca answers 403 from the cloud container: run it on a laptop or paste the same logic in the browser.
const [base, ...paths] = process.argv.slice(2);
if (!base || paths.length < 2) { console.error('usage: page-duplication.mjs <base> <path> <path> [...]'); process.exit(2); }
const text = (html) => html.replace(/<(script|style|noscript|nav|header|footer)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const grams = (t) => new Set(t.match(/[a-z0-9']+ [a-z0-9']+ [a-z0-9']+/g) ?? []);
const pages = [];
for (const p of paths) { const r = await fetch(base + p, { headers: { 'user-agent': 'CarmaCars duplication check' } }); pages.push({ p, status: r.status, t: text(await r.text()) }); }
for (let i = 0; i < pages.length; i++) {
  const a = grams(pages[i].t), b = grams(pages[(i + 1) % pages.length].t);
  let n = 0; for (const g of a) if (b.has(g)) n++;
  console.log(`${pages[i].p}\t${pages[i].status}\twords ${pages[i].t.split(' ').length}\tshared 3-word phrases with the next page ${a.size ? Math.round((100 * n) / a.size) : 0}%`);
}
