// Read only: loads the live /cars page as an iPhone (WebKit and Chromium), picks a sort and a filter, reloads, and prints
// what the page holds: images and their decoded size, DOM nodes, address writes, navigations, crashes, console errors.
const pw = require('playwright');
const BASE = process.env.BASE || 'https://carmacars.ca';
async function stats(p) {
  return p.evaluate(() => {
    const imgs = [...document.images];
    const loaded = imgs.filter((i) => i.complete && i.naturalWidth > 0);
    const px = loaded.reduce((s, i) => s + i.naturalWidth * i.naturalHeight, 0);
    const res = performance.getEntriesByType('resource');
    const imgRes = res.filter((r) => r.initiatorType === 'img' || /\.(jpe?g|png|webp|avif)/.test(r.name));
    const anims = document.getAnimations ? document.getAnimations().length : -1;
    return { imgs: imgs.length, loaded: loaded.length, decodedMB: Math.round(px * 4 / 1048576), imgRequests: imgRes.length,
      imgKB: Math.round(imgRes.reduce((s, r) => s + (r.transferSize || r.encodedBodySize || 0), 0) / 1024), nodes: document.getElementsByTagName('*').length,
      anims, writes: (window.__w || []).length, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      cards: document.querySelectorAll('.car-card').length, url: location.pathname + location.search };
  });
}
(async () => {
  for (const name of ['webkit', 'chromium']) {
    const b = await pw[name].launch();
    const ctx = await b.newContext({ ...pw.devices['iPhone 13'], ...(name === 'chromium' ? { userAgent: pw.devices['iPhone 13'].userAgent } : {}) });
    await ctx.addInitScript(() => { window.__w = []; for (const k of ['pushState', 'replaceState']) { const o = history[k]; history[k] = function (...a) { window.__w.push(k[0] + ':' + String(a[2]).slice(0, 80)); return o.apply(this, a); }; } });
    const p = await ctx.newPage();
    let navs = 0, crashed = 0; const errs = [];
    p.on('framenavigated', (f) => { if (f === p.mainFrame()) navs++; });
    p.on('crash', () => { crashed++; });
    p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text().slice(0, 160)); });
    p.on('pageerror', (e) => errs.push('pageerror ' + String(e.message).slice(0, 160)));
    const log = async (step) => { try { console.log(name, step, JSON.stringify({ ...(await stats(p)), navs, crashed })); } catch (e) { console.log(name, step, 'stats failed', e.message, { navs, crashed }); } };
    try {
      await p.goto(BASE + '/cars', { waitUntil: 'load', timeout: 60000 }); await p.waitForTimeout(8000); await log('load');
      for (let k = 0; k < 6; k++) { await p.evaluate(() => window.scrollBy(0, 2500)); await p.waitForTimeout(1500); } await log('scrolled');
      console.log(name, 'biggest', JSON.stringify(await p.evaluate(() => [...document.images].filter((i) => i.naturalWidth).sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight).slice(0, 8)
        .map((i) => ({ src: (i.currentSrc || i.src).replace(/^https?:\/\/[^/]+/, '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').slice(0, 110), nat: i.naturalWidth + 'x' + i.naturalHeight, shown: i.clientWidth + 'x' + i.clientHeight, cls: i.className.slice(0, 40), srcset: !!i.srcset, sizes: i.sizes })))));
      console.log(name, 'by kind', JSON.stringify(await p.evaluate(() => { const m = {}; for (const i of document.images) { if (!i.naturalWidth) continue; const k = (i.className || i.parentElement.className || '?').split(' ')[0]; m[k] = m[k] || [0, 0]; m[k][0]++; m[k][1] += Math.round(i.naturalWidth * i.naturalHeight * 4 / 1048576); } return m; })));
      
      await p.goto(BASE + '/cars?cls=suv&sort=price_asc', { waitUntil: 'load', timeout: 60000 }); await p.waitForTimeout(8000); await log('filtered url');
      await p.reload({ waitUntil: 'load', timeout: 60000 }); await p.waitForTimeout(8000); await log('reload');
      await p.waitForTimeout(15000); await log('idle 15s');
    } catch (e) { console.log(name, 'step failed', e.message.slice(0, 200)); await log('after failure'); }
    console.log(name, 'writes', JSON.stringify(await p.evaluate(() => window.__w.slice(0, 12)).catch(() => [])));
    console.log(name, 'errors', JSON.stringify([...new Set(errs)].slice(0, 15)));
    await b.close();
  }
})();
