// What a person would call broken on one page at one size. Every function here runs inside the page.
export function look(full) {
  const out = []; const say = (k, t, e) => { if (out.filter((x) => x.k === k).length < 5) out.push({ k, t: String(t).replace(/\s+/g, ' ').slice(0, 140), at: e ? (() => { const n = e.closest('[id],[data-testid],[class]') || e; return `${n.tagName.toLowerCase()}${n.id ? '#' + n.id : n.className && typeof n.className === 'string' ? '.' + n.className.split(/\s+/).slice(0, 2).join('.') : ''}`; })() : '' }); };
  const W = innerWidth; const vis = (e) => (e.checkVisibility ? e.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) : e.offsetParent !== null);
  const de = document.documentElement; if (de.scrollWidth > de.clientWidth + 1) { const wide = [...document.body.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); if (!(r.right > W + 1 && r.width > 0 && vis(e))) return false; for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) if (getComputedStyle(x).overflowX !== 'visible') return false; return true; }); say('wider than screen', `${de.scrollWidth - de.clientWidth} px: ${wide.at(-1)?.textContent?.trim().slice(0, 50) ?? ''}`, wide.at(-1)); }
  const txt = []; const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const range = document.createRange(); const fixedOf = (e) => { for (let x = e; x && x !== document.body; x = x.parentElement) { const p = getComputedStyle(x).position; if (p === 'fixed' || p === 'sticky') return x; } return null; };
  while (walk.nextNode()) {
    const n = walk.currentNode; const t = n.nodeValue.trim(); const e = n.parentElement; if (!t || !e || /^(SCRIPT|STYLE|NOSCRIPT|OPTION|TEXTAREA|TITLE)$/.test(e.tagName) || e.closest('svg,[aria-hidden=true],dialog:not([open])') || !vis(e)) continue;
    range.selectNodeContents(n); const rs = [...range.getClientRects()].filter((r) => r.width > 2 && r.height > 4); if (!rs.length) continue;
    // clipped to nothing (screen-reader text) or cut by a box
    let cut = null; let gone = false; let clipX = null; for (let x = e; x && x !== document.body; x = x.parentElement) { const s = getComputedStyle(x); if (s.clipPath !== 'none' && s.clipPath.includes('inset(50%')) { gone = true; break; } if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const b = x.getBoundingClientRect(); if (b.width < 3 || b.height < 3) { gone = true; break; } const r = rs[0]; if (r.right <= b.left + 1 || r.left >= b.right - 1 || r.bottom <= b.top + 1 || r.top >= b.bottom - 1) { gone = true; break; } if (s.textOverflow === 'ellipsis' || s.webkitLineClamp?.match(/\d/)) { cut = false; } if (cut === null && s.overflowX === 'hidden' && s.textOverflow !== 'ellipsis' && !s.webkitLineClamp?.match(/\d/) && r.right > b.right + 2 && r.left < b.right - 4) cut = x; if (!clipX && /auto|scroll/.test(s.overflowX)) clipX = x; } }
    if (gone) continue; if (cut && !clipX) say('cut text', t, e);
    if (/\bundefined\b|\bNaN\b|\[object |\{\{|lorem ipsum|\bTODO\b|STAND-IN/i.test(t) || (/localhost/i.test(t) && !/^localhost$|^127\./.test(location.hostname))) say('odd words', t, e);
    { const nums = (c) => (/^rgba?\(/.test(c) ? (c.match(/[\d.]+/g) ?? []).map(Number) : null); const fg = nums(getComputedStyle(e).color); let bg = null; for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x); if (s.backgroundImage !== 'none' || s.backgroundClip === 'text' || +s.opacity < 1 || /fixed|absolute/.test(s.position) && (nums(s.backgroundColor)?.[3] ?? 1) < 1) { bg = null; break; } const c = nums(s.backgroundColor); if (!c) break; if ((c[3] ?? 1) > 0.95) { bg = c; break; } if ((c[3] ?? 1) > 0) break; }
      if (fg && bg && (fg[3] ?? 1) > 0.95 && !e.closest('button:disabled,[aria-disabled=true],[aria-selected=true],[aria-current],[aria-pressed=true]')) { const l = (c) => c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0); const [a, b] = [l(fg), l(bg)].sort((x, y) => y - x); if ((a + 0.05) / (b + 0.05) < 2) say('words nearly invisible', t, e); } }
    if (!clipX) for (const r of rs) txt.push({ r, e, t, f: fixedOf(e) });
  }
  // two pieces of text drawn over each other
  txt.sort((a, b) => a.r.top - b.r.top); const hits = new Set();
  for (let i = 0; i < txt.length; i++) for (let j = i + 1; j < txt.length && txt[j].r.top < txt[i].r.bottom - 5; j++) {
    const a = txt[i]; const b = txt[j]; if (a.e === b.e || a.f !== b.f) continue; const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left); const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (w < 6 || h < Math.min(a.r.height, b.r.height) * 0.45) continue; const key = a.t.slice(0, 20) + b.t.slice(0, 20); if (hits.has(key)) continue; hits.add(key);
    const y0 = scrollY; const cx = Math.max(a.r.left, b.r.left) + w / 2; const cy = Math.max(a.r.top, b.r.top) + h / 2 + y0; scrollTo({ top: cy - innerHeight / 2, behavior: 'instant' }); const el = document.elementsFromPoint(cx, cy - scrollY); scrollTo({ top: y0, behavior: 'instant' });
    const top = (e) => el.findIndex((x) => x === e || e.contains(x)); if (top(a.e) >= 0 && top(b.e) >= 0) { const lo = Math.min(top(a.e), top(b.e)); const hi = Math.max(top(a.e), top(b.e)); const solid = el.slice(lo, hi).some((x) => { const c = getComputedStyle(x).backgroundColor; return !/rgba\(.*, 0\)|transparent/.test(c); }); const fading = (e) => { for (let x = e; x; x = x.parentElement) if (+getComputedStyle(x).opacity < 0.99) return true; return false; }; if (!solid && !fading(a.e) && !fading(b.e)) say('text over text', `"${a.t.slice(0, 45)}" / "${b.t.slice(0, 45)}"`, b.e); }
  }
  // the filled marker behind the chosen tab: a marker measured before the letters arrived stands beside its tab
  for (const m of document.querySelectorAll('.mo-tab-ind')) { const c = m.parentElement.querySelector(':scope > :is([aria-current]:not([aria-current="false"]),[aria-selected="true"],[aria-pressed="true"],.is-on,.is-active)'); if (!c || !vis(c)) continue;
    const a = m.getBoundingClientRect(); const b = c.getBoundingClientRect(); if (Math.abs(a.left - b.left) > 3 || Math.abs(a.right - b.right) > 3 || Math.abs(a.top - b.top) > 3) say('the marker stands beside the chosen tab', c.textContent, c); }
  // buttons: outside the screen, touching each other, words outside
  const bs = [...document.querySelectorAll('button,a[class*=btn],[role=button],a.button,input[type=submit]')].filter((e) => vis(e) && !e.closest('[aria-hidden=true]')).map((e) => ({ e, r: e.getBoundingClientRect() })).filter((x) => x.r.width > 8 && x.r.height > 8);
  const unseen = (n) => { for (let x = n.parentElement; x; x = x.parentElement) { const q = x.getBoundingClientRect(); if (q.width <= 2 || q.height <= 2 || getComputedStyle(x).textOverflow === 'ellipsis' || +getComputedStyle(x).opacity < 0.1) return true; if (x.matches('button,a,[role=button]')) break; } return false; }; // read out, not shown
  const seenRects = (e) => { const out = []; const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); while (w.nextNode()) { if (!w.currentNode.data.trim() || unseen(w.currentNode)) continue; range.selectNodeContents(w.currentNode); out.push(...range.getClientRects()); } return out; };
  for (const { e, r } of bs) { const far = seenRects(e).filter((q) => q.width > 2); if (far.some((q) => q.right > r.right + 2 || q.left < r.left - 2) && getComputedStyle(e).overflowX !== 'hidden' && e.textContent.trim() && e.clientWidth > 20 && !e.querySelector('svg,[class*=badge],[class*=dot],[class*=count]')) say('words wider than button', e.textContent.trim(), e); }
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { const a = bs[i]; const b = bs[j]; if (a.e.contains(b.e) || b.e.contains(a.e) || a.e.parentElement !== b.e.parentElement) continue; const sa = getComputedStyle(a.e); const solid = (s) => !/rgba\(.*, 0\)|transparent/.test(s.backgroundColor) || parseFloat(s.borderTopWidth) > 0; if (!solid(sa) || !solid(getComputedStyle(b.e))) continue; const gx = Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right); const gy = Math.max(a.r.top, b.r.top) - Math.min(a.r.bottom, b.r.bottom); const tab = a.e.getAttribute('role') === 'tab' || a.e.getAttribute('aria-pressed') !== null; if (!tab && a.r.width > 30 && b.r.width > 30 && ((gy < -8 && gx < 3 && gx > -40) || (gx < -8 && gy < 3 && gy > -30))) say('buttons touch', `${a.e.textContent.trim().slice(0, 30)} | ${b.e.textContent.trim().slice(0, 30)}`, a.e); }
  for (const i of document.images) if (i.complete && !i.naturalWidth && i.currentSrc && vis(i) && i.getBoundingClientRect().width > 4) say('broken picture', i.currentSrc.slice(-90), i);
  // a table wider than its box hides its last column: on a computer the buttons in it are never found
  if (innerWidth >= 1280) for (const t of document.querySelectorAll('table')) { let w = t.parentElement; while (w && !/auto|scroll/.test(getComputedStyle(w).overflowX)) w = w.parentElement; if (!w || w.scrollWidth <= w.clientWidth + 8 || !vis(t) || w.scrollLeft > 4) continue;
    const b = [...t.querySelectorAll('tbody tr > :last-child :is(button, a[href], summary)')].find((x) => vis(x)); if (b && b.getBoundingClientRect().left > w.getBoundingClientRect().right - 8) say('a table hides its buttons at the right', (b.textContent || '').trim().slice(0, 30)); }
  if (full) { const h1 = [...document.querySelectorAll('h1')].filter(vis).length; if (!h1) say('no title', document.title); if (document.body.innerText.trim().length < 60) say('empty page', document.body.innerText.trim()); }
  return out;
}
/** at the very end of the page: what a floating button still covers there can never be read or pressed */
export function bottom() {
  scrollTo({ top: 1e7, behavior: 'instant' }); const out = []; const fx = [...document.querySelectorAll('body *')].filter((e) => getComputedStyle(e).position === 'fixed' && e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })).map((e) => ({ e, r: e.getBoundingClientRect() })).filter((x) => x.r.width > 20 && x.r.height > 20 && x.r.top > 4 && x.r.width * x.r.height < innerWidth * innerHeight * 0.5);
  for (const c of document.querySelectorAll('a[href],button,input,p,li')) { if (c.closest('dialog[open]') /* an open window lies over everything */ || fx.some((f) => f.e.contains(c)) || !c.checkVisibility?.({ opacityProperty: true })) continue; const r = c.getBoundingClientRect(); if (r.width < 5 || !c.textContent.trim() || r.top > innerHeight || r.bottom < 0) continue; let own = false; for (let x = c.parentElement; x && x !== document.body; x = x.parentElement) if (x.scrollHeight > x.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(x).overflowY)) { own = true; break; } if (own) continue; /* a list that scrolls in its own frame */ const range = document.createRange(); range.selectNodeContents(c); const t = [...range.getClientRects()]; for (const f of fx) if (t.some((q) => Math.min(q.right, f.r.right) - Math.max(q.left, f.r.left) > 8 && Math.min(q.bottom, f.r.bottom) - Math.max(q.top, f.r.top) > 6)) { if (out.length < 3) out.push({ k: 'covered at the end of the page', t: `"${c.textContent.trim().replace(/\s+/g, ' ').slice(0, 50)}" by "${f.e.textContent.trim().replace(/\s+/g, ' ').slice(0, 30)}"`, at: '' }); break; } }
  scrollTo({ top: 0, behavior: 'instant' }); return out;
}

