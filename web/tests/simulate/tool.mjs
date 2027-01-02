// The simulation: uses one website the way a person would. It opens every page type, scrolls to the end, presses every
// button, tab, menu, switch and link, fills and sends every form, also inside the windows that open, and writes down what
// breaks. Only for a test copy with made-up people: nothing leaves the machine (every request to another server is
// stopped). With { live: true } it only opens, looks and scrolls, and presses nothing.
//   import { simulate } from './tool.mjs'
//   await simulate({ browser, site, name, who, start, within, signIn, out })
import { mkdirSync, writeFileSync } from 'node:fs';
import { bottom, look, scrollAll, zoomers } from './look.mjs';
import { typeOf } from './routes.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const SIZES = { phone: { w: 390, h: 844, touch: true, also: [[320, 568], [768, 1024]] }, computer: { w: 1440, h: 900, touch: false, also: [[1024, 768], [2560, 1300]] } };
const UUID = /[0-9a-f]{8}-[0-9a-f-]{27}/g;
/** The type of a page: its address without ids and numbers. */
export const kind = (p) => { const [a, q = ''] = p.split('#')[0].split('?'); const v = new URLSearchParams(q); const t = v.get('tab') ?? v.get('view'); return a.replace(UUID, 'x').replace(/[^/]*\d[^/]*/g, 'x') + (t ? `?${t}` : ''); };
/** Generated public pages share a type by their first part and depth: one type can have millions of addresses. */
export const family = (p) => { const s = p.split(/[?#]/)[0].split('/').filter(Boolean); return s.length < 2 ? p.split(/[?#]/)[0] : `/${s[0]}/${s.slice(1).map(() => '*').join('/')}`; };
const norm = (t) => String(t ?? '').replace(UUID, 'x').replace(/[\w-]*\d[\w-]*/g, '#').replace(/\s+/g, ' ').trim().slice(0, 90);
let signing = Promise.resolve();
export const keyOf = (f) => [f.page, f.k, norm(f.at), /error|answers|dead link/.test(f.k) ? norm(f.t) : ''].join(' | ');

const SEL = 'button,[role=button],[role=tab],[role=switch],[role=menuitem],[role=menuitemradio],[role=option],[role=combobox],[role=radio],summary,input[type=checkbox],input[type=radio],input[type=submit],select';
// a page that answers 200 and says the record is not this person's: not the page of that type, so never counted as opened
const NOT_THEIRS = /(could not|couldn.t|cannot|can.t) (find|open)|not found|not in your account|no access/i;
const BROKE = /something went wrong(?! ?\?)|application error|could not load|unexpected error|page isn.t available|internal server error|this page could not be/i;
const SKIP = /sign out|log out|sign-out/i; const LATE = /delete|remove|suspend|deactivate|revoke|erase|archive|end access|close (my|the|this) account|cancel (the )?(booking|rental|order|job|request|plan)|turn off|switch off|pause|reset/i;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');

// counts everything a person could notice after a press, so a button that does nothing can be told from one that works
const WATCH = () => {
  window.__act = 0; const hit = () => { window.__act++; };
  new MutationObserver((l) => { if (l.some((m) => m.attributeName !== 'data-zz')) hit(); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  addEventListener('focusin', (e) => { if (e.target.matches?.('input,textarea,select,[contenteditable]')) hit(); }, true);
  for (const e of ['invalid', 'scroll', 'play', 'input', 'change', 'toggle', 'fullscreenchange']) addEventListener(e, hit, true);
  window.print = hit; const o = window.open; window.open = (...a) => { hit(); return o?.apply(window, a) ?? null; };
  try { Object.defineProperty(navigator, 'share', { value: () => { hit(); return Promise.resolve(); }, configurable: true }); } catch { /* fixed by the browser */ }
  try { const w = navigator.clipboard.writeText.bind(navigator.clipboard); navigator.clipboard.writeText = (t) => { hit(); return w(t).catch(() => undefined); }; } catch { /* no clipboard here */ }
  try { const s = window.speechSynthesis.speak.bind(window.speechSynthesis); window.speechSynthesis.speak = (u) => { hit(); return s(u); }; } catch { /* no speech here */ }
};
/** Every control that can be seen, with a name that is the same after the page is opened again. */
const LIST = (sel) => {
  const seen = {};
  const top = [...document.querySelectorAll('dialog')].filter((d) => d.matches(':modal')).pop(); // while a window is open, only what is in it can be pressed
  return [...(top ?? document).querySelectorAll(sel)].filter((e) => !(e.tagName === 'INPUT' && /combobox|searchbox/.test(e.getAttribute('role') ?? '')) && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !e.disabled && e.getAttribute('aria-disabled') !== 'true' && getComputedStyle(e).pointerEvents !== 'none' && e.getBoundingClientRect().width > 1 && !e.closest('[aria-hidden=true],[inert]')).map((e) => {
    const role = e.getAttribute('role') ?? ''; const name = (e.getAttribute('aria-label') || (e.tagName === 'SELECT' || e.tagName === 'INPUT' ? e.labels?.[0]?.textContent : e.textContent) || e.value || e.name || e.title || '').replace(/\s+/g, ' ').trim().replace(/(?<=[a-z])\d+$/i, '').slice(0, 60);
    const t = `${role || e.tagName.toLowerCase()}|${name}|${e.type === 'submit' && e.form ? 'submit' : ''}`; seen[t] = (seen[t] ?? 0) + 1; e.dataset.zz = `${t}#${seen[t]}`;
    return { k: e.dataset.zz, n: seen[t], t, name: name || role || e.tagName.toLowerCase(), tag: e.tagName, type: e.type ?? '', twice: role === 'switch' || e.type === 'checkbox', chosen: ['aria-selected', 'aria-pressed', 'aria-checked'].some((a) => e.getAttribute(a) === 'true') || !!e.getAttribute('aria-current') || (e.type === 'radio' && e.checked), menu: !!e.closest('[role=menu],[role=listbox]'), shared: !e.closest('main,dialog,[role=dialog]') };
  });
};
/** Fills the empty boxes of the form around one button with words that fit them. */
const FILL = (k) => {
  const b = document.querySelector(`[data-zz=${JSON.stringify(k)}]`); const form = b?.form ?? b?.closest('form'); if (!form) return 0; let n = 0;
  const put = (e, v) => { const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value'); d.set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); n++; };
  const day = (d) => new Date(Date.now() + d * 864e5).toLocaleDateString('sv-SE'); let dates = 0;
  for (const e of form.elements) {
    if (e.disabled || e.readOnly || e.tabIndex < 0 || e.closest('[aria-hidden=true]') || !e.checkVisibility?.()) continue; const hint = `${e.name} ${e.id} ${e.placeholder ?? ''} ${e.getAttribute('aria-label') ?? ''} ${e.labels?.[0]?.textContent ?? ''} ${e.autocomplete ?? ''}`.toLowerCase();
    if (e.type === 'checkbox') { if (e.required && !e.checked) { e.click(); n++; } continue; } if (e.type === 'radio') { if (e.required && ![...form.elements].some((x) => x.name === e.name && x.checked)) { e.click(); n++; } continue; }
    if (e.value || /^(hidden|submit|button|file|reset|image|color|range)$/.test(e.type)) continue;
    if (e.tagName === 'SELECT') { const o = [...e.options].find((x) => x.value && !x.disabled); if (o) put(e, o.value); continue; }
    if (e.type === 'email' || /e-?mail/.test(hint)) put(e, 'sim.person@example.test'); else if (e.type === 'tel' || /phone|mobile/.test(hint)) put(e, '416-555-0142');
    else if (e.type === 'date') put(e, day(3 + dates++ * 3)); else if (e.type === 'datetime-local') put(e, `${day(3 + dates++ * 3)}T10:00`); else if (e.type === 'time') put(e, '10:00'); else if (e.type === 'month') put(e, day(30).slice(0, 7)); else if (e.type === 'week') put(e, '2027-W10');
    else if (e.type === 'number' || e.inputMode === 'numeric' || e.inputMode === 'decimal') put(e, String(Math.max(Number(e.min) || 0, 1))); else if (e.type === 'url' || /website|link|url/.test(hint)) put(e, 'https://example.test/page');
    else if (/postal|zip/.test(hint)) put(e, 'M5V 2T6'); else if (/year/.test(hint)) put(e, '2022'); else if (/name/.test(hint)) put(e, 'Sam Sample'); else if (/address|street/.test(hint)) put(e, '100 Sample Street'); else if (/city/.test(hint)) put(e, 'Toronto'); else put(e, 'A few test words'.slice(0, e.maxLength > 0 ? e.maxLength : 99));
  }
  return n;
};
/** Draws in a signature box with the mouse and says when nothing is drawn. */
async function sign(page) {
  const c = page.locator('canvas:visible').filter({ has: page.locator('xpath=self::canvas') }); const out = [];
  for (let i = 0; i < Math.min(await c.count().catch(() => 0), 3); i++) {
    const el = c.nth(i); const about = await el.evaluate((e) => `${e.getAttribute('aria-label') ?? ''} ${e.closest('form,dialog,section,fieldset,div')?.textContent ?? ''}`.slice(0, 400)).catch(() => ''); if (!/sign(ature)? |sign here|signature/i.test(about)) continue;
    const pic = () => el.evaluate((e) => { try { return e.toDataURL(); } catch { return 'closed'; } }); const before = await pic(); await el.scrollIntoViewIfNeeded().catch(() => {}); const b = await el.boundingBox(); if (!b || b.width < 40) continue;
    for (const dy of [0.35, 0.6]) { await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * dy); await page.mouse.down(); for (let s = 1; s <= 6; s++) await page.mouse.move(b.x + b.width * (0.2 + s * 0.09), b.y + b.height * (dy + (s % 2 ? 0.1 : -0.1))); await page.mouse.up(); }
    await wait(150); const after = await pic(); if (before !== 'closed' && after === before) out.push({ k: 'the signature box does not draw', t: '', at: 'signature' });
  }
  return out;
}

export async function simulate(o) {
  const { browser, name, who = 'visitor', start = '/', live = false, out = process.env.SIM_OUT ?? 'sim-out', signIn, log = console.log } = o; const site = o.site.replace(/\/$/, ''); const origin = new URL(site).origin;
  const within = new RegExp(o.within ?? '.'); const never = new RegExp(o.never ?? '^/(api|auth|_next|internal|og|sso)\\b|sign-?out|log-?out|\\.\\w{2,7}$', 'i'); const per = o.perKind ?? 2; const maxPages = o.pages ?? 400; const perPage = o.perPage ?? 60;
  const sizes = o.sizes ?? (process.env.SIM_SIZES ?? 'phone,computer').split(','); const minutes = Number(process.env.SIM_MINUTES ?? o.minutes ?? 25); const totals = { name, who, pages: 0, presses: 0, links: 0, faults: [] }; mkdirSync(`${out}/shots`, { recursive: true });
  for (const size of sizes) {
    const S = SIZES[size]; const until = Date.now() + minutes * 60000; const ctx = await browser.newContext({ baseURL: site, viewport: { width: S.w, height: S.h }, hasTouch: S.touch, isMobile: S.touch, locale: 'en-CA', timezoneId: 'America/Toronto', acceptDownloads: true, ignoreHTTPSErrors: true, ...(o.context ?? {}) });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {}); if (!live) await ctx.addInitScript(WATCH);
    if (!live) await ctx.route((u) => /^https?:$/.test(u.protocol) && u.origin !== origin && !/^(localhost|127\.0\.0\.1|\[::1\])$|\.(test|localhost)$/.test(u.hostname), (r) => r.abort('blockedbyclient').catch(() => {}));
    if (live) await ctx.route('**/*', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort('blockedbyclient')).catch(() => {})); // a look writes nothing, not even a visit
    // a portal of hundreds of pages is shared out: part k of n presses its own page types, and after them only reads the links of the others, for more of its own
    const [part, parts] = o.part ?? [0, 1]; const mine = (p) => parts < 2 || [...kind(p)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % parts === part;
    let page = null; let errors = []; let acts = 0; const seenNoise = o.noise ? new RegExp(o.noise) : null; const note = (k, t) => { if (!seenNoise?.test(t)) errors.push({ k, t: t.slice(0, 200) }); };
    const sent = new Map(); const going = new Set(); const over = (q) => going.delete(q);
    const newPage = async () => { const page = await ctx.newPage(); page.setDefaultTimeout(4000);
    page.on('pageerror', async (e) => { /* a portal page answers its not-found inside the stream, and React says so with #419: nothing a person sees */ if (/#419\b/.test(e.message) && await page.evaluate(() => !!document.querySelector('[data-page="not-found"]')).catch(() => false)) return; if (!live || !/failed to fetch|load failed|networkerror/i.test(e.message)) note('script error', e.message); }); page.on('dialog', (d) => { acts++; void d.accept(d.type() === 'prompt' ? 'A few test words' : undefined).catch(() => {}); });
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_BLOCKED_BY_CLIENT|ERR_TUNNEL|cloudflareinsights|challenges\.cloudflare|net::ERR/.test(m.text())) note('console error', m.text()); });
    page.on('request', (q) => { if (/POST|PUT|PATCH|DELETE/.test(q.method()) && q.url().startsWith(origin) && !/beacon|ping/.test(q.resourceType()) && !/\/live_poll|\/filter-use/.test(q.url()) /* a page asking for news, not something sent */) { const k = `${q.method()} ${new URL(q.url()).pathname} ${(q.headers()['next-action'] ?? '').slice(0, 8)} ${(q.postData() ?? '').replace(/-{4,}\w+/g, '').slice(0, 400)}`; const s = k.slice(0, 90); sent.set(s, (sent.get(s) ?? 0) + 1); } });
    page.on('requestfinished', over); page.on('requestfailed', over); page.on('request', (q) => { acts++; if (!/eventsource|websocket|media|ping/.test(q.resourceType())) { going.add(q); setTimeout(over, 8000, q).unref?.(); } }); page.on('download', () => { acts++; }); page.on('filechooser', (f) => { acts++; void f.setFiles({ name: 'sample.png', mimeType: 'image/png', buffer: PNG }).catch(() => {}); });
    page.on('response', (r) => { const s = r.status(); if (s < 400 || !r.url().startsWith(origin) || r.request().isNavigationRequest() || s === 429) return; const m = r.request().method(); if (s >= 500 || m === 'GET') note('server answers with an error', `${s} ${m} ${new URL(r.url()).pathname}`); });
    return page; };
    page = await newPage(); let gone = false; let beat = Date.now(); let swap = null;
    ctx.on('page', (p) => { if (p !== page && !swap) { acts++; void p.close().catch(() => {}); } });
    const res = { name, who, size, pages: [], types: {}, refused: [], kinds: {}, presses: 0, links: 0, forms: 0, faults: [], once: [], stopped: '' }; let current = start; let shots = 0; const layout = new Set(); const lk = (f) => `${f.k}|${norm(f.at)}|${norm(f.t)}`;
    const add = async (list, f, label) => { if (gone && !f.stall) return; const x = { k: f.k, t: f.t ?? '', at: label ?? f.at ?? '', page: kind(current), path: current, who, size }; const key = keyOf(x); if (list.some((y) => keyOf(y) === key)) return; if (list === res.faults && !f.stall && !process.env.SIM_NO_SHOTS && shots++ < 60) { x.shot = `${name}-${who}-${size}-${shots}.jpg`.replace(/[^\w.-]/g, '_'); await page.screenshot({ path: `${out}/shots/${x.shot}`, type: 'jpeg', quality: 55 }).catch(() => {}); } list.push(x); };
    const settle = async (most = 2500, calm = 160) => { beat = Date.now(); const end = Date.now() + most; let since = Date.now(); while (Date.now() < end) { await wait(40); if (going.size) since = Date.now(); else if (Date.now() - since >= calm) return; } };
    const news = async () => { // What's new, a cookie notice or a tour may lie over the page on a first visit
      for (let i = 0; i < 8; i++) { // the button answers once the end was read, and the next update follows
        const x = page.locator('[data-testid=whats-new-dismiss],[data-testid=whats-new] button').last(); if (!await x.isVisible().catch(() => false)) break;
        await page.locator('[data-testid=whats-new-body]').evaluate((e) => { e.scrollTop = e.scrollHeight; e.dispatchEvent(new Event('scroll')); }).catch(() => {}); await x.click({ timeout: 1500 }).catch(() => {}); await wait(250); }
      await page.evaluate(() => { const e = [...document.querySelectorAll('button')].find((x) => /^(accept all|accept|ok|okay|got it|only needed|necessary only|essential only|only essential|decline|reject all|no thanks)$/i.test(x.textContent.trim()) && x.checkVisibility() && x.closest('[class*=cookie i],[id*=cookie i],[data-testid*=cookie i],[class*=consent i],[aria-label*=cookie i]')); e?.click(); }).catch(() => {});
    };
    const open = async (p) => { beat = Date.now(); for (const n of o.forget ?? []) await ctx.clearCookies({ name: n }); const r = await page.goto(site + p, { timeout: 45000 }).catch((e) => (/Download is starting/.test(e.message) ? { status: () => 200, file: true } : { status: () => 0, why: e.message })); await settle(); if (r && !await page.locator('h1').first().isVisible().catch(() => false)) await page.locator('h1').first().waitFor({ timeout: 6000 }).catch(() => {}); /* a slow page still shows its grey bars */ await news(); await noTour(); await noTray(); return { status: r?.status() ?? 200, why: r?.why, file: r?.file || (r?.headers && !/html/.test(r.headers()['content-type'] ?? 'html')) }; };
    // A page that stops answering (a script that never ends, a map that freezes the browser) once held a whole run for five hours. After two minutes
    // without a step it is written down as a fault, its tab is closed and the walk goes on with the next page in a new tab.
    const save = () => writeFileSync(`${out}/${name}-${who}-${size}${parts > 1 ? `-${part}` : ''}.json`, JSON.stringify(res, null, 1)); const within10 = (q) => Promise.race([q, wait(10000)]).catch(() => {});
    const guard = setInterval(() => { if (swap || Date.now() - beat < (o.stall ?? 120000)) return; swap = (async () => { gone = true; await add(res.faults, { k: 'the page stopped answering', t: '', at: res.lastPress ?? 'opening', stall: true }); log(`${name} ${who} ${size}: ${current} stopped answering, going on in a new tab`); save(); const old = page; const next = await Promise.race([newPage(), wait(10000)]).catch(() => null); if (next) page = next; await within10(old.close()); if (!next) { res.stopped = 'the browser stopped answering'; await within10(ctx.close()); } beat = Date.now(); })().finally(() => { swap = null; }); }, Math.min(5000, (o.stall ?? 120000) / 4)); guard.unref?.();
    const list = () => page.evaluate(LIST, SEL).catch(() => []); const at = (k) => page.locator(`[data-zz=${JSON.stringify(k)}]`).first(); const sees = async (k) => { if (await at(k).isVisible().catch(() => false)) return true; await list(); return at(k).isVisible().catch(() => false); };
    const words = () => page.evaluate(() => document.body.innerText).catch(() => ''); const box = () => page.locator('dialog[open]:not(.gm-card),[role=dialog]:not(.gm-card):visible').last();
    const noTour = async () => { const x = page.locator('.gm-card__x').first(); if (await x.isVisible().catch(() => false)) await x.click({ timeout: 1000 }).catch(() => {}); }; // the guide's card stays on every page until it is closed
    const noTray = async () => { for (const t of ['.akup-tray', '[data-upload-tray]']) { const r = page.locator(`${t} button`).filter({ hasText: /^(remove|discard|dismiss|close)/i }); for (let i = 0; i < 4 && await r.first().isVisible().catch(() => false); i++) await r.first().click({ timeout: 1000 }).catch(() => {}); } }; // a refused upload stays until a person answers it
    const closeBox = async () => { // true when nothing is open any more
      await news(); await noTray();
      await noTour(); for (let i = 0; i < 3; i++) { const d = box(); if (!await d.isVisible().catch(() => false)) return true; await page.keyboard.press('Escape').catch(() => {}); await wait(250); if (!await d.isVisible().catch(() => false)) continue; const c = d.getByRole('button', { name: /close|cancel|not now|done|skip|×|back|dismiss|no thanks|keep/i }).first(); if (await c.isVisible().catch(() => false)) { await c.click({ timeout: 1500 }).catch(() => {}); await wait(300); } }
      return !await box().isVisible().catch(() => false);
    };
    // One at a time: a test copy's stand-in for the sign-in service holds ONE person, and two who sign in at once swap places. A slow copy gets a second try
    const signAgain = async () => { if (!signIn) return; const turn = signing.then(() => signIn(page, ctx)).catch(async () => { await wait(3000); await signIn(page, ctx); }); signing = turn.catch(() => {}); await turn; };
    /** Presses one control that can be seen now, and says what a person would complain about. */
    const press = async (it, filled) => { beat = Date.now(); res.lastPress = it.name;
      const found = []; const el = at(it.k); errors = []; const a0 = acts; const url0 = page.url(); await page.evaluate(() => { window.__act = 0; }).catch(() => {});
      if (filled) { found.push(...await sign(page)); if (!await page.evaluate(FILL, it.k).catch(() => 0) && !found.length) { /* nothing was empty: send it as it is */ } await wait(150); await page.evaluate(() => { window.__act = 0; }).catch(() => {}); }
      const act = async () => { if (it.tag === 'SELECT') { const v = await el.evaluate((e) => [...e.options].find((x) => !x.disabled && x.value !== e.value)?.value ?? null); if (v !== null) await el.selectOption(v, { timeout: 2000 }); return; } if (filled) { sent.clear(); await el.dblclick({ timeout: 2500 }); } else await el.click({ timeout: 2500 }); }; // a hurried person presses Send twice
      // a person scrolls a control out from under a bar that stays on the screen, and closes an open menu: only what is still covered then is a fault.
      // A page that somebody else's work just refreshed (three people are at it) has no such control any more: no fault either
      const again = async (e) => { if (!/intercepts pointer events/.test(e.message)) { if (/Timeout/.test(e.message) && !await sees(it.k)) return; await wait(400); await act(); return; } await page.keyboard.press('Escape').catch(() => {}); await el.evaluate((x) => x.scrollIntoView({ block: 'center', behavior: 'instant' /* a page that glides there is still moving when the finger comes down */ })).catch(() => {}); await wait(300); await act(); };
      try { await act().catch(again); } catch (e) { const m = /<([^>]{0,160})[^\n]*intercepts pointer events/.exec(e.message); if (!m && /Timeout/.test(e.message) && !/resolved to/.test(e.message)) return { found, gone: true }; if (!m && await el.isDisabled().catch(() => false)) return { found, gone: true }; /* an earlier press switched it off: a form that is not filled in yet */ return { found: [{ k: m ? 'covered by another part' : 'cannot be pressed', t: m ? m[1].slice(0, 110) : `${e.message.split('\n')[0].slice(0, 60)} ${/- (element [^\n]*(?:not|outside)[^\n]*|waiting for locator[^\n]*)/.exec(e.message)?.[1] ?? ''}`.trim().slice(0, 120) }], stuck: true }; }
      await wait(120); await settle(1600);
      const moved = page.url() !== url0; let quiet = false; if (!moved && acts === a0 && it.tag !== 'SELECT' && !it.chosen) { await wait(500); quiet = acts === a0 && !(await page.evaluate(() => window.__act).catch(() => 1)); }
      if (filled) for (const [k, n] of sent) if (n > 1) found.push({ k: 'a double press sends it twice', t: k });
      if (quiet) found.push({ k: 'nothing happens when it is pressed', t: '' }); for (const e of errors.splice(0)) found.push(e);
      const t = await words(); if (BROKE.test(t)) found.push({ k: 'the page says it broke', t: BROKE.exec(t)[0] });
      if (page.url().split(/[?#]/)[0] === url0.split(/[?#]/)[0]) { for (const x of await page.evaluate(look, false).catch(() => [])) if (/wider|cut|over text|odd|broken|invisible/.test(x.k) && !layout.has(lk(x))) found.push({ k: `after a press: ${x.k}`, t: x.t, in: x.at }); if (S.touch) for (const x of await page.evaluate(zoomers).catch(() => [])) if (/zooms in/.test(x.k) && !layout.has(lk(x))) found.push({ k: `after a press: ${x.k}`, t: x.t, in: x.at }); const b = await box().boundingBox({ timeout: 300 }).catch(() => null); if (b && (b.width > S.w + 1 || b.x < -1 || b.x + b.width > S.w + 1)) found.push({ k: 'a window runs off the screen', t: `${Math.round(b.x)} ${Math.round(b.width)}` }); }
      return { found, moved };
    };
    /** One picture of every page type, for a person to look at: the whole page, up to three screens of it. */
    const picture = async (type, n = 1) => { await page.evaluate(() => scrollTo(0, 0)).catch(() => {}); await wait(200); const h = Math.min(await page.evaluate(() => document.documentElement.scrollHeight).catch(() => S.h), S.h * 3); mkdirSync(`${out}/pages`, { recursive: true }); await page.screenshot({ path: `${out}/pages/${`${type === '/' ? '/home' : type}${n > 1 ? `_record${n}` : ''}~${who}~${size}`.replace(/[^\w~-]+/g, '_')}.jpg`, type: 'jpeg', quality: 50, scale: 'css', fullPage: true, clip: { x: 0, y: 0, width: S.w, height: h } }).catch(() => {}); };
    /** The other ways a person touches a page: a finger that swipes it and its rows, a long press, a right click, and the Tab key. */
    const hands = async () => {
      const cdp = await ctx.newCDPSession(page).catch(() => null); if (!cdp) return; const at0 = page.url(); errors = [];
      if (S.touch) {
        const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints }).catch(() => {});
        const swipe = async (x, y, dx, dy) => { await touch('touchStart', [{ x, y }]); for (let i = 1; i <= 10; i++) { await touch('touchMove', [{ x: x + dx * i / 10, y: y + dy * i / 10 }]); await wait(16); } await touch('touchEnd', []); };
        // a page that can scroll moves under a finger wherever the finger is put down; one that is stuck there cannot be read
        if (await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 200 && !document.querySelector('dialog[open]'))) for (const y of [0.35, 0.7]) { await page.evaluate(() => scrollTo(0, 0)); await wait(80); const inner = () => page.evaluate(([x, y]) => { let n = scrollY; for (let e = document.elementFromPoint(x, y); e; e = e.parentElement) n += e.scrollTop; return n; }, [S.w / 2, S.h * y]); const a = await inner(); const stuck = async () => { await swipe(S.w / 2, S.h * y, 0, -260); await wait(200); return await page.evaluate(() => scrollY) === 0 && await inner() === a; }; if (await stuck() && await stuck()) await add(res.faults, { k: 'the page does not move under a finger', t: await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return `${e?.tagName.toLowerCase()} ${e?.className?.baseVal ?? e?.className ?? ''}`.slice(0, 80); }, [S.w / 2, S.h * y]), at: `${y * 100}% down` }); }
        const rows = await page.evaluate(() => [...document.querySelectorAll('main *,nav *')].filter((e) => e.scrollWidth > e.clientWidth + 24 && /auto|scroll/.test(getComputedStyle(e).overflowX) && e.clientHeight > 20 && e.checkVisibility() && !e.closest('[aria-hidden=true],[inert]')).slice(0, 4).map((e, i) => { e.dataset.zr = i; return (e.getAttribute('aria-label') || e.className || e.tagName).toString().slice(0, 60); })).catch(() => []);
        for (const [i, n] of rows.entries()) { const e = page.locator(`[data-zr="${i}"]`); await e.evaluate((x) => { x.scrollIntoView({ block: 'center', behavior: 'instant' /* a page that glides there is still moving when the finger comes down */ }); x.scrollLeft = 0; }).catch(() => {}); await wait(120); const b = await e.boundingBox().catch(() => null); if (!b || b.y < 0 || b.y + Math.min(b.height, 60) > S.h) continue; const still = async () => { await swipe(Math.min(b.x + b.width * 0.8, S.w - 12), b.y + Math.min(b.height / 2, 200), -Math.min(160, b.width * 0.5), 0); await wait(200); return !await e.evaluate((x) => x.scrollLeft).catch(() => 1); }; if (await still() && await still()) await add(res.faults, { k: 'a row does not move under a finger', t: '', at: n }); }
      }
      const spot = page.locator('main a[href]:visible, main button:visible').first(); const b = await spot.scrollIntoViewIfNeeded({ timeout: 1000 }).then(() => spot.boundingBox()).catch(() => null);
      if (b) { const x = b.x + b.width / 2; const y = b.y + b.height / 2; if (S.touch) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }).catch(() => {}); await wait(650); await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }).catch(() => {}); } else { await page.mouse.click(x, y, { button: 'right' }).catch(() => {}); await page.keyboard.press('Escape').catch(() => {}); } }
      if (!S.touch) { await page.evaluate(() => { scrollTo(0, 0); document.activeElement?.blur?.(); }).catch(() => {}); let lost = 0; for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab').catch(() => {}); const here = () => page.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const r = e.getBoundingClientRect(); const c = getComputedStyle(e); const shown = e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && r.width > 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; return { shown, ring: c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0 || c.boxShadow !== 'none' || e.matches('input,textarea,select,iframe') || [1, 2, 3, 4, 5].map((n) => { let u = e; while (n-- && u) u = u.parentElement; return u; }).some((u) => { const k = u && getComputedStyle(u); return k && k.outlineStyle !== 'none' && parseFloat(k.outlineWidth) > 0; }) /* the whole row wears the ring */, t: (e.getAttribute('aria-label') || e.textContent || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 50) }; }).catch(() => null); let f = await here(); if (!f) continue; if (!f.shown) { await wait(700); f = await here() ?? f; } /* a page that glides there */ if (!f.shown && ++lost === 2) await add(res.faults, { k: 'the Tab key goes to something that cannot be seen', t: '', at: f.t }); if (f.shown && !f.ring) await add(res.faults, { k: 'the Tab key does not show where it is', t: '', at: f.t }); } }
      for (const e of errors.splice(0)) await add(res.faults, e, 'swipe, long press or Tab'); await cdp.detach().catch(() => {}); if (page.url() !== at0) await open(current); else await page.evaluate(() => { document.activeElement?.blur?.(); scrollTo(0, 0); }).catch(() => {});
    };
    /** Opens the page again and walks back to a control inside a window or menu. */
    const reach = async (it, anew = false) => { await closeBox(); for (const fresh of anew ? [true] : [false, true]) { if (fresh) { await open(current); } let ok = true; for (const k of it.via) { if (!await sees(k)) { ok = false; break; } await at(k).click({ timeout: 2000 }).catch(() => { ok = false; }); await wait(350); if (!ok) break; } if (ok && await sees(it.k)) return true; } return false; };
    try {
      await signAgain(); const queue = [start, ...(o.also ?? [])]; const known = new Set(queue); const seen = new Map(); const fam = new Map(); const often = new Map(); const checked = new Set(); const late = []; const backs = new Set();
      for (const p of o.samples ?? []) if (!known.has(p)) { known.add(p); queue.push(p); }
      // what the code has a page for, and what the copy wrote in its emails and alerts: opened too. One of these that answers "no" to this person is written down, not a fault
      const routes = o.routes ?? []; const soft = new Map(); for (const { p, from } of o.more ?? []) if (!known.has(p) && within.test(p.split(/[?#]/)[0]) && !never.test(p.split(/[?#]/)[0])) { known.add(p); soft.set(p, from); queue.push(p); }
      // a record of this person (/account/bookings/<number>) is opened on EVERY page the code has for it (pay, sign, return), before any row of somebody else
      const theirs = new Map(); const wholeRecord = (p, at) => { const q = p.split(/[?#]/)[0]; const t = typeOf(q, routes); const rs = t.split('/'); const i = rs.findIndex((x) => x.startsWith('[')); if (i < 1 || /\.\.\./.test(rs[i])) return; const head = rs.slice(0, i + 1).join('/'); const val = q.split('/')[i]; const had = theirs.get(head) ?? new Set(); if (had.has(val) || had.size >= 3) return; had.add(val); theirs.set(head, had);
        const all = routes.filter((x) => x === head || (x.startsWith(`${head}/`) && !x.slice(head.length).includes('['))).map((x) => { const y = x.split('/'); y[i] = val; return y.join('/'); }).filter((x) => x !== q && !known.has(x) && within.test(x) && !never.test(x)); for (const x of all) { known.add(x); soft.set(x, 'a record of this person'); } queue.splice(at + 1, 0, ...all); };
      // the person's own portal first: staff of one brand ran out of time on the other portal's pages, which only sent them home
      const portal = (p) => `/${p.split(/[/?#]/)[1] ?? ''}`; if (portal(start) !== '/') { const rest = queue.splice(1); queue.push(...rest.filter((p) => portal(p) === portal(start)), ...rest.filter((p) => portal(p) !== portal(start))); }
      const openSignIn = () => !!signIn && /\/(sign-?in|login)\b/i.test(new URL(page.url()).pathname) && !/sign-?in|login/i.test(current);
      const mix = process.env.SIM_MIX === '1'; // at night: another order each time, so a run that is out of time still gets everywhere in a few nights
      // what the presses made the copy send (a quote, a pay link, a document to sign): those links are asked for again when the list is done
      let asked = 0; const news = () => { if (!o.again || live || asked++ >= 2 || Date.now() > until) return false; for (const { p, from } of o.again()) { const bare = p.split(/[?#]/)[0]; if (!known.has(p) && !res.types[typeOf(bare, routes)] && within.test(bare) && !never.test(bare)) { known.add(p); soft.set(p, from); queue.push(p); } } return true; };
      for (let i = 0; (i < queue.length || (news() && i < queue.length)) && res.pages.length < maxPages + soft.size; i++) { try { if (swap) await swap; gone = false; delete res.lastPress; beat = Date.now();
        if (Date.now() > until) { res.stopped = `time was up with ${queue.length - i} pages left`; break; }
        if (mix && i) { const j = i + Math.floor(Math.random() * (queue.length - i)); [queue[i], queue[j]] = [queue[j], queue[i]]; } if (i && !mine(queue[i])) { const j = queue.findIndex((p, n) => n > i && mine(p)); if (j > 0) [queue[i], queue[j]] = [queue[j], queue[i]]; } const path = queue[i]; const own = mine(path); current = path; errors = []; let r = await open(path); if (openSignIn()) { await signAgain(); r = await open(path); }
        if (!i && signIn) { const to = new URL(page.url()).pathname; if (!within.test(to) || openSignIn()) { res.stopped = `could not sign in: ${start} leads to ${to}`; break; } } // never a quiet run that looked at the sign-in page only
        if (soft.has(path) && (r.status >= 400 || r.status === 0 || openSignIn())) { res.refused.push({ p: path, s: r.status, from: soft.get(path) }); continue; }
        if (soft.has(path) && NOT_THEIRS.test(await page.evaluate(() => [...document.querySelectorAll('h1,h2')].filter((h) => h.checkVisibility?.() ?? true).slice(0, 2).map((h) => h.innerText).join(' ')).catch(() => ''))) { res.refused.push({ p: path, s: 'not this person\'s', from: soft.get(path) }); continue; }
        // sent on to another page (a role without this page lands on Today): that page is looked at under its own address, this one was not opened
        if (i && soft.has(path)) { const to = new URL(page.url()).pathname; if (typeOf(to, routes) !== typeOf(path, routes)) { res.refused.push({ p: path, s: `sent to ${kind(to)}`, from: soft.get(path) }); continue; } }
        const type = typeOf(path, routes); const first = own && !!type && !res.types[type]; if (own && type) res.types[type] = (res.types[type] ?? 0) + 1;
        if (own) { res.pages.push(path); res.kinds[kind(path)] = (res.kinds[kind(path)] ?? 0) + 1; } else if (r.status >= 400 || r.status === 0) continue;
        if (r.status >= 400 || r.status === 0) { await add(res.faults, { k: 'the page answers with an error', t: `${r.status} ${r.why ?? ''}`.slice(0, 90), at: 'page' }); continue; } if (r.file || new URL(page.url()).origin !== origin) continue; // a file, or an address that sends people on to another website: nothing there is ours to judge or press
        let opened = own ? errors.splice(0) : []; const body = await words(); if (own && BROKE.test(body)) opened.push({ k: 'the page says it broke', t: BROKE.exec(body)[0], at: 'page' });
        if (opened.length) { const a = opened.map((x) => x.k + norm(x.t)); errors = []; await open(path); const again = errors.splice(0).map((x) => x.k + norm(x.t)); if (BROKE.test(await words())) again.push(`the page says it broke${norm(BROKE.exec(await words())?.[0])}`); for (const [n, x] of opened.entries()) await add(again.includes(a[n]) ? res.faults : res.once, { ...x, at: x.at ?? 'opening' }); opened = []; }
        // what it links to
        const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => ({ h: a.href, raw: a.getAttribute('href'), t: (a.getAttribute('aria-label') || a.textContent).replace(/\s+/g, ' ').trim().slice(0, 60), down: a.hasAttribute('download') }))).catch(() => []);
        for (const l of links) {
          let u; try { u = new URL(l.h); } catch { await add(res.faults, { k: 'dead link', t: String(l.raw), at: l.t }); continue; } if (u.origin !== origin) continue; const p = u.pathname + u.search;
          if (/^#./.test(l.raw ?? '') && !/^#(!|:)/.test(l.raw) && !await page.evaluate((h) => { const id = decodeURIComponent(h.slice(1)); return id === 'top' || !!document.getElementById(id) || !!document.getElementsByName(id).length; }, l.raw).catch(() => true)) await add(res.faults, { k: 'dead link', t: l.raw, at: l.t });
          if (never.test(u.pathname) || l.down) continue;
          const bare = u.pathname; if (own && !live && !checked.has(bare) && checked.size < (o.links ?? 500)) { checked.add(bare); res.links++; let at0 = ''; const s = await ctx.request.get(site + p, { maxRedirects: 5, timeout: 20000 }).then((x) => { at0 = new URL(x.url()).pathname; return x.status(); }, () => 0); if (s < 400 && at0 && at0 !== bare && /\/(no-access|not-yet|denied|link-expired|sso-refused|not-an-owner)$/.test(at0)) await add(res.faults, { k: 'dead link', t: `this person may not open ${bare}`, at: l.t }); if (s >= 400 && s !== 429) await add(res.faults, { k: 'dead link', t: `${s} ${bare}`, at: l.t }); if (s >= 400) { known.add(p); continue; } }
          if (signIn && within.test(u.pathname)) wholeRecord(p, i); if (!known.has(p) && within.test(u.pathname)) { const kd = kind(p); const n = seen.get(kd) ?? 0; const fm = family(p); const nf = fam.get(fm) ?? 0; if (n < per && (signIn || nf < (o.perFamily ?? 3)) && (!u.search || /[?&](tab|view|show|status|kind|group)=/.test(u.search))) { seen.set(kd, n + 1); fam.set(fm, nf + 1); known.add(p); queue.push(p); } }
        }
        if (!own) continue;
        // the look at every width, and the scroll
        for (const f of await page.evaluate(scrollAll).catch(() => [])) await add(res.faults, f);
        for (const [w, h] of [[S.w, S.h], ...S.also]) { if (w !== S.w) { await page.setViewportSize({ width: w, height: h }); await wait(220); } const l = [...await page.evaluate(look, w === S.w).catch(() => []), ...(w === S.w ? await page.evaluate(bottom).catch(() => []) : []), ...(S.touch && w === S.w ? await page.evaluate(zoomers).catch(() => []) : [])]; for (const f of l) { const k = lk(f); if (layout.has(k)) continue; layout.add(k); await add(res.faults, { ...f, t: w === S.w ? f.t : `${f.t} (at ${w} wide)` }); } }
        await page.setViewportSize({ width: S.w, height: S.h }); if (o.pictures && type && (first || (soft.get(path) === 'a record of this person' && res.types[type] <= 3))) await picture(type, res.types[type]); if (live) continue;
        if (first) await hands(path); if (o.pressed?.has(type)) continue;
        // links under something else can never be pressed
        for (const l of links.slice(0, 120)) { const key = `link|${l.t}`; if (!l.t || (often.get(key) ?? 0) >= 1) continue; often.set(key, 1); const a = page.locator(`a[href=${JSON.stringify(l.raw)}]:visible`).first(); if (!await a.count().catch(() => 0)) continue; const bad = await a.click({ trial: true, timeout: 1500 }).catch(async () => { await a.evaluate((x) => x.scrollIntoView({ block: 'center', behavior: 'instant' /* a page that glides there is still moving when the finger comes down */ })).catch(() => {}); await wait(200); await a.click({ trial: true, timeout: 1500 }); }).then(() => null, (e) => /<([^>]{0,120})[^\n]*intercepts pointer events/.exec(e.message)?.[1] ?? null); if (bad) await add(res.faults, { k: 'covered by another part', t: bad, at: l.t }); }
        await page.evaluate(() => scrollTo(0, 0)).catch(() => {});
        // every control, and what opens from it
        const todo = (await list()).filter((x) => x.n <= 2).map((x) => ({ ...x, via: [] })); const had = new Set(todo.map((x) => x.k)); let done = 0;
        while (todo.length && done < perPage && Date.now() < until && !gone) {
          const it = todo.shift(); if (SKIP.test(it.t) || o.skip && new RegExp(o.skip, 'i').test(it.t)) continue; const lid = `${it.shared ? '' : kind(path)}>${it.via.join('>')}>${it.t}`; if ((often.get(lid) ?? 0) >= (it.shared ? 1 : per)) continue;
          if (LATE.test(it.name) && !it.late) { if (late.length < 80) late.push({ ...it, late: true, path }); continue; }
          if (!it.via.length && await box().isVisible().catch(() => false) && !await closeBox()) { await add(res.faults, { k: 'a window cannot be closed', t: await box().evaluate((d) => `${d.tagName.toLowerCase()} ${d.className} ${d.getAttribute('aria-label') ?? ''}`.trim().slice(0, 90)).catch(() => '') }, res.lastOpen); await open(path); }
          if (page.url() !== site + path && page.url().split(/[?#]/)[0] !== (site + path).split(/[?#]/)[0]) { if (openSignIn()) await signAgain(); await open(path); }
          if (!await sees(it.k) && !await reach(it)) continue;
          const label = it.via.length ? `${it.via.map((k) => k.split('|')[1] || k.split('|')[0]).join(' > ')} > ${it.name}` : it.name; const before = new Set((await list()).map((x) => x.k));
          for (const filled of it.t.endsWith('|submit') ? [false, true] : [false]) {
            if (filled) { res.forms++; if (!await sees(it.k) && !await reach(it)) break; }
            let p = await press(it, filled); if (p.stuck) { if (await reach(it, true)) p = await press(it, filled); } done++; res.presses++; often.set(lid, (often.get(lid) ?? 0) + 1); const lab = filled ? `${label} (filled in)` : label;
            if (p.found.length && !p.stuck) { const one = p.found; const was = page.url(); let two = []; if (await reach(it, true)) { two = (await press(it, filled)).found; } else if (was) await open(path); const keys = two.map((x) => x.k + norm(x.t) + norm(x.in)); for (const x of one) { if (x.in) layout.add(lk({ ...x, k: x.k.replace('after a press: ', ''), at: x.in })); await add(keys.includes(x.k + norm(x.t) + norm(x.in)) ? res.faults : res.once, x, x.in && /^after a press/.test(x.k) ? `${lab}: ${x.in}` : lab); } p.moved = true; }
            else for (const x of p.found) await add(res.faults, x, lab);
            if (p.moved && !p.found.length && !backs.has(kind(path))) { backs.add(kind(path)); errors = []; const had = (await words()).length; await page.goBack({ timeout: 8000 }).catch(() => {}); await settle(); if (had && new URL(page.url()).origin === origin && ((await words()).trim().length < 40 || BROKE.test(await words()))) await add(res.faults, { k: 'the Back button leaves an empty or broken page', t: '' }, lab); errors = []; await open(path); }
            if (!p.moved && it.twice && await sees(it.k)) await at(it.k).click({ timeout: 1500 }).catch(() => {}); // a switch goes back to where it was
            if (!p.moved && it.via.length < 2 && !it.menu) { res.lastOpen = label; const fresh = (await list()).filter((x) => !before.has(x.k) && !had.has(x.k) && x.n <= 2).slice(0, 25); if (fresh.length) todo.unshift(...fresh.map((x) => { had.add(x.k); return { ...x, shared: it.shared, via: [...it.via, it.k] }; })); }
          }
        }
        if (!await closeBox()) await add(res.faults, { k: 'a window cannot be closed', t: await box().evaluate((d) => `${d.tagName.toLowerCase()} ${d.className} ${d.getAttribute('aria-label') ?? ''}`.trim().slice(0, 90)).catch(() => '') }, res.lastOpen);
        if (res.pages.length % 20 === 0) save(); if (res.pages.length % 20 === 0) log(`${name} ${who} ${size}: ${res.pages.length} pages, ${res.presses} presses, ${res.faults.length} faults, ${queue.length - i - 1} pages waiting`); } catch (e) { if (!gone || res.stopped) throw e; } // the rest of a page whose tab was closed
      }
      // what takes something away comes last, so the pages above still had it
      for (const it of late) { if (swap) await swap; gone = false; delete res.lastPress; beat = Date.now(); if (Date.now() > until) break; if ((often.get(it.t) ?? 0) >= 1) continue; often.set(it.t, 1); current = it.path; await open(current); if (openSignIn()) { await signAgain(); await open(current); } if (!await sees(it.k) && !await reach(it)) continue; const p = await press(it, false); res.presses++; for (const x of p.found) await add(/nothing happens|broke|answers|error/.test(x.k) ? res.faults : res.once, x, it.name); if (await box().isVisible().catch(() => false)) { const y = box().getByRole('button').filter({ hasNotText: /close|cancel|keep|no\b|back/i }).last(); if (await y.isVisible().catch(() => false)) { errors = []; await y.click({ timeout: 1500 }).catch(() => {}); await settle(); res.presses++; for (const e of errors.splice(0)) await add(res.faults, e, `${it.name} > yes`); } } }
    } catch (e) { res.stopped = `the run itself stopped: ${String(e.message).split('\n')[0].slice(0, 160)}`; }
    clearInterval(guard); if (swap) await swap; delete res.lastOpen; delete res.lastPress; save(); await ctx.close().catch(() => {});
    totals.pages += res.pages.length; totals.presses += res.presses; totals.links += res.links; totals.faults.push(...res.faults); log(`${name} ${who} ${size}: ${res.pages.length} pages, ${res.presses} presses, ${res.links} links, ${res.faults.length} faults, ${res.once.length} seen once${res.stopped ? `, ${res.stopped}` : ''}`);
  }
  return totals;
}

/** How many addresses each type of generated page has (from the sitemap), and a few of each to open. */
export async function sitemap(site, { files = 400, each = 3 } = {}) {
  const get = async (u) => { try { const r = await fetch(u, { signal: AbortSignal.timeout(30000) }); return r.ok ? await r.text() : ''; } catch { return ''; } }; const base = site.replace(/\/$/, ''); const locs = (x) => [...x.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  const todo = [...(await get(`${base}/robots.txt`)).matchAll(/^sitemap:\s*(\S+)/gim)].map((m) => m[1]); if (!todo.length) todo.push(`${base}/sitemap.xml`); const types = new Map(); let read = 0; let all = 0;
  while (todo.length && read < files) { const part = todo.splice(0, 8); const texts = await Promise.all(part.map((u) => get(base + new URL(u).pathname + new URL(u).search))); read += part.length; for (const x of texts) { const l = locs(x); if (/<sitemapindex/.test(x)) { all += l.length; todo.push(...l); continue; } for (const h of l) { let p; try { p = new URL(h).pathname; } catch { continue; } const f = family(p); const t = types.get(f) ?? { n: 0, some: [] }; t.n++; if (t.some.length < each) t.some.push(p); else if (Math.random() < each / t.n) t.some[Math.floor(Math.random() * each)] = p; types.set(f, t); } } }
  return { files: read, filesInAll: Math.max(all, read), types: Object.fromEntries([...types].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => [k, v])) };
}
