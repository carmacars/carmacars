import 'server-only';
import { rpc } from '@/lib/db/repo';
import { sendFcmLive, type FcmOutcome } from '@/lib/push/fcm';
import { livePush, livePushStart } from '@/features/glance/live-push';
import { cardHasOwnPage, glanceForApp, type GlanceView, type LiveKind } from '@/features/glance/model';
import { nativePushConfig } from './push';

// REQ-1191, REQ-1364: starts, updates and ends the Dynamic Island and Lock Screen cards while the app is closed. The app posts
// each activity's push token (route live.token) and the phone's push-to-start token (live.start). Every tick the job reads the
// account's cards (liveGlanceFor, the same view as the app's) and sends a push only when what the card shows changed. It goes through
// Firebase, like the app's alerts, because Firebase already holds Apple's push key (no key of our own to keep).
const SR = { role: 'service_role' as const };
interface Phone { id: string; user_id: string; token: string; email: string; app: string | null; fcm: string | null }
interface Due extends Phone { kind: LiveKind; hash: string | null }
interface StartDue extends Phone { trip_hash: string | null; work_hash: string | null; running: LiveKind[] }

export async function runLiveActivityJob(limit = 100): Promise<Record<string, unknown>> {
  const cfg = nativePushConfig();
  if (!cfg) return { ok: true, skipped: 'no Firebase account' };
  const due = ((await rpc('server_live_activity_due', { p_limit: limit }, SR)) as unknown as Due[]) ?? [];
  const { liveGlanceFor } = await import('@/server/mobile/glance');
  const views = new Map<string, GlanceView | null>();
  // a phone whose app sent no version, or one that cannot draw a card, gets none (REQ-1123: it would leave an empty black box)
  const viewOf = async (d: Phone): Promise<GlanceView | null> => {
    if (!views.has(d.user_id)) views.set(d.user_id, await liveGlanceFor({ id: d.user_id, email: d.email }).catch(() => null));
    const v = views.get(d.user_id) ?? null;
    return v && glanceForApp(v, d.app ?? '0.0.0');
  };
  const send = (d: Phone, body: string): Promise<FcmOutcome> => {
    if (cfg.mode === 'fake' || !cfg.account) return Promise.resolve({ outcome: 'sent' });
    return d.fcm ? sendFcmLive({ token: d.fcm, live: d.token, body }, cfg.account) : Promise.resolve({ outcome: 'retry', error: 'alerts are off on this phone' });
  };
  // gone or refused: Apple no longer knows the card's token (it ended, or was swiped away)
  const dead = (o: FcmOutcome) => o.outcome === 'gone' || o.outcome === 'refused';
  let sent = 0, ended = 0, started = 0;
  const errors = new Set<string>();
  for (const d of due) {
    const v = await viewOf(d);
    const p = v ? livePush(d.kind, v, d.hash, Math.floor(Date.now() / 1000)) : null;
    if (!p) { await rpc('server_live_activity_done', { p_id: d.id, p_hash: d.hash ?? '' }, SR).catch(() => undefined); continue; }
    const r = await send(d, p.body);
    if (r.error) errors.add(r.error.slice(0, 80));
    if (r.outcome === 'sent') { sent += 1; if (p.hash === 'end') ended += 1; }
    // a send to try again keeps its old state and waits its turn, so it never holds up the others
    await rpc('server_live_activity_done', r.outcome === 'retry' ? { p_id: d.id, p_hash: d.hash ?? '' } : { p_id: d.id, p_hash: p.hash, p_drop: dead(r) || p.hash === 'end' }, SR).catch(() => undefined);
  }
  // push-to-start: a phone with no running card of a kind that should be showing gets it started. Read after the updates, which
  // drop the cards that are gone
  const starts = ((await rpc('server_live_activity_start_due', { p_limit: limit }, SR)) as unknown as StartDue[]) ?? [];
  for (const d of starts) {
    const v = await viewOf(d);
    const last: Record<LiveKind, string | null> = { trip: d.trip_hash || null, work: d.work_hash || null };
    for (const kind of v ? (['trip', 'work'] as const) : []) {
      const p = livePushStart(kind, v, last[kind], Math.floor(Date.now() / 1000), cardHasOwnPage(d.app));
      if (p === null) continue;
      if (p === 'clear') { last[kind] = null; continue; }
      // already running: its own token carries the updates. Remembered, so a card the person swiped away is not started again
      if (d.running.includes(kind)) { last[kind] = p.hash; continue; }
      const r = await send(d, p.body);
      if (r.error) errors.add(r.error.slice(0, 80));
      if (r.outcome === 'sent') started += 1;
      // a refused start is not repeated, and the phone's token is kept: the refusal can be about another of the person's phones
      if (r.outcome !== 'retry') last[kind] = p.hash;
    }
    await rpc('server_live_activity_start_done', { p_id: d.id, p_trip_hash: last.trip ?? '', p_work_hash: last.work ?? '' }, SR).catch(() => undefined);
  }
  return { ok: true, due: due.length, sent, ended, starts: starts.length, started, ...(errors.size ? { errors: [...errors].slice(0, 3) } : {}) };
}
