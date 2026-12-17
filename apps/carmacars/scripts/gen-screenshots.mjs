// Store screenshots (docs/apps/store-listing.md, "Screenshots plan"): six captioned screens drawn from the app's own
// design tokens (apps/carmacars-native/src/theme.ts) and strings, with example data only (no real renter, plate or photo).
// Replace them with captures from the TestFlight build when you have it (same captions).
//   node scripts/gen-screenshots.mjs <out dir>
// Needs Playwright with Chromium (preinstalled in the cloud container).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] ?? 'store/screenshots';
mkdirSync(out, { recursive: true });

const C = { red: '#D0111B', black: '#0A0A0A', ink: '#111', muted: '#6B6B6B', line: '#E4E4E4', field: '#F6F6F6', ok: '#0B7A3B', okSoft: '#E8F5EC' };
const car = (n, y, p, c) => `<div class="card"><div class="photo" style="background:linear-gradient(135deg,${c},#222)"><span>${n}</span></div><b>${y} ${n}</b><small>From $${p} a day · 5 seats · Automatic</small></div>`;
const tabs = (on) => `<div class="tabs">${['Cars', 'Trips', 'Profile'].map((t) => `<i class="${t === on ? 'on' : ''}">${t}</i>`).join('')}</div>`;
const SCREENS = [
  ['Every car, with real prices.', 'Cars', `<h1>Cars</h1><div class="chips"><i class="on">All</i><i>SUV</i><i>Sedan</i><i>Luxury</i></div>${car('Toyota RAV4', 2023, 79, '#3a4a5a')}${car('Honda Civic', 2022, 59, '#5a3a3a')}${car('BMW X5', 2023, 149, '#2a2a3a')}`],
  ['Send a request. Pay nothing yet.', 'Cars', `<h1>Request to book</h1><div class="f"><label>Pickup</label><p>Sat, Dec 12 · 10:00 AM</p></div><div class="f"><label>Return</label><p>Tue, Dec 15 · 10:00 AM</p></div><div class="f"><label>Pickup or delivery</label><p>Delivery to my address</p></div><div class="btn">Send my request</div><small class="c">You pay nothing until you accept an offer.</small>`],
  ['A real offer from our team.', 'Trips', `<h1>Toyota RAV4</h1><span class="badge">Offered</span><div class="card"><h3>Your offer</h3><div class="p"><span>3 days</span><b>$237.00</b></div><div class="p"><span>HST</span><b>$30.81</b></div><div class="p"><span>Total</span><b>$267.81</b></div><div class="p"><span>Refundable deposit</span><b>$500.00</b></div><div class="btn">Accept and sign</div><div class="btn o">Ask for a change</div></div>`],
  ['Sign on your phone.', 'Trips', `<h1>Rental agreement</h1><div class="doc"><b>Step 3 of 4</b><p>I have read the agreement and the key terms, and I agree to them.</p></div><div class="sig"><span>Sign here</span><svg viewBox="0 0 300 80"><path d="M10 60 C40 10 60 80 90 40 S150 10 170 50 S240 70 290 20" fill="none" stroke="#111" stroke-width="3"/></svg></div><div class="btn">Sign the agreement</div>`],
  ['Your licence and car photos, with the camera.', 'Trips', `<h1>Licence and selfie</h1><div class="cam">Camera</div><div class="p"><span>Driver's licence, front</span><b class="ok">Done</b></div><div class="p"><span>Driver's licence, back</span><b class="ok">Done</b></div><div class="p"><span>Selfie</span><b>Needed</b></div><div class="btn">Take the selfie</div>`],
  ['Alerts and Apple Wallet for every trip.', 'Trips', `<div class="push"><b>CarmaCars</b><p>Your offer is ready: Toyota RAV4, $267.81.</p></div><h1>RAV-0042</h1><span class="badge ok">Confirmed</span><div class="card"><div class="p"><span>Pickup</span><b>Sat, Dec 12 · 10:00</b></div><div class="p"><span>Return</span><b>Tue, Dec 15 · 10:00</b></div></div><div class="btn k">Add to Apple Wallet</div><div class="btn o">Messages</div><div class="btn o">Extend this trip</div>`]
];
const css = `*{box-sizing:border-box;margin:0;font-family:Inter,-apple-system,Helvetica,sans-serif}body{background:${C.black};color:#fff;height:var(--h)}
.cap{height:132px;padding:34px 28px 0;font-size:30px;line-height:34px;font-weight:800;letter-spacing:-.5px}.cap:after{content:"";display:block;width:52px;height:5px;background:${C.red};margin-top:14px}
.phone{margin:0 22px;background:#fff;border-radius:34px 34px 0 0;height:calc(var(--h) - 132px);overflow:hidden;color:${C.ink};position:relative;border:6px solid #222;border-bottom:0}
.sb{background:${C.black};color:#fff;height:44px;font-size:13px;display:flex;justify-content:space-between;align-items:center;padding:0 22px;font-weight:700}
.in{padding:16px}h1{font-size:28px;font-weight:800;letter-spacing:-.4px;margin-bottom:10px}h3{font-size:16px;margin-bottom:8px}
.chips{display:flex;gap:8px;margin-bottom:12px}.chips i,.tabs i{font-style:normal}.chips i{border:1px solid ${C.line};border-radius:99px;padding:6px 14px;font-size:13px}.chips i.on{background:${C.black};color:#fff}
.card{border:1px solid ${C.line};border-radius:12px;padding:12px;margin-bottom:12px;background:#fff}.photo{height:120px;border-radius:8px;margin-bottom:8px;color:#fff;display:flex;align-items:flex-end;padding:8px;font-weight:700}
.card b{display:block;font-size:16px}small{color:${C.muted};font-size:13px}.c{display:block;text-align:center;margin-top:8px}
.f{border:1px solid ${C.line};background:${C.field};border-radius:8px;padding:10px 12px;margin-bottom:10px}.f label{font-size:13px;font-weight:600}.f p{font-size:16px;margin-top:2px}
.btn{background:${C.red};color:#fff;text-align:center;border-radius:12px;padding:14px;font-weight:700;margin-top:12px}.btn.o{background:#fff;color:${C.ink};border:1.5px solid ${C.ink}}.btn.k{background:${C.black}}
.badge{display:inline-block;background:${C.black};color:#fff;border-radius:99px;padding:3px 10px;font-size:12px;font-weight:700;margin-bottom:12px}.badge.ok{background:${C.okSoft};color:${C.ok}}
.p{display:flex;justify-content:space-between;padding:7px 0;font-size:15px;border-bottom:1px solid ${C.line}}.p b{font-size:15px}.ok{color:${C.ok}}
.doc{background:${C.field};border-radius:12px;padding:14px;margin-bottom:12px}.sig{border:2px dashed ${C.muted};border-radius:12px;padding:10px;height:130px}.sig span{font-size:12px;color:${C.muted}}
.cam{background:#1b1b1b;color:#888;height:180px;border-radius:12px;display:flex;align-items:center;justify-content:center;margin-bottom:12px;font-weight:700}
.push{background:rgba(245,245,245,.96);border:1px solid ${C.line};border-radius:18px;padding:12px 14px;margin-bottom:14px;box-shadow:0 6px 20px rgba(0,0,0,.15)}.push p{font-size:14px;margin-top:2px}
.tabs{position:absolute;bottom:0;left:0;right:0;height:70px;border-top:1px solid ${C.line};background:#fff;display:flex;justify-content:space-around;padding-top:12px;font-size:12px;font-weight:600;color:${C.muted}}.tabs i.on{color:${C.red}}`;
const html = ([cap, tab, body], h) => `<html><head><style>:root{--h:${h}px}${css}</style></head><body><div class="cap">${cap}</div><div class="phone"><div class="sb"><span>9:41</span><span>CarmaCars</span></div><div class="in">${body}</div>${tabs(tab)}</div></body></html>`;

const browser = await chromium.launch();
for (const [name, w, h, scale] of [['iphone-6.9', 440, 956, 3], ['android-phone', 360, 640, 3]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  for (const [i, s] of SCREENS.entries()) {
    await page.setContent(html(s, h));
    await page.screenshot({ path: join(out, `${name}-${i + 1}.png`) });
  }
}
await browser.close();
console.log('screenshots: 12 files in', out);
