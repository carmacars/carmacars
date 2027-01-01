import 'server-only';
import { rpc } from '@/lib/db/repo';
import { moverUrl } from '@/lib/movers';
import { bookingPics } from './car-pics';
import { photoUrl } from '@/lib/photo';
import { publicEnv } from '@/lib/public-env';
import type { Json } from '@/lib/db/types';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf, sessionAal } from '@/server/door';
import { staffDoor, staffReply } from '@/server/phone';
import { viewAs } from '@/server/view-as';
import type { Side } from '@/features/messenger/model';
import { ownerReply } from '@/features/owner-help/help';
import { onRequestError } from '@/instrumentation';

// Messages (REQ-982, REQ-983; migration 6490): every read and action of the Messages screen, for the website's
// /api/messages and the app's mobile actions (server/mobile). The database checks who may open a conversation
// (app.msg_can); a reply by text goes through the phone line's own path (server/phone staffReply), a live chat reply
// through the live chat's (door chat_reply), so every rule of those stays.

const SR = { role: 'service_role' as const };
const FN: Record<Side, string> = { staff: 'server_msg', renter: 'server_msg_renter', owner: 'server_msg_owner' };
const STAFF_READS = new Set(['list', 'thread', 'unread', 'quick_replies', 'people', 'reply_target']);
const STAFF_ACTS = new Set(['read', 'pin', 'mute', 'typing', 'note', 'assign', 'post', 'portal_reply', 'direct', 'group_create', 'quick_reply_save', 'reply']);
const CUSTOMER_READS = new Set(['list', 'thread', 'unread']);
const CUSTOMER_ACTS = new Set(['send', 'typing', 'stop_texts']);

export interface Who { id: string; side: Side; admin: boolean; va: boolean; field: boolean; aal: 'aal1' | 'aal2' | null; viewing: boolean }

/** The signed-in person on a side, or null when they are not that kind of person. */
export async function msgWho(side: Side): Promise<Who | null> {
  const user = await currentUser();
  if (!user) return null;
  const roles = await rolesOf(user.id);
  const ok = side === 'staff' ? roles.admin || !!roles.va || roles.field : side === 'owner' ? roles.owner : true;
  if (!ok) return null;
  return { id: user.id, side, admin: roles.admin, va: !!roles.va, field: roles.field, aal: await sessionAal(), viewing: !!(await viewAs()) };
}

/** REQ-1523: an Admin viewing as somebody reads a conversation without marking it read for them ("peek", 7941). Only the server says so:
 *  a renter or an owner who sends it is not listened to. */
export const withPeek = (w: Pick<Who, 'viewing'>, name: string, p: Record<string, unknown>): Record<string, unknown> =>
  name === 'thread' ? { ...p, peek: w.viewing } : p;
const call = (w: Who, name: string, p: Record<string, unknown>) => rpc(FN[w.side] as never, { p_user: w.id, p_call: name, p: withPeek(w, name, p) as unknown as Json } as never, SR) as unknown as Promise<Record<string, unknown>>;

/** The booking numbers a person's conversations are about: from what this person may read, never from the asker. */
async function bookingsSeen(w: Who, p: Record<string, unknown>): Promise<string[]> {
  return (w.side === 'renter' ? ((await call(w, 'list', {})).rows as Array<{ booking: string }> | undefined)?.map((r) => r.booking)
    : w.side === 'staff' ? ((await call(w, 'thread', { key: p.key })).context as { bookings?: Array<{ number: string }> } | null)?.bookings?.map((b) => b.number) : []) ?? [];
}
/** REQ-1323: the cars beside those bookings, by booking number, for an app before 1.0.40: it draws a side cutout only. */
async function carPictures(w: Who, p: Record<string, unknown>): Promise<Record<string, string>> {
  const seen = await bookingsSeen(w, p);
  if (!seen.length) return {};
  const got = (await rpc('server_widget_cars', { p_bookings: seen, p_vehicles: [] }, SR)) as unknown as { cars: Record<string, { path: string }> };
  return Object.fromEntries(Object.entries(got.cars ?? {}).map(([k, c]) => [k, moverUrl(c.path, publicEnv.appUrl, photoUrl)]));
}

