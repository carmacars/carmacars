import { clockTo, dayClockTo } from '../../lib/clock.ts';
// Messages (REQ-982, REQ-983; migration 6490): the shapes the server sends and the rules both the website and the app
// use (web/src/features/messenger and apps/carmacars-native/src/ui/clients/msg). Pure: no imports.

export type Side = 'staff' | 'renter' | 'owner';
/** REQ-1523: an Admin viewing as somebody reads a conversation without marking it read for them ("peek", 7941). Only the server says so:
 *  a renter or an owner who sends it is not listened to. */
export const withPeek = (w: { viewing: boolean }, name: string, p: Record<string, unknown>): Record<string, unknown> =>
  name === 'thread' ? { ...p, peek: w.viewing } : p;
export type Kind = 'r' | 'o' | 'l' | 'p' | 'c' | 'g';
export type Dir = 'in' | 'out' | 'note' | 'sys';
export interface MsgFile { id: string; name: string; type: string; kind: 'photo' | 'file' | 'voice'; bytes: number }
export interface Item { id: string; dir: Dir; channel: string; body: string | null; subject?: string | null; at: string; by: string | null; status: string | null; booking?: string | null; file?: MsgFile | null; seen?: number | null }
export interface Row {
  convo: string; kind: Kind; title: string; sub: string | null; last_body: string | null; last_at: string | null; last_dir: Dir | null; last_by: string | null;
  unread: number; waiting_since: string | null; pinned: boolean; muted: boolean; assigned_name: string | null; typing: boolean; ref: string | null;
}
export interface List { scope: 'all' | 'sales' | 'field' | 'none'; admin: boolean; me: string; rows: Row[] }
export interface Booking { number: string; status: string; car: string | null; pickup_at: string; return_at: string; total_cents: number | null; do_not_email?: boolean }
export interface Context {
  kind: 'renter' | 'owner' | 'lead' | 'chat' | 'number' | 'staff'; id?: string; name?: string | null; first_name?: string | null; texts_stopped?: boolean; opted_out?: boolean;
  bookings?: Booking[]; cars?: string[]; lead_kind?: string; status?: string; car?: string | null; assigned?: string | null; number?: string; booking?: string | null; lead_id?: string | null;
  page?: string | null; group_kind?: 'team' | 'group' | 'direct'; team?: string | null;
}
export interface Thread {
  key: string; kind: Kind; me: string; admin: boolean; items: Item[]; state: { pinned: boolean; muted: boolean } | null;
  assigned: { user_id: string; name: string; note: string | null; by: string | null; at: string } | null; typing: string[]; their_read: string | null;
  context: Context | null; members: Array<{ id: string; name: string }> | null;
}
/** The customer's side: their bookings (renter) or the one conversation (owner). */
export interface CustomerRow { booking: string; car: string | null; status: string; pickup_at: string; last: string | null; last_at: string | null; last_dir: 'inbound' | 'outbound' | null; unread: number }
export interface CustomerThread { booking?: string; car?: string | null; status?: string; items: Item[]; typing: boolean; their_read: string | null }
export interface QuickReply { id: string; label: string; body: string }
export interface Person { id: string; name: string }

export const KIND_WORDS: Record<Kind, string> = { r: 'Renter', o: 'Owner', l: 'Lead', p: 'Texts and calls', c: 'Live chat', g: 'Staff chat' };
export const FILTERS = [['all', 'All'], ['waiting', 'Needs answer'], ['unread', 'Unread'], ['mine', 'Handed to me'], ['renters', 'Renters'], ['owners', 'Owners'], ['leads', 'Leads'], ['staff', 'Staff chats']] as const;
export type Filter = (typeof FILTERS)[number][0];
const CHANNEL: Record<string, string> = { sms: 'Text', email: 'Email', portal: 'Portal', whatsapp: 'WhatsApp', chat: 'Live chat', call: 'Call', form: 'Form', note: 'Staff note', staff: '' };
export const channelWord = (c: string) => CHANNEL[c] ?? c;

/** How a reply to this conversation goes out: the way the person last wrote (edit 30). Text when they texted (and texts
 *  are not stopped), the live chat for a chat, a post for a staff chat, else the portal (a renter also gets it by email). */
