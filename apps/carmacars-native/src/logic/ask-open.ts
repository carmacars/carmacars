// REQ-1560: a question an agent asks a person opens over the whole screen by itself while the app is open. Never over something
// being typed, a call, a locked app or a device a customer holds: it waits, and opens as soon as the person is done. With the app
// closed no phone lets an app fill the screen: there the alert shows, and the page opens when the app is opened.
export const ASK_CODE = 'agent_question';
/** busy: a call, a signature, a handover or another question is on the screen (push/busy.ts). */
export interface Moment { active: boolean; typing: boolean; busy: boolean; quiet: boolean; at: number }
/** The page just opened takes a moment to come up and say that it is on: nothing opens on top of it meanwhile. */
const SETTLE_MS = 5000;
export const opensItself = (code: string | undefined, url: string | null | undefined): url is string => (code ?? '').startsWith(ASK_CODE) && !!url && isAskPage(url);
export const isAskPage = (path: string): boolean => /\/ask\?q=/.test(path);
/** One question waits at a time: the first one. The others keep their alert, and the page itself offers the next. */
export function askQueue(open: (url: string) => void, now: () => Moment) {
  let waiting: string | null = null;
  let last = -SETTLE_MS;
  const opened = new Set<string>();
  const look = (): boolean => {
    const m = now();
    if (!waiting || !m.active || m.typing || m.busy || m.quiet || m.at - last < SETTLE_MS) return false;
    const url = waiting; waiting = null; last = m.at; opened.add(url);
    open(url);
    return true;
  };
  return { look, waits: () => waiting !== null,
    /** true only when this very question opened, so its alert can go */
    add(url: string): boolean {
      if (opened.has(url)) return false;
      waiting ??= url;
      const mine = waiting === url;
      return look() && mine;
    } };
}
