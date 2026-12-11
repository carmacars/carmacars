// REQ-707 (Dec 4): is Quo's webhook to this site working? Quo turned ours off on Dec 2 after the website had refused its
// deliveries for five days and nobody was told. The five-minute phone job (server/phone.ts) asks Quo for the webhook and its
// last deliveries and reports the verdict to the database (migration 5950: the site check "Quo calls and texts webhook",
// which opens the To do and the Admin alert email). No imports: the unit tests run it in Node.

export const WINDOW_MINUTES = 60;
/** This many failed deliveries in the window with none through is a problem (one or two are a hiccup). */
export const FAILED_MIN = 3;
/** ...and the failures must span this long: a website restart during a call fails a few events in a minute or two. */
export const SPAN_MINUTES = 10;

export interface HookLike { id: string; url: string; status: string }
export interface DeliveryLike { status: string; createdAt?: string | null }
export interface Verdict { ok: boolean; detail: string | null }

/** Our webhook among the workspace's: its address ends with /api/webhooks/quo and is on this site's host (when known). */
export function findOurWebhook<T extends HookLike>(hooks: T[], appUrl: string | null): T | undefined {
  let host: string | null = null;
  try { host = appUrl ? new URL(appUrl).host : null; } catch { host = null; }
  return hooks.find((h) => {
    try { const u = new URL(h.url); return u.pathname === '/api/webhooks/quo' && (!host || u.host === host); } catch { return false; }
  });
}

/** deliveries: Quo's deliveries of the webhook in the last WINDOW_MINUTES (null: not read). */
export function judgeWebhook(hook: HookLike | undefined, deliveries: DeliveryLike[] | null): Verdict {
  if (!hook) return { ok: false, detail: 'Quo has no webhook for this site: calls and texts are not recorded.' };
  if (hook.status !== 'enabled') return { ok: false, detail: `Quo shows the webhook as ${hook.status || 'off'}: calls and texts are not recorded (Quo turns a webhook off after repeated failed deliveries).` };
  const list = deliveries ?? [];
  const failed = list.filter((d) => d.status === 'failed');
  const through = list.filter((d) => d.status === 'success').length;
  const times = failed.map((d) => Date.parse(d.createdAt ?? '')).filter((t) => Number.isFinite(t));
  const spanMin = times.length ? (Math.max(...times) - Math.min(...times)) / 60_000 : 0;
  if (failed.length >= FAILED_MIN && through === 0 && spanMin >= SPAN_MINUTES) {
    return { ok: false, detail: `${failed.length} of Quo's deliveries in the last ${WINDOW_MINUTES} minutes failed over ${Math.round(spanMin)} minutes and none went through: the site is refusing them (check the Quo signing secret and the Caddy log). Quo turns the webhook off if this goes on.` };
  }
  return { ok: true, detail: null };
}