export type ReplyBy = 'sms' | 'portal' | 'chat' | 'post' | 'none';
export function replyBy(kind: Kind, items: Item[], o: { textsStopped?: boolean; field?: boolean; choice?: ReplyBy | null } = {}): ReplyBy {
  if (kind === 'g') return 'post';
  if (kind === 'c') return 'chat';
  const can = replyChoices(kind, o);
  if (o.choice && can.includes(o.choice)) return o.choice;
  const lastIn = [...items].reverse().find((i) => i.dir === 'in');
  const want: ReplyBy = lastIn && (lastIn.channel === 'sms' || lastIn.channel === 'call') ? 'sms' : 'portal';
  return can.includes(want) ? want : can[0] ?? 'none';
}
/** The ways a staff member may answer this conversation (field staff answer in the portal only: they see no numbers). */
export function replyChoices(kind: Kind, o: { textsStopped?: boolean; field?: boolean } = {}): ReplyBy[] {
  if (kind === 'g') return ['post'];
  if (kind === 'c') return ['chat'];
  const out: ReplyBy[] = [];
  if (kind === 'r' || kind === 'o') out.push('portal');
  if (!o.field && !o.textsStopped) out.push('sms');
  return out;
}
/** REQ-1011: a portal reply is about the first booking of the list. Marked "do not email", it stays in the renter's account
 *  unless the person writing chooses to email that one reply. */
export const emailHeld = (kind: Kind, by: ReplyBy, c: Context | null) => kind === 'r' && by === 'portal' && !!c?.bookings?.[0]?.do_not_email;
export const EMAIL_HELD_WORDS = 'This booking is marked "do not email". Your reply stays in their account.';
export const NOT_EMAILED_WORDS = 'Saved in their account, not emailed: this booking is marked "do not email".';
export const EMAIL_ANYWAY_WORDS = 'Email this reply anyway';
export const REPLY_WORDS: Record<ReplyBy, string> = { sms: 'Text', portal: 'Portal and email', chat: 'Live chat', post: 'Message', none: 'No way to reply' };

/** A quick reply with the conversation's values: {first_name} {booking_number} {car} {pickup} {return} {total}. */
export function fillReply(body: string, c: Context | null, fmt: (iso: string) => string): string {
  const b = c?.bookings?.[0];
  const v: Record<string, string> = {
    first_name: c?.first_name ?? 'there', booking_number: b?.number ?? '', car: b?.car ?? c?.car ?? 'car',
    pickup: b ? fmt(b.pickup_at) : '', return: b ? fmt(b.return_at) : '', total: b && b.total_cents != null ? `$${(b.total_cents / 100).toFixed(2)}` : ''
  };
  return body.replace(/\{(first_name|booking_number|car|pickup|return|total)\}/g, (_, k: string) => v[k] ?? '');
}

/** The ticks under our own message: sent, delivered, read (iMessage). Failed says so. */
export function ticks(i: Item, theirRead: string | null): 'failed' | 'read' | 'delivered' | 'sent' | null {
  if (i.dir !== 'out') return null;
  if (i.status === 'failed') return 'failed';
  if (i.status === 'read' || (theirRead && theirRead >= i.at) || (i.seen ?? 0) > 0) return 'read';
  if (i.status === 'delivered' || i.status === 'received' || i.channel === 'portal') return 'delivered';
  return 'sent';
}
export const TICK_WORDS = { failed: 'Not delivered', read: 'Read', delivered: 'Delivered', sent: 'Sent' } as const;

