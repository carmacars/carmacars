// REQ-1450: in Safari on the iPhone Simulator a finger on a long drop-down opens our searchable list, not Apple's picker.
// The live car application page is only opened and tapped. The portals run on the local site: a small proxy in front of it
// adds a script that signs a seeded person in, walks the portal until a page has a long list and names that list "TAPME",
// and the Xcode test (gestures/Gestures.swift, on Safari) taps it. Pictures and result.json go to --out.
import { execFileSync } from 'node:child_process';
import { createServer, request } from 'node:http';
import { request as secure } from 'node:https';
import { mkdirSync, writeFileSync } from 'node:fs';
import { touch } from './fingers.mjs';
import { sim, sleep } from './sim-app.mjs';
import { account, PEOPLE, PW, sql } from './local-people.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const udid = arg('udid'); const out = arg('out', 'build/tour'); mkdirSync(out, { recursive: true });
const SITE = 3000; const PORT = 3001;

// what the page does for the walk; it asks what to do each time a page is ready
const inPage = `(async()=>{
// what the page saw of each touch, for a tap that opens Apple's picker instead
for(const t of ['touchstart','touchend','touchcancel','mousedown','focusin','click'])addEventListener(t,e=>{if(t==='focusin'&&e.target.tagName!=='SELECT'&&!e.target.closest?.('dialog.ssel'))return;fetch('/__sim/ev',{method:'POST',body:t+':'+e.target.tagName+(e.cancelable?'':'(cannot stop)')+(e.defaultPrevented?'(stopped)':'')})},{passive:true});
const w=(ms)=>new Promise(r=>setTimeout(r,ms));
const say=async(o)=>(await fetch('/__sim',{method:'POST',body:JSON.stringify(o)})).json();
await w(2500);
const long=()=>(document.querySelectorAll('details:not([open])').forEach(d=>d.open=true),0)||[...document.querySelectorAll('select')].find(s=>!s.disabled&&!s.multiple&&s.options.length>5&&s.getBoundingClientRect().height>0&&s.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
const links=()=>[...document.querySelectorAll('a[href^="/"]')].map(a=>a.getAttribute('href'));
const set=(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}))};
for(;;){const s=long();const n=await say({at:location.pathname,links:links(),found:s?s.options.length:0});
if(n.goto){location.href=n.goto;return}
if(n.signin){const e=document.querySelector('input[type=email]'),p=document.querySelector('input[type=password]');set(e,n.signin.email);set(p,n.signin.password);await w(300);p.form.requestSubmit();await w(6000);continue}
if(n.mark){document.querySelectorAll('dialog[open]').forEach(d=>d.close());const t=long();t.setAttribute('aria-label','TAPME');t.scrollIntoView({block:'center'});await say({marked:true});return}
await w(1000)}})()`;

let want = () => ({}); const jar = new Map(); let seenEvents = [];
createServer((req, res) => {
  if (req.url === '/__sim.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(inPage); }
  if (req.url === '/__sim/ev') { let b = ''; req.on('data', (d) => { b += d; }); return req.on('end', () => { seenEvents.push(b); res.end(); }); }
  if (req.url === '/__sim') { let b = ''; req.on('data', (d) => { b += d; }); return req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(want(JSON.parse(b)))); }); }
  // the proxy keeps the sign-in: Safari drops a Secure cookie on a plain local address
  const headers = { ...req.headers, host: `localhost:${SITE}`, 'accept-encoding': 'identity', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
  if (headers.origin) headers.origin = `http://localhost:${SITE}`;
  if (headers.referer) headers.referer = headers.referer.replace(`:${PORT}`, `:${SITE}`);
  const up = request({ port: SITE, path: req.url, method: req.method, headers }, (r) => {
    for (const c of r.headers['set-cookie'] ?? []) { const [k, ...v] = c.split(';')[0].split('='); if (v.join('=')) jar.set(k, v.join('=')); else jar.delete(k); }
    const head = { ...r.headers }; delete head['set-cookie']; delete head['content-security-policy']; delete head['strict-transport-security'];
    if (head.location) head.location = head.location.replace(`http://localhost:${SITE}`, '');
    if (!String(head['content-type']).startsWith('text/html')) { res.writeHead(r.statusCode, head); return r.pipe(res); }
    const bits = []; r.on('data', (d) => bits.push(d)); r.on('end', () => { delete head['content-length']; res.writeHead(r.statusCode, head); res.end(Buffer.concat(bits).toString().replace('</body>', '<script src="/__sim.js"></script></body>')); });
  });
  up.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(up);
}).listen(PORT);

// the live application page passed through, so it can say what it saw of the tap too: pages and files are only read
createServer((req, res) => {
  if (req.url === '/__diag.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(inPage.slice(0, inPage.indexOf('const w=')) + '})()'); }
  if (req.url === '/__sim/ev') { let b = ''; req.on('data', (d) => { b += d; }); return req.on('end', () => { seenEvents.push(b); res.end(); }); }
  if (req.method !== 'GET') { res.writeHead(204); return res.end(); }
  secure({ host: 'carmacars.ca', path: req.url, headers: { 'user-agent': req.headers['user-agent'] ?? '', accept: req.headers.accept ?? '*/*', 'accept-encoding': 'identity' } }, (r) => {
    const head = { ...r.headers }; delete head['content-security-policy']; delete head['strict-transport-security']; delete head['set-cookie'];
    if (!String(head['content-type']).startsWith('text/html')) { res.writeHead(r.statusCode, head); return r.pipe(res); }
    const bits = []; r.on('data', (d) => bits.push(d)); r.on('end', () => { delete head['content-length']; res.writeHead(r.statusCode, head); res.end(Buffer.concat(bits).toString().replace('</body>', '<script src="/__diag.js"></script></body>')); });
  }).on('error', () => { res.writeHead(502); res.end(); }).end();
}).listen(3002);

