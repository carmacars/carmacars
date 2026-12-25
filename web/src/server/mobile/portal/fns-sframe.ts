import 'server-only';
import type { PortalFn } from './fns';
import { fileOf, isUpload } from './form';

// REQ-844 slice 3 (sframe): named portal buttons of the app frame. One line each: the app's name, the website's action.
// The frame's parts call the website's own /api routes (help, guide-me, staff assistant, bug report): their handlers run
// here as the signed-in person, with the request the browser would send. No rule here.
const HOST = 'https://app.carmacars.invalid';
const s = (v: unknown) => String(v ?? '');
const req = (path: string, body?: FormData | Record<string, unknown>) => new Request(`${HOST}${path}`, !body ? undefined
  : body instanceof FormData ? { method: 'POST', body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const query = (p: Record<string, unknown>) => new URLSearchParams(Object.entries(p).filter(([, v]) => typeof v === 'string' && v).map(([k, v]) => [k, v as string])).toString();
/** The route's answer: its own { ok, data } or { ok: false, message } as it is; any other JSON as data. */
const answer = async (res: Response) => {
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok && (j.ok === true ? 'data' in j : j.ok === false && 'message' in j)) return j;
  if (res.ok) return { ok: true as const, data: j };
  return { ok: false as const, code: res.status === 401 ? 'auth' : 'refused', message: String(j.message ?? j.error ?? 'Not done. Try again.') };
};
/** The bug report's form: the report as JSON, each picture as a shot file (the app sends them as shot0, shot1, ...). */
const bugForm = (p: Record<string, unknown>) => {
  const fd = new FormData();
  fd.set('report', s(p.report));
  for (const k of Object.keys(p).filter((x) => /^shot\d$/.test(x)).sort()) { const f = p[k]; if (isUpload(f)) fd.append('shot', fileOf(f)); }
  return fd;
};

export const FNS: Record<string, PortalFn> = {
  // the inactivity tracker's beat: the website's own handler, as the signed-in person (204 when signed out)
  'sframe.activityBeat': async () => answer(await (await import('@/app/api/staff/activity/route')).POST()),
  'sframe.guideDismiss': async (p) => (await import('@/server/actions/guides')).dismissGuideBanner(s(p.portal)),
  'sframe.whatsNewSeen': async (p) => ({ ...(await (await import('@/server/actions/whats-new')).markReleaseSeen(s(p.portal), s(p.release))), data: null }),
  // live updates: the versions of the page's topics (the browser reads the same function as anon)
  'sframe.livePoll': async (p) => ({ ok: true, data: await (await import('@/lib/db/repo')).rpc('live_poll', { p_topics: (Array.isArray(p.topics) ? p.topics : []).map(String).slice(0, 24) } as never, { role: 'anon' }) }),
  'sframe.helpFor': async (p) => ({ ok: true, data: (await import('@/features/help/routes')).helpFor(s(p.path), p.tab ? s(p.tab) : null) }),
  'sframe.askGuideFirst': async (p) => ({ ok: true, data: (await import('@/features/help/routes')).askGuideFirst(s(p.path), p.portal as never) }),
  'sframe.helpRead': async (p) => answer(await (await import('@/app/api/help/route')).GET(req(`/api/help?${query({ portal: p.portal, slug: p.slug })}`))),
  'sframe.helpLog': async (p) => answer(await (await import('@/app/api/help/route')).POST(req('/api/help', p))),
  'sframe.guideState': async () => answer(await (await import('@/app/api/guide-me/route')).GET()),
  'sframe.guideDo': async (p) => answer(await (await import('@/app/api/guide-me/route')).POST(req('/api/guide-me', p))),
  'sframe.assistant': async (p) => answer(await (await import('@/app/api/staff/assistant/route')).POST(req('/api/staff/assistant', p))),
  'sframe.bugReport': async (p) => answer(await (await import('@/app/api/bug-report/route')).POST(req('/api/bug-report', bugForm(p)))),
  'sframe.pushState': async (p) => (await import('@/server/actions/push')).pushStateFor(p.endpoint ? s(p.endpoint) : null),
  'sframe.pushDeviceTopics': async (p) => (await import('@/server/actions/alerts')).saveDeviceTopics(s(p.endpoint), p.topics as never),
  'sframe.pushRemove': async (p) => (await import('@/server/actions/push')).unsubscribePush({ id: s(p.id) })
};