export async function msgRead(w: Who, what: string, p: Record<string, unknown>): Promise<unknown> {
  if (what === 'cars') return carPictures(w, p);
  if (what === 'pics') return bookingPics(await bookingsSeen(w, p)); // REQ-1425: the photo of each car's card on the website
  if (!(w.side === 'staff' ? STAFF_READS : CUSTOMER_READS).has(what)) throw new Error('Unknown read');
  try { return await call(w, what, p); } catch (e) { await reportDown(e); throw e; }
}

/** REQ-1519: a list or conversation that fails to load, on the website or in the app, goes to the error list and raises a
 *  To do (server_error_log). The database's own refusals ("not yours to open") are answers, not failures. */
const REFUSAL = /Messages are for staff|not yours to open|Unknown conversation|not in this conversation/i;
async function reportDown(e: unknown): Promise<void> {
  if (e instanceof Error && REFUSAL.test(e.message)) return;
  await onRequestError(e, { path: '/api/messages', method: 'GET', headers: {} }, { routePath: '/api/messages', routeType: 'route' });
}

/** The message has gone: marking the conversation answered must not make it read as not sent. */
const sentMark = (w: Who, key: string) => call(w, 'replied', { key }).catch((e: unknown) => console.error('replied mark', e instanceof Error ? e.message.slice(0, 200) : 'failed'));

/** An action. Viewing as someone is read only (the Admin's own Messages is theirs). */
export async function msgDo(w: Who, action: string, p: Record<string, unknown>): Promise<unknown> {
  if (!(w.side === 'staff' ? STAFF_ACTS : CUSTOMER_ACTS).has(action)) throw new Error('Unknown action');
  if (w.viewing && action !== 'typing') throw new Error('Viewing as someone else: nothing is sent or changed from this view.');
  if (w.side === 'owner' && action === 'send') {
    const r = await call(w, action, p);
    // REQ-1374: a question the list answers, or "what is next", is answered at once; the rest waits for a person as before
    const a = p.file_id ? null : ownerReply(String(p.body ?? ''));
    if (a) await call(w, 'auto_answer', a.kind === 'next' ? { next: true } : { answer: a.text }).catch((e: unknown) => console.error('owner auto answer', e instanceof Error ? e.message.slice(0, 200) : 'failed'));
    return r;
  }
  if (w.side !== 'staff' || action !== 'reply') return call(w, action, p);
  // a reply: the way the screen chose (the person's last channel, replyBy in features/messenger/model)
  const key = String(p.key ?? '');
  const body = String(p.body ?? '').trim();
  const by = String(p.by ?? '');
  if (by === 'portal') return call(w, 'portal_reply', p);
  if (by === 'post') return call(w, 'post', p);
  if (by === 'chat') {
    // the live chat's own reply (take over, typing, the visitor's view): checked by the database for this person
    await call(w, 'read', { key });
    const r = await door(w.id, w.admin ? 'admin_do' : 'va_do', 'chat_reply', { id: key.slice(2), body }, w.aal);
    await sentMark(w, key);
    return r;
  }
  if (by === 'sms') {
    if (w.field && !w.admin && !w.va) throw new Error('Field staff reply in the portal.');
    if (!body) throw new Error('Write the message first');
    const t = (await call(w, 'reply_target', { key })) as { thread: string | null; opted_out: boolean };
    if (t.opted_out) throw new Error('This renter stopped our texts: reply in the portal.');
    if (!t.thread) throw new Error('No texts with this person yet: reply in the portal.');
    const r = await staffReply(staffDoor(w.id, w.admin, w.aal), t.thread, body);
    if (!r.ok) throw new Error(r.error ?? 'The text was not sent');
    await sentMark(w, key);
    return { ok: true };
  }
  throw new Error('Choose how to reply');
}

/** A file's place in storage, after the same check as its conversation. */
export async function msgFile(w: Who, key: string, id: string): Promise<{ path: string; name: string; type: string } | null> {
  return ((await call(w, 'file_get', { key, id })) as unknown as { path: string; name: string; type: string } | null) ?? null;
}
export async function msgFileAdd(w: Who, p: { key: string; path: string; name: string; type: string; bytes: number; kind: string }): Promise<string> {
  if (w.viewing) throw new Error('Viewing as someone else: nothing is sent from this view.');
  const r = (await call(w, 'file_add', p)) as { id: string };
  return r.id;
}
