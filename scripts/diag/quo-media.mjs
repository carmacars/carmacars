// Read only. Lists the main Quo line's conversations since QUO_SINCE (default 2026-11-15) that hold inbound pictures.
// Logs are public, so it prints no phone number and no text: only a 6 character hash of the number, the number of inbound
// pictures and videos, the first and last day, and how many inbound texts mention signing. Match a hash to a renter by
// hashing their number the same way (sha256 of the E.164 number, first 6 hex characters).
import crypto from 'node:crypto';
import { listNumbers, DEFAULT_QUO_BASE } from '../../web/src/features/phone/quo-api.ts';

const key = process.env.QUO_API_KEY;
if (!key) { console.error('QUO_API_KEY is not set'); process.exit(1); }
const base = process.env.QUO_API_BASE || DEFAULT_QUO_BASE;
const since = process.env.QUO_SINCE || '2026-11-15T00:00:00Z';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (path) => {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`${base}${path}`, { headers: { authorization: key, accept: 'application/json' } });
    if (r.status === 429) { await sleep(1500); continue; }
    if (!r.ok) throw new Error(`${r.status} ${path.split('?')[0]}: ${(await r.text()).slice(0, 120)}`);
    await sleep(120);
    return r.json();
  }
  throw new Error('rate limited');
};
const h = (n) => crypto.createHash('sha256').update(n).digest('hex').slice(0, 6);
const nums = await listNumbers({ key, base });
const main = nums.find((n) => /312.?5991/.test(n.number)) ?? nums[0];
console.log(`line ${main.id}, since ${since}`);
let token = '', convs = [];
do {
  const j = await get(`/v1/conversations?phoneNumbers[]=${encodeURIComponent(main.id)}&updatedAfter=${encodeURIComponent(since)}&maxResults=100${token ? `&pageToken=${token}` : ''}`);
  convs.push(...(j.data ?? [])); token = j.nextPageToken || '';
} while (token);
console.log(`conversations: ${convs.length}`);
let withMedia = 0;
for (const c of convs) {
  const ppl = (c.participants ?? []).filter((p) => typeof p === 'string' ? true : true).map((p) => (typeof p === 'string' ? p : p.phoneNumber ?? p.number));
  if (!ppl[0]) continue;
  let t = '', media = 0, sign = 0, first = '', last = '';
  do {
    const q = ppl.map((p) => `participants[]=${encodeURIComponent(p)}`).join('&');
    const j = await get(`/v1/messages?phoneNumberId=${main.id}&${q}&createdAfter=${encodeURIComponent(since)}&maxResults=100${t ? `&pageToken=${t}` : ''}`);
    for (const m of j.data ?? []) {
      if (m.direction !== 'incoming') continue;
      const n = (m.media ?? []).length;
      if (n) { media += n; const d = (m.createdAt || '').slice(0, 10); first = first && first < d ? first : d; last = last > d ? last : d; }
      if (/sign|agreement|button|portal|link|stuck|won.?t|can.?t|cannot|error/i.test(m.text ?? m.body ?? '')) sign++;
    }
    t = j.nextPageToken || '';
  } while (t);
  if (media) { withMedia++; console.log(`${h(ppl.find((p) => p.startsWith('+')) ?? ppl[0])} images=${media} ${first}..${last} signing-words=${sign}`); }
}
console.log(`conversations with inbound pictures: ${withMedia}`);
