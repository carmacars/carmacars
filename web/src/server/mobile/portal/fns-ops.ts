import 'server-only';
import type { PortalFn } from './fns';
import { GET as liveGet, POST as livePost } from '@/app/api/staff/live/route';
import { GET as lensGet, POST as lensPost } from '@/app/api/staff/lens/route';
import { GET as mapGet } from '@/app/api/staff/live-map/route';
import { GET as phoneGet, POST as phonePost } from '@/app/api/staff/phone/route';
import { POST as agentsPost } from '@/app/api/agents/route';
import { GET as peopleGet } from '@/app/api/staff/live-people/route';
import { GET as recordingGet } from '@/app/api/staff/phone/recording/route';
import { photoUrl } from '@/lib/photo';

// REQ-844 slice 5 (ops): the Visitors, Live chat, Texts and calls, Live map and Agents screens of the app run the
// website's own route handlers, so every role check, rate rule and database check is the website's. No rule here.
const HOST = 'https://app.carmacars.invalid';
const url = (path: string, p: Record<string, unknown>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (typeof v === 'string' || typeof v === 'number') q.set(k, String(v));
  return `${HOST}${path}?${q}`;
};
const post = (path: string, p: Record<string, unknown>) => new Request(`${HOST}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) });
const answer = async (res: Response) => {
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok && j.ok !== false) return { ok: true as const, data: j };
  return { ok: false as const, code: res.status === 401 ? 'auth' : 'refused', message: String(j.message ?? j.error ?? 'Not done. Try again.') };
};

// Listing photos: the website builds each address in the browser (lib/photo photoUrl); here the server does, so the app
// gets a full address in every photo path (and its variants) of the answer.
const fixPhotos = (v: unknown, isPhoto = false): unknown => {
  if (Array.isArray(v)) return v.map((x) => fixPhotos(x, isPhoto));
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>, out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(o)) out[k] = fixPhotos(x, k === 'photo' || (isPhoto && k === 'variants'));
  if (isPhoto && typeof o.path === 'string') out.path = photoUrl(o.path);
  return out;
};
const withPhotos = async (res: Response) => {
  const r = await answer(res);
  return r.ok ? { ok: true as const, data: fixPhotos(r.data) } : r;
};

export const FNS: Record<string, PortalFn> = {
  'ops.liveRead': async (p) => withPhotos(await liveGet(new Request(url('/api/staff/live', p)))),
  'ops.liveDo': async (p) => answer(await livePost(post('/api/staff/live', p))),
  // REQ-1096/1097: Lens (recordings, heat maps, the overview) and Watch page, the website's own route
  'ops.lensRead': async (p) => answer(await lensGet(new Request(url('/api/staff/lens', p)))),
  'ops.lensDo': async (p) => answer(await lensPost(post('/api/staff/lens', p))),
  'ops.liveMap': async (p) => withPhotos(await mapGet(new Request(url('/api/staff/live-map', p)))),
  'ops.livePeople': async () => answer(await peopleGet()),
  // a call or voicemail recording the app plays: the website's recording route decides who may hear it and answers with a
  // short-lived signed link (a redirect); the app gets that link to play
  'ops.recording': async (p) => {
    const u = new URL(String(p.url ?? ''), HOST), q = new URLSearchParams();
    for (const k of ['id', 'vm']) if (u.searchParams.get(k)) q.set(k, u.searchParams.get(k)!);
    const res = await recordingGet(new Request(`${HOST}/api/staff/phone/recording?${q}`));
    const to = res.headers.get('location');
    if (to) return { ok: true as const, data: { url: to } };
    return answer(res);
  },
  'ops.phoneRead': async (p) => answer(await phoneGet(new Request(url('/api/staff/phone', p)))),
  'ops.phoneDo': async (p) => answer(await phonePost(post('/api/staff/phone', p))),
  // REQ-1173: Reply channels, Run the live check
  'ops.replyProbe': async () => answer(await (await import('@/app/api/admin/reply-probe/route')).POST(post('/api/admin/reply-probe', {}))),
  // REQ-1446: the switch of the money that releases itself, and one item over the limit; the route checks the Admin
  'money.autoRelease': async (p) => answer(await (await import('@/app/api/admin/money-auto/route')).POST(post('/api/admin/money-auto', p))),
  'ops.agent': async (p) => answer(await agentsPost(post('/api/agents', p)))
};
