import 'server-only';
import type { PortalFn } from './fns';
import { GET as liveGet, POST as livePost } from '@/app/api/staff/live/route';
import { GET as mapGet } from '@/app/api/staff/live-map/route';
import { GET as phoneGet, POST as phonePost } from '@/app/api/staff/phone/route';
import { POST as agentsPost } from '@/app/api/agents/route';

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

export const FNS: Record<string, PortalFn> = {
  'ops.liveRead': async (p) => answer(await liveGet(new Request(url('/api/staff/live', p)))),
  'ops.liveDo': async (p) => answer(await livePost(post('/api/staff/live', p))),
  'ops.liveMap': async (p) => answer(await mapGet(new Request(url('/api/staff/live-map', p)))),
  'ops.phoneRead': async (p) => answer(await phoneGet(new Request(url('/api/staff/phone', p)))),
  'ops.phoneDo': async (p) => answer(await phonePost(post('/api/staff/phone', p))),
  'ops.agent': async (p) => answer(await agentsPost(post('/api/agents', p)))
};