process.env.TEST_RUNNER_APP = 'com.apple.mobilesafari';
const open = (url) => sim('openurl', udid, url);
open('https://carmacars.ca/'); await sleep(8000);
const f = await touch(udid);
const results = [];
// each result is sent at once: a Mac that drops out loses its log and its pictures
const send = () => { try { execFileSync('bash', ['scripts/tour-shots.sh', `safari-${process.env.GITHUB_RUN_ID}`], { stdio: 'ignore', timeout: 180000 }); } catch { console.log('pictures not sent yet'); } };
const say = (r) => { results.push(r); console.log(JSON.stringify(r)); writeFileSync(`${out}/result.json`, JSON.stringify(results, null, 1)); send(); };
/** taps the control read as `has` and says whether our list's search box came up */
async function tapAndLook(who, has, where) {
  await f.allow().catch(() => {}); for (const l of ['Not Now', 'Not now']) await f.press({ label: l }).catch(() => {});
  seenEvents = [];
  const hit = await f.control(has); await sleep(2000);
  const ours = hit.ok && await f.there('Type to search');
  await f.shot(`${out}/${who}.jpg`);
  if (!ours) writeFileSync(`${out}/${who}-tree.txt`, (await f.tree()) ?? '');
  say({ who, where, tapped: !!hit.ok, ourList: !!ours, saw: seenEvents.join(' ') });
}
for (const l of ['Continue', 'Not Now']) await f.press({ label: l });
// a busy Mac is slow to run a page's script: give it a minute, or the tap meets a page that is not ready
open('https://carmacars.ca/list-your-car/apply'); await sleep(60000);
await f.shot(`${out}/public-page.jpg`);
await tapAndLook('public', 'Make', 'https://carmacars.ca/list-your-car/apply');
// a second tap on the same page, after the first list is put away
await f.tap(20, 200); await sleep(3000); await tapAndLook('public-again', 'Make', 'https://carmacars.ca/list-your-car/apply');
open('http://localhost:3002/list-your-car/apply'); await sleep(45000); await tapAndLook('public-watched', 'Make', 'live page passed through');

// pages that hold a long list, looked at first
const FIRST = { owner: ['/owner/vehicles/add', '/owner/profile'], renter: ['/account/profile', '/account/incident'] };
for (const who of ['visitor', 'sales', 'renter']) {
  try {
    jar.clear();
    if (who === 'visitor') {
      // the same application page on the local copy, where the page can say what it saw of the tap
      let marked = false; want = (m) => { if (m.marked) { marked = true; return {}; } return m.found ? { mark: true } : {}; };
      open(`http://localhost:${PORT}/list-your-car/apply`);
      for (let i = 0; i < 180 && !marked; i++) await sleep(1000);
      await sleep(5000); await tapAndLook(who, 'TAPME', '/list-your-car/apply'); continue;
    }
    const email = await account(who);
    const queue = [...(FIRST[who] ?? []), PEOPLE[who].start]; const seen = new Set(); let signed = false; let found = null; let marked = false; let over = false;
    want = (m) => {
      if (m.marked) { marked = true; return {}; }
      if (!signed) { if (!m.at.startsWith('/sign-in')) return { goto: '/sign-in' }; signed = true; return { signin: { email, password: PW } }; }
      if (m.at.startsWith('/sign-in')) return { goto: queue.shift() ?? '/' };
      seen.add(m.at);
      if (found || (m.found && m.at.startsWith(PEOPLE[who].start))) { found = m.at; return { mark: true }; }
      for (const l of m.links ?? []) { const p = l.split(/[?#]/)[0]; if (p.startsWith(PEOPLE[who].start) && !/logout|sign-out/.test(p) && !seen.has(p) && !queue.includes(p)) queue.push(p); }
      let next; while ((next = queue.shift()) && seen.has(next));
      if (!next || seen.size > 30) { over = true; return {}; }
      seen.add(next); return { goto: next };
    };
    open(`http://localhost:${PORT}/sign-in?sim=${who}`);
    for (let i = 0; i < 300 && !marked && !over; i++) await sleep(1000);
    if (!marked) { await f.shot(`${out}/${who}.jpg`); say({ who, where: [...seen].join(' '), tapped: false, ourList: false, noList: over, note: over ? 'no page of this portal showed a long list' : 'the walk did not finish' }); continue; }
    await sleep(2500);
    await tapAndLook(who, 'TAPME', found);
    open(`http://localhost:${PORT}/about?after=${who}`); await sleep(3000);
  } catch (e) { say({ who, tapped: false, ourList: false, note: String(e.message).slice(0, 300) }); }
}
await f.stop(); await sql.end();
process.exit(results.every((r) => r.ourList || r.noList) ? 0 : 1);