/** Boxes an iPhone zooms into when they are tapped (words under 16 px): the page then stays zoomed in and runs off the screen. */
export function zoomers() {
  const out = []; const meta = document.querySelector('meta[name=viewport]')?.content ?? '';
  if (!/width=device-width/.test(meta)) out.push({ k: 'page is not made for a phone', t: meta.slice(0, 80) || 'no viewport line', at: 'meta' });
  if (/maximum-scale=1(?![.\d])|user-scalable=(no|0)/.test(meta)) out.push({ k: 'page cannot be zoomed by hand', t: meta.slice(0, 80), at: 'meta' });
  for (const e of document.querySelectorAll('input,select,textarea')) {
    if (/^(hidden|checkbox|radio|range|file|color|submit|button|image|reset)$/.test(e.type) || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || e.getBoundingClientRect().width < 3) continue;
    const px = parseFloat(getComputedStyle(e).fontSize); if (px < 15.9) out.push({ k: 'an iPhone zooms in on this box', t: `${px} px`, at: (e.getAttribute('aria-label') || e.labels?.[0]?.textContent || e.name || e.id || e.placeholder || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 60) });
  }
  return out;
}
/** Scrolls to the end the way a finger does, and says when the page cannot be scrolled, jumps back or never ends. */
export async function scrollAll() {
  const out = []; const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const el = document.scrollingElement; const open = document.querySelector('dialog[open],[aria-modal=true]');
  if (el.scrollHeight > innerHeight + 60 && !open) {
    let last = -1; let steps = 0;
    for (; steps < 60; steps++) { el.scrollBy({ top: innerHeight * 0.8, behavior: 'instant' }); await wait(60); if (Math.abs(el.scrollTop - last) < 2) break; if (el.scrollTop < last - 40) { out.push({ k: 'the page jumps back while scrolling', t: '', at: 'page' }); break; } last = el.scrollTop; }
    const end = el.scrollTop; if (end < 20) out.push({ k: 'the page does not scroll', t: `${el.scrollHeight - innerHeight} px out of reach`, at: 'page' });
    await wait(350); if (el.scrollTop < end - 60 && el.scrollHeight > end) out.push({ k: 'the page jumps back after scrolling', t: '', at: 'page' });
    for (const i of document.images) if (i.complete && !i.naturalWidth && i.currentSrc && i.checkVisibility() && i.getBoundingClientRect().width > 4) out.push({ k: 'broken picture', t: i.currentSrc.slice(-90), at: 'img' });
  }
  // lists and windows that scroll by themselves
  for (const e of [...document.querySelectorAll('body *')].filter((x) => x.scrollHeight > x.clientHeight + 20 && x.clientHeight > 60 && /auto|scroll/.test(getComputedStyle(x).overflowY) && x.checkVisibility()).slice(0, 8)) { const y = e.scrollTop; e.scrollTop = 1e6; await wait(30); if (e.scrollTop < 5 && y < 5) out.push({ k: 'a list does not scroll', t: e.textContent.trim().slice(0, 40), at: e.className?.toString().slice(0, 40) ?? '' }); e.scrollTop = y; }
  el.scrollTo({ top: 0, behavior: 'instant' }); return out;
}
