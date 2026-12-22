// Temporary probe: Airwallex's card window on the live site with a made-up intent. No booking, no card, no submit.
import { createRequire } from 'node:module';
const { chromium, webkit, devices } = createRequire(process.env.PW_FROM || import.meta.url)(process.env.PW_NAME || '@playwright/test');
const runs = [['chromium desktop', chromium, {}], ['webkit desktop', webkit, devices['Desktop Safari']], ['webkit iPhone', webkit, devices['iPhone 14']]];
const H = (u) => { try { const x = new URL(u); return x.host + x.pathname.replace(/[0-9a-f-]{16,}|int_\w+/gi, ':id').slice(0, 80); } catch { return String(u).slice(0, 40); } };
for (const [name, type, dev] of runs) {
  if (process.env.ONLY && !name.startsWith(process.env.ONLY)) continue;
  const b = await type.launch(); const c = await b.newContext(dev); const p = await c.newPage(); const out = new Set();
  try {
    await p.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.log(`CSPV ${e.violatedDirective} ${e.blockedURI}`)));
    p.on('console', (m) => { const t = m.text(); if (t.startsWith('CSPV')) out.add(`csp ${t.split(' ')[1]} ${H(t.split(' ')[2])}`); else if (m.type() === 'error') out.add(`console ${t.replace(/https?:\/\/\S+/g, H).slice(0, 200)}`); });
    p.on('requestfailed', (r) => out.add(`failed ${r.method()} ${H(r.url())} ${r.failure()?.errorText}`));
    p.on('response', (r) => { if (r.status() >= 400) out.add(`http ${r.status()} ${H(r.url())}`); });
    p.on('pageerror', (e) => out.add(`pageerror ${e.message.slice(0, 160)}`));
    await p.goto('https://carmacars.ca/contact', { waitUntil: 'load', timeout: 45000 });
    await p.waitForTimeout(3000); out.add('--- card window');
    const r = await p.evaluate(async () => {
      const t0 = Date.now(); const log = [];
      await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://static.airwallex.com/components/sdk/v1/index.js'; s.onload = ok; s.onerror = () => no(new Error('sdk script')); document.head.append(s); });
      log.push(`sdk ${Date.now() - t0}ms`);
      const A = window.AirwallexComponentsSDK;
      await A.init({ env: 'prod', enabledElements: ['payments'], locale: 'en' }); log.push(`init ${Date.now() - t0}ms`);
      const d = document.createElement('dialog'); const m = document.createElement('div'); d.append(m); document.body.append(d); d.showModal();
      const e = await A.createElement('dropIn', { intent_id: 'int_probe000000000000000000', client_secret: 'probe', currency: 'CAD', autoCapture: true, methods: ['card', 'applepay', 'googlepay'], applePayRequestOptions: { countryCode: 'CA' }, googlePayRequestOptions: { countryCode: 'CA' }, layout: { type: 'accordion' } });
      for (const k of ['ready', 'error']) e.on(k, (v) => log.push(`${k} ${Date.now() - t0}ms ${JSON.stringify(v?.detail?.error ?? '').slice(0, 160)}`));
      e.mount(m); await new Promise((ok) => setTimeout(ok, 20000));
      const f = [...m.querySelectorAll('iframe')].map((x) => `${x.offsetWidth}x${x.offsetHeight}`); return [...log, `frames ${f.join(',')}`];
    }).catch((e) => [`threw ${e.message.slice(0, 200)}`]);
    console.log(`\n== ${name}: ${r.join(' | ')}`);
    for (const f of p.frames()) if (/airwallex/.test(f.url())) console.log(`   frame ${H(f.url())} inputs=${await f.locator('input').count().catch(() => '?')} text="${(await f.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160)}"`);
  } catch (e) { console.log(`== ${name}: ${e.message.slice(0, 200)}`); }
  for (const o of out) console.log('   ' + o);
  await b.close();
}
