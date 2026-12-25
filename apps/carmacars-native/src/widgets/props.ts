import type { GlanceFace } from '../shared';

// REQ-1123: what the app hands the widget. iOS keeps it as a property list, which cannot hold a null (Dec 13: builds
// 1.0.16 and 1.0.17 closed at launch on `card: null`). So everything goes as text: the faces and the pictures as JSON.
// state: 'new' until the app has handed over anything (never "Sign in": the person may well be signed in), 'out', 'in'.
// at: when the figures were read; the widget says so. show: what Automatic is on this phone ('' the server's first).
// REQ-1369: pics is { address: picture } once for all faces: on iPhone the picture itself (a data address: a widget cannot read
// the web, and without an App Group it shares no folder with the app), on Android a file of the widgets' own folder.
export type GlanceProps = { faces: string; pics: string; show: string; at: string; state: 'new' | 'out' | 'in' };

/** The widget's data: no null anywhere (a property list cannot hold one). Pure, for the tests. */
export function glanceProps(faces: GlanceFace[] | null, state: GlanceProps['state'], at = '', show = '', pics: Record<string, string> = {}): GlanceProps {
  return { faces: faces?.length ? JSON.stringify(faces) : '', pics: JSON.stringify(pics), show, at, state };
}

/** When the widget draws again by itself: now, when its countdown ends, and once the figures are a day old (it then shows their
 *  date, not a time that reads as today). Pure, for the tests. */
export function glanceTimeline(p: GlanceProps, now: number): Array<{ date: Date; props: GlanceProps }> {
  const until = (p.faces ? (JSON.parse(p.faces) as GlanceFace[]) : []).map((f) => Date.parse(f.until ?? ''));
  const at = [now, ...until, p.at ? Date.parse(p.at) + 20 * 3600_000 + 1000 : NaN].filter((t) => t >= now).sort((a, b) => a - b);
  return at.map((t) => ({ date: new Date(t), props: p }));
}

/** REQ-1369: the pictures the faces name, each once, the ones on a stage first (they stay when the rest does not fit). Pure. */
export function picsOf(faces: GlanceFace[]): string[] {
  return [...new Set([...faces.map((f) => f.car), ...faces.flatMap((f) => f.next)].flatMap((c) => (c.pic ? [c.pic.url] : [])))];
}
/** The keychain holds the data and a widget has about 30 MB to draw in: a small picture each and a limit on all of them. */
export const PIC_MAX = 40_000, PICS_MAX = 140_000;
/** The pictures that fit, in order. One that is too large is left out: the widget then draws its icon. Pure, for the tests. */
export function fitPics(all: Array<{ url: string; src: string }>): Record<string, string> {
  let sum = 0;
  const out: Record<string, string> = {};
  for (const { url, src } of all) if (src.length <= PIC_MAX && sum + src.length <= PICS_MAX) { sum += src.length; out[url] = src; }
  return out;
}

/** REQ-1369: the choices of Edit Widget and of Settings > Widget: Automatic, then the person's own faces. Pure, for the tests. */
export const AUTO = { name: 'Automatic', value: 'auto' };
/** The same list for Apple's Edit Widget sheet, which writes the stored value itself: the plain name, never a code word. */
export const sheetOf = (choices: Array<{ name: string }>) => choices.map(({ name }) => ({ name, value: name }));
export const choicesOf = (faces: GlanceFace[]): Array<{ name: string; value: string }> => [AUTO, ...faces.map((f) => ({ name: f.name, value: f.key }))];

/** REQ-1191: what the call timer Live Activity shows for the staff phone (null: no activity). Pure, for the tests. Never a name
 *  or a number: the lock screen is public. `since` is when the call connected (ms); a ringing call has no clock yet. */
export type CallLive = { title: string; detail: string; since: string; connected: boolean };
export function callProps(phase: string, since: number | undefined, now: number): CallLive | null {
  if (phase !== 'starting' && phase !== 'calling' && phase !== 'ringing_in' && phase !== 'in_call') return null;
  const connected = phase === 'in_call';
  return { title: connected ? 'On a call' : phase === 'ringing_in' ? 'Incoming call' : 'Calling', detail: 'CarmaCars line', since: new Date(connected && since ? since : now).toISOString(), connected };
}

/** Writes the widget's data. A phone that did not keep the widget's drawing (the app was started while it was still locked,
 *  or the build has no shared storage) refuses it: the widget is then created again, once. False when it refuses that too:
 *  `refused` hears of it, as on a real phone nothing else tells that its widgets stand still. */
export async function keepWidget<W>(write: (w: W) => Promise<boolean>, first: () => W, again: () => W, refused: (e: unknown) => void): Promise<boolean> {
  let why: unknown = null;
  for (const make of [first, again]) try { if (await write(make())) return true; } catch (e) { why = e; }
  if (why) refused(why);
  return false;
}
