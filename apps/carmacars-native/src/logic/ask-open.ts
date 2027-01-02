// REQ-1560: a question an agent asks a person opens over the whole screen by itself while the app is open. Never over something
// being typed, a call, a locked app or a device a customer holds: it waits, and opens as soon as the person is done. With the app
// closed no phone lets an app fill the screen: there the alert shows, and the page opens when the app is opened.
export const ASK_CODE = 'agent_question';
export interface Moment { active: boolean; typing: boolean; call: boolean; quiet: boolean }
export const opensItself = (code: string | undefined, url: string | null | undefined): url is string => (code ?? '').startsWith(ASK_CODE) && !!url && /\/ask\?q=/.test(url);
/** One question waits at a time: the first one. The page itself offers the next. */
export function askQueue(open: (url: string) => void, now: () => Moment) {
  let waiting: string | null = null;
  const opened = new Set<string>();
  const look = (): boolean => {
    const m = now();
    if (!waiting || !m.active || m.typing || m.call || m.quiet) return false;
    const url = waiting; waiting = null; opened.add(url);
    open(url);
    return true;
  };
  return { look, waits: () => waiting !== null,
    /** true: it opened at once, so no banner is needed */
    add(url: string): boolean { if (opened.has(url)) return false; waiting ??= url; return look() && !waiting; } };
}
