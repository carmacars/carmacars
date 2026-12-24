import 'server-only';
import { rpc } from '@/lib/db/repo';
import { livePush, livePushStart } from '@/features/glance/live-push';
import type { LiveKind } from '@/features/glance/model';

// REQ-1191: updates the Dynamic Island and lock screen activities while the app is closed. The app posts each activity's push
// token (route live.token). Every tick the job reads the account's glance (the same read as the app's), and sends an APNs
// `liveactivity` push only when what the activity shows changed (or should end). Needs the Apple push key: APNS_KEY_P8 (the
// .p8 text), APNS_KEY_ID and APNS_TEAM_ID (read from the process environment here, not the shared env schema, which every route carries); until then the job does nothing and the activities still update when the app opens.
const SR = { role: 'service_role' as const };
const TOPIC = 'ca.carmacars.app.push-type.liveactivity';
interface Due { id: string; user_id: string; kind: LiveKind; token: string; hash: string | null; email: string }

const apns = () => ({ APNS_KEY_P8: process.env.APNS_KEY_P8, APNS_KEY_ID: process.env.APNS_KEY_ID, APNS_TEAM_ID: process.env.APNS_TEAM_ID });
export function liveActivityReady(): boolean { const e = apns(); return !!(e.APNS_KEY_P8 && e.APNS_KEY_ID && e.APNS_TEAM_ID); }

function b64url(b: ArrayBuffer | Uint8Array | string): string {
  const u = typeof b === 'string' ? new TextEncoder().encode(b) : b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = ''; for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function providerToken(): Promise<string> {
  const e = apns();
  const der = Uint8Array.from(atob(e.APNS_KEY_P8!.replace(/\\n/g, '').replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64url(JSON.stringify({ alg: 'ES256', kid: e.APNS_KEY_ID }));
  const claims = b64url(JSON.stringify({ iss: e.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) }));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${claims}`));
  return `${head}.${claims}.${b64url(sig)}`;
}

interface StartDue { id: string; user_id: string; token: string; trip_hash: string | null; work_hash: string | null; email: string; running: LiveKind[] }

export async function runLiveActivityJob(limit = 100): Promise<Record<string, unknown>> {
  if (!liveActivityReady()) return { ok: true, skipped: 'no Apple push key' };
  const due = ((await rpc('server_live_activity_due', { p_limit: limit }, SR)) as unknown as Due[]) ?? [];
  const starts = ((await rpc('server_live_activity_start_due', { p_limit: limit }, SR)) as unknown as StartDue[]) ?? [];
  if (!due.length && !starts.length) return { ok: true, due: 0 };
  const http2 = await import('node:http2');
  const jwt = await providerToken();
  const client = http2.connect('https://api.push.apple.com');
  client.on('error', () => undefined);
  const views = new Map<string, Awaited<ReturnType<typeof import('@/server/mobile/glance').glanceFor>> | null>();
  const { glanceFor } = await import('@/server/mobile/glance');
  let sent = 0, ended = 0;
  try {
    for (const d of due) {
      if (!views.has(d.user_id)) views.set(d.user_id, await glanceFor({ id: d.user_id, email: d.email, aal: 'aal1' }).catch(() => null));
      const v = views.get(d.user_id) ?? null;
      if (!v) { await rpc('server_live_activity_done', { p_id: d.id, p_hash: d.hash ?? '' }, SR).catch(() => undefined); continue; }
      const p = livePush(d.kind, v, d.hash, Math.floor(Date.now() / 1000));
      if (!p) { await rpc('server_live_activity_done', { p_id: d.id, p_hash: d.hash ?? '' }, SR).catch(() => undefined); continue; }
      const status = await new Promise<number>((resolve) => {
        const req = client.request({ ':method': 'POST', ':path': `/3/device/${d.token}`, authorization: `bearer ${jwt}`, 'apns-topic': TOPIC, 'apns-push-type': 'liveactivity', 'apns-priority': '10' });
        let s = 0;
        req.on('response', (h) => { s = Number(h[':status'] ?? 0); });
        req.on('data', () => undefined);
        req.on('end', () => resolve(s));
        req.on('error', () => resolve(0));
        req.setTimeout(10000, () => { req.close(); });
        req.end(p.body);
      });
      // 410 (the activity is gone) and 400/404 (a token that is no good) drop the row; anything else is tried again next tick
      const drop = status === 410 || status === 400 || status === 404 || p.hash === 'end';
      if (status === 200) { sent += 1; if (p.hash === 'end') ended += 1; }
      if (status === 200 || drop) await rpc('server_live_activity_done', { p_id: d.id, p_hash: p.hash, p_drop: drop }, SR).catch(() => undefined);
    }
    // REQ-1191 push-to-start: a phone with no running activity of a kind that should be showing gets it started
    let started = 0;
    const post = (token: string, body: string) => new Promise<number>((resolve) => {
      const req = client.request({ ':method': 'POST', ':path': `/3/device/${token}`, authorization: `bearer ${jwt}`, 'apns-topic': TOPIC, 'apns-push-type': 'liveactivity', 'apns-priority': '10' });
      let s = 0;
      req.on('response', (h) => { s = Number(h[':status'] ?? 0); });
      req.on('data', () => undefined);
      req.on('end', () => resolve(s));
      req.on('error', () => resolve(0));
      req.setTimeout(10000, () => { req.close(); });
      req.end(body);
    });
    for (const d of starts) {
      if (!views.has(d.user_id)) views.set(d.user_id, await glanceFor({ id: d.user_id, email: d.email, aal: 'aal1' }).catch(() => null));
      const v = views.get(d.user_id) ?? null;
      let trip = d.trip_hash, work = d.work_hash, drop = false;
      for (const kind of ['trip', 'work'] as const) {
        if (d.running.includes(kind)) continue; // the activity is running: its own token carries the updates
        const last = kind === 'trip' ? trip : work;
        const p = livePushStart(kind, v, last, Math.floor(Date.now() / 1000));
        if (p === null) continue;
        if (p === 'clear') { if (kind === 'trip') trip = null; else work = null; continue; }
        const status = await post(d.token, p.body);
        if (status === 200) { started += 1; if (kind === 'trip') trip = p.hash; else work = p.hash; }
        if (status === 410 || status === 400) drop = true;
      }
      await rpc('server_live_activity_start_done', { p_id: d.id, p_trip_hash: trip ?? '', p_work_hash: work ?? '', p_drop: drop }, SR).catch(() => undefined);
    }
    return { ok: true, due: due.length, sent, ended, starts: starts.length, started };
  } finally { client.close(); }
}
