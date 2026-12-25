// The investor decks as PDFs for Admin > Investors > Documents (REQ-311): the pitch deck (features/deck/PitchDeck.tsx)
// and the platform feature deck (the feature slides of features/deck/Deck.tsx), one slide a page. The words are the
// portal's own, so a changed deck needs only a new run.
//   node scripts/investor-decks.mjs --out <dir>
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { forbidden } from './investor-video/forbidden.mjs';

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--out');
if (i < 0 || !process.argv[i + 1]) { console.error('usage: node scripts/investor-decks.mjs --out <dir>'); process.exit(2); }
const out = resolve(process.argv[i + 1]);
mkdirSync(out, { recursive: true });

const bundle = join(out, '.decks.mjs');
await build({
  stdin: { resolveDir: WEB, loader: 'tsx', contents: `
    import { renderToStaticMarkup } from 'react-dom/server';
    import { Deck } from '@/features/deck/Deck';
    import { PitchDeck } from '@/features/deck/PitchDeck';
    import { FEATURE_GROUPS } from '@/features/deck/features';
    export const pitch = () => renderToStaticMarkup(<PitchDeck />);
    export const deck = (f, today) => renderToStaticMarkup(<Deck f={f} today={today} />);
    export const groups = FEATURE_GROUPS.map((g) => ({ kicker: g.kicker, features: g.features.length }));` },
  bundle: true, platform: 'node', format: 'esm', outfile: bundle, jsx: 'automatic', logLevel: 'error', alias: { '@': join(WEB, 'src') },
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" }, define: { 'process.env.NODE_ENV': '"production"' }
});
const { pitch, deck, groups } = await import(pathToFileURL(bundle).href);
rmSync(bundle); rmSync(join(out, '.decks.css'), { force: true });

const sections = (html) => html.match(/<section class="dk-slide[\s\S]*?<\/section>/g) ?? [];
const titleOf = (s) => (/aria-label="Slide \d+: ([^"]*)"/.exec(s)?.[1] ?? '').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
// the feature slides use no figure of the company; the sample figures only let the whole deck render
const raw = JSON.parse(readFileSync(join(WEB, 'scripts/investor-video/figures.sample.json'), 'utf8'));
const all = sections(deck({ viewer: 'investor', ...raw }, '2026-12-01'));
// each group is its own dark slide, titled with the group's name, then one slide a feature (Deck.tsx)
const features = groups.flatMap((g) => {
  const at = all.findIndex((s) => titleOf(s) === g.kicker);
  if (at < 0) throw new Error(`the deck has no slide "${g.kicker}"`);
  // the emails slide counts them from the figures: a sample count is no fact, so the PDF gives none
  return all.slice(at, at + 1 + g.features).map((s) => s.replaceAll(`${raw.emails} automated emails`, 'Automated emails'));
});

const problems = features.flatMap((s) => forbidden(s.replace(/<[^>]+>/g, ' '), titleOf(s)));
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }

const css = ['tokens.css', 'core.css', 'deck.css'].map((f) => readFileSync(join(WEB, 'src/styles', f), 'utf8')).join('\n');
const font = (fam, w, file) => `@font-face{font-family:"${fam}";font-weight:${w};src:url("${pathToFileURL(join(WEB, 'src/fonts', file)).href}") format("woff2")}`;
const fonts = [font('VInterDisplay', 600, 'inter-display-600.woff2'), font('VInterDisplay', 700, 'inter-display-700.woff2'), font('VInterDisplay', 800, 'inter-display-800.woff2'),
  font('VInter', 400, 'inter-400.woff2'), font('VInter', 500, 'inter-500.woff2'), font('VInter', '600 700', 'inter-600.woff2')].join('\n');
const pub = pathToFileURL(join(WEB, 'public')).href;

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
for (const [name, title, slides] of [['CarmaCars-pitch-deck', 'CarmaCars investor presentation 2026', sections(pitch()).map((x) => x.replace(/<p class="dk-note">[^<]*follow the slides[^<]*<\/p>/, ''))], ['CarmaCars-feature-deck', 'CarmaCars platform features', features]]) {
  const file = join(out, `.${name}.html`);
  writeFileSync(file, `<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><title>${title}</title><style>${fonts}
:root{--ff-display:"VInterDisplay";--ff-text:"VInter"}
${css}
@page{size:1280px 720px;margin:0}
html,body{margin:0;padding:0}
.dk-deck{display:block}
.dk-slide{width:1280px;height:720px;margin:0;border:0;border-radius:0;break-after:page;break-inside:avoid;overflow:hidden}
.dk-slide:last-child{break-after:auto}
.dk-slide__in{height:720px;min-height:0;aspect-ratio:auto}
/* a page is read at a distance: larger words than the portal's, and the cards fill the slide */
.dk-slide .dk-lead{font-size:1.9cqi;max-width:none}.dk-slide .dk-kicker{font-size:1.1cqi}
.dk-slide .dk-card{padding:1.8cqi 2cqi}.dk-slide .dk-card h3{font-size:1.9cqi}.dk-slide .dk-card p,.dk-slide .dk-card li{font-size:1.55cqi;line-height:1.45}
.dk-slide .dk-card .dk-stat__big{font-size:4.4cqi;line-height:1;margin-bottom:.8cqi}
.dk-slide .dk-body{align-content:center;gap:2.4cqi}.dk-slide .dk-body>.dk-grid{grid-template-columns:repeat(auto-fit,minmax(24cqi,1fr));gap:1.8cqi}
.dk-slide .dk-flow{grid-template-columns:repeat(4,minmax(0,1fr));gap:1.6cqi}.dk-slide .dk-flow b{font-size:1.5cqi}
.dk-slide .dk-feature{align-content:center}.dk-slide .dk-feature__words p,.dk-slide .dk-points{font-size:1.45cqi}.dk-slide .dk-foot__n::before{content:counter(dk)}
.dk-slide .dk-feature__words:has(.dk-points){gap:1cqi}.dk-slide .dk-points{gap:.35cqi;font-size:1.35cqi;line-height:1.35}
.dk-feature:has(.dk-noshot){grid-template-columns:minmax(0,1fr)}.dk-feature:has(.dk-noshot) .dk-feature__words p{font-size:1.9cqi;max-width:44em}.dk-noshot{display:none}
</style></head><body><div class="dk-deck">${slides.join('').replace(/src="\/(deck|brand)\//g, `src="${pub}/$1/`).replace(/ loading="lazy"/g, '')}</div></body></html>`);
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  // a slide with too many words is set smaller, never cut
  await page.$$eval('.dk-slide__in', (els) => { for (const e of els) for (let z = 0.95; z > 0.7 && e.scrollHeight > e.clientHeight + 2; z -= 0.05) for (const w of e.querySelectorAll('.dk-feature__words, .dk-body')) w.style.zoom = z; });
  const cut = await page.$$eval('.dk-slide__in', (els) => els.filter((e) => e.scrollHeight > e.clientHeight + 2).map((e) => e.parentElement.getAttribute('aria-label')));
  if (cut.length) { console.error(`${name}: text runs off ${cut.join('; ')}`); process.exitCode = 1; }
  await page.pdf({ path: join(out, `${name}.pdf`), width: '1280px', height: '720px', printBackground: true, tagged: true });
  await page.close();
  rmSync(file);
  console.log(`${name}.pdf: ${slides.length} slides`);
}
await browser.close();