/** "3 min", "2 h", "Mon", "Dec 4": the list's time, in Toronto. */
export function shortWhen(iso: string | null, now: number): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return 'now';
  if (m < 60) return `${m} min`;
  if (m < 24 * 60) return clockTo(iso);
  if (m < 7 * 24 * 60) return new Date(iso).toLocaleDateString('en-CA', { weekday: 'short', timeZone: 'America/Toronto' });
  return new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Toronto' });
}
export const clockWhen = (iso: string) => dayClockTo(iso);
/** How long a customer has waited: "12 min", "3 h 5 min". */
export function waitWords(iso: string | null, now: number): string | null {
  if (!iso) return null;
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}
/** A day line between bubbles when the day changes (Toronto). */
export function dayOf(iso: string): string { return new Date(iso).toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Toronto' }); }

/** The list as the person sorts it: pinned first, then whoever has waited for an answer in the last two weeks (longest
 *  first), then the newest. An older wait keeps its place by date, so it never sits above today's. "Needs answer" holds
 *  them all in the same order. */
const FRESH_MS = 14 * 24 * 60 * 60 * 1000;
export function sortRows(rows: Row[], filter: Filter, now: number): Row[] {
  const t = (s: string | null) => (s ? new Date(s).getTime() : 0);
  const fresh = (r: Row) => !!r.waiting_since && now - t(r.waiting_since) <= FRESH_MS;
  return [...rows].sort((a, b) => (filter === 'waiting' ? 0 : Number(b.pinned) - Number(a.pinned))
    || Number(fresh(b)) - Number(fresh(a)) || (fresh(a) && fresh(b) ? t(a.waiting_since) - t(b.waiting_since) : t(b.last_at) - t(a.last_at)));
}

/** The kinds of file Messages takes, read from the file's own bytes; null: refused. */
export function fileKind(b: Uint8Array): { kind: MsgFile['kind']; type: string; ext: string } | null {
  const at = (i: number, ...v: number[]) => v.every((x, j) => b[i + j] === x);
  if (b.length < 12) return null;
  if (at(0, 0xff, 0xd8, 0xff)) return { kind: 'photo', type: 'image/jpeg', ext: 'jpg' };
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return { kind: 'photo', type: 'image/png', ext: 'png' };
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { kind: 'photo', type: 'image/webp', ext: 'webp' };
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return { kind: 'file', type: 'application/pdf', ext: 'pdf' };
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return { kind: 'voice', type: 'audio/webm', ext: 'webm' };
  if (at(0, 0x4f, 0x67, 0x67, 0x53)) return { kind: 'voice', type: 'audio/ogg', ext: 'ogg' };
  if (at(4, 0x66, 0x74, 0x79, 0x70)) return { kind: 'voice', type: 'audio/mp4', ext: 'm4a' };
  return null;
}
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** The renter's booking conversations as list rows (the website and the app draw the same list). */
export function customerRows(rows: CustomerRow[]): Row[] {
  return rows.map((r) => ({ convo: r.booking, kind: 'r', title: `Booking ${r.booking}`, sub: r.car, last_body: r.last, last_at: r.last_at,
    last_dir: r.last_dir === 'inbound' ? 'out' : r.last_dir ? 'in' : null, last_by: null, unread: Number(r.unread) || 0, waiting_since: null, pinned: false, muted: false,
    assigned_name: null, typing: false, ref: r.status === 'pending_payment' ? 'payment due' : r.status.replace(/_/g, ' ') }));
}
/** A renter's or owner's conversation as a thread (no staff parts). */
export function customerThread(side: 'renter' | 'owner', convo: string, c: CustomerThread): Thread {
  return { key: convo, kind: side === 'renter' ? 'r' : 'o', me: '', admin: false, items: c.items, state: null, assigned: null, typing: c.typing ? ['CarmaCars'] : [],
    their_read: c.their_read, context: null, members: null };
}
/** The way a message came, shown to staff beside the time. */
export const channelLabel = (c: string) => ({ sms: 'Text', email: 'Email', portal: 'Portal', whatsapp: 'WhatsApp', chat: 'Live chat', call: 'Call', form: 'Form' } as Record<string, string>)[c] ?? '';
/** The chat's title and the line under it. */
export function chatHeading(side: Side, convo: string, row: Row | null, t: Thread | null): { title: string; sub: string } {
  const ctx = t?.context ?? null;
  const title = side === 'owner' ? 'CarmaCars' : row?.title ?? ctx?.name ?? (side === 'renter' ? `Booking ${convo}` : 'Conversation');
  const base = side === 'owner' ? 'Our team answers here' : side === 'renter' ? row?.sub ?? '' : t?.kind === 'g' ? (t.members?.length ? `${t.members.length} members` : 'Staff chat') : row?.sub ?? '';
  return { title, sub: `${base}${t?.assigned ? ` · With ${t.assigned.name}` : ''}` };
}
/** "Ana is typing", "Ana, Bo are typing", or nothing. */
export const typingWords = (names: string[]) => (names.length ? `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} typing` : '');

/** REQ-778: a staff alert about a conversation opens /admin/messages?c=KEY or /staff/messages?c=KEY. Its key lets the phone
 *  offer Reply in the alert (the alert's category REPLY_CATEGORY, web lib/push/fcm.ts and the app's src/push). */
export const REPLY_CATEGORY = 'ccm';
export function alertConvo(url: string | null | undefined): string | null {
  const m = /^\/(?:admin|staff)\/messages\?(?:[^#]*&)?c=([^&#]+)/.exec(typeof url === 'string' ? url : '');
  if (!m) return null;
  try { return decodeURIComponent(m[1]!); } catch { return null; }
}

/** REQ-1370: the words that go with a file once it has arrived: the ones Send was pressed on while it was on its way, else
 *  the ones typed before it was picked. Words typed since, without Send, stay in the box. */
export const wordsWithFile = (pressed: string | null, before: string, now: string): string => pressed ?? (now === before ? before : '');
