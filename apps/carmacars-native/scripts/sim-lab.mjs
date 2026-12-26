// REQ-1450, thrown away after use: which way of stopping Apple's picker works in iPhone Safari. One small page per way,
// a real tap on each, and what the page saw.
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { touch } from './fingers.mjs';
import { sim, sleep } from './sim-app.mjs';

const udid = process.argv[2]; const out = 'build/tour'; mkdirSync(out, { recursive: true });
const WAYS = ['now', 'nopointer', 'touchstart', 'nopointer-bare'];
const page = (way) => `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><style>select{font-size:16px;width:100%;height:48px}label{display:block;margin-top:120px;cursor:pointer}
dialog{width:90%}${way.startsWith('nopointer') ? 'select{pointer-events:none}' : ''}</style>
${way === 'nopointer-bare' ? '<p>Make</p><div style="cursor:pointer">' : '<label><span>Make</span>'}<select aria-label=TAPME><option>Choose</option>${'Acura Audi BMW Buick Dodge Ford Honda Kia'.split(' ').map((m) => `<option>${m}</option>`).join('')}</select>${way === 'nopointer-bare' ? '</div>' : '</label>'}
<dialog><input type=search placeholder="Type to search"></dialog>
<script>
const way='${way}',s=document.querySelector('select'),d=document.querySelector('dialog'),log=[];let from,pressed;
const note=(e,x)=>{log.push(e.type+':'+e.target.tagName+(e.cancelable?'':'(!c)')+(x||''));fetch('/log?way='+way,{method:'POST',body:log.join(' ')})};
for(const t of ['pointerdown','touchstart','touchend','mousedown','focus','click','input','change'])document.addEventListener(t,note,true);
const at=(x,y)=>{const r=s.getBoundingClientRect();return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom};
const open=()=>{if(!d.open){d.showModal();note({type:'OPENED',target:d,cancelable:true})}};
const mine=(e,p)=>way.startsWith('nopointer')?at(p.clientX,p.clientY):e.target===s;
document.addEventListener('touchstart',e=>{const t=e.touches[0];from={x:t.clientX,y:t.clientY};if(way==='touchstart'&&e.target===s)e.preventDefault()},{capture:true,passive:false});
document.addEventListener('touchend',e=>{const t=e.changedTouches[0];if(mine(e,t)&&Math.hypot(t.clientX-from.x,t.clientY-from.y)<10){e.preventDefault();open()}},{capture:true,passive:false});
if(!way.startsWith('nopointer')){document.addEventListener('mousedown',e=>{if(e.target===s){e.preventDefault();if(way==='now')s.focus()}},true);document.addEventListener('click',e=>{if(e.target===s){e.preventDefault();open()}},true)}
</script>`;
const logs = {};
createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/log') { let b = ''; req.on('data', (d) => { b += d; }); return req.on('end', () => { logs[u.searchParams.get('way')] = b; res.end(); }); }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(page(u.searchParams.get('way') ?? 'now'));
}).listen(3001);

process.env.TEST_RUNNER_APP = 'com.apple.mobilesafari';
sim('openurl', udid, 'http://localhost:3001/'); await sleep(8000);
let f; for (let i = 1; !f; i++) try { f = await touch(udid); } catch (e) { if (i > 3) throw e; await sleep(90000); }
for (const l of ['Continue', 'Not Now']) await f.press({ label: l });
const results = [];
for (const way of WAYS) {
  try {
    sim('openurl', udid, `http://localhost:3001/?way=${way}`); await sleep(5000);
    await f.control('TAPME').catch(() => {}); await sleep(2500);
    await f.shot(`${out}/${way}.jpg`);
    const r = { way, ours: (logs[way] ?? '').includes('OPENED'), saw: logs[way] };
    results.push(r); console.log(JSON.stringify(r)); writeFileSync(`${out}/result.json`, JSON.stringify(results, null, 1));
    // sent at once: a Mac that drops out loses its log and its pictures
    try { execFileSync('bash', ['scripts/tour-shots.sh', `safari-${process.env.GITHUB_RUN_ID}`], { stdio: 'inherit', timeout: 180000 }); } catch (e) { console.log('not sent', String(e.message).slice(0, 200)); }
  } catch (e) { console.log(way, String(e.message).slice(0, 200)); }
}
await f.stop(); process.exit(0);
