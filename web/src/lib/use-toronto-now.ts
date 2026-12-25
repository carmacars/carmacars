'use client';
import { useEffect, useState } from 'react';
import { torontoInputOf, torontoToday } from './dates';

/** REQ-910 (Dec 12): "now" for a form's default date or time, in Toronto wall-clock time, read only in the browser after
 *  the page hydrated. Read during the server render it was the server's UTC clock while the browser used its own zone,
 *  so the page failed to hydrate (React #418 on Admin vehicle, return and maintenance screens). '' until then.
 *  day: YYYY-MM-DD; else YYYY-MM-DDTHH:MM (a datetime box's value); hoursAhead moves it on, rounded to the hour. */
export function useTorontoNow(o: { day?: boolean; hoursAhead?: number } = {}): string {
  const [v, setV] = useState('');
  const { day = false, hoursAhead = 0 } = o;
  useEffect(() => {
    const t = new Date(Date.now() + hoursAhead * 3_600_000);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's clock exists only after hydration
    setV(day ? torontoToday(t) : hoursAhead ? `${torontoInputOf(t).slice(0, 13)}:00` : torontoInputOf(t));
  }, [day, hoursAhead]);
  return v;
}

/** REQ-1302: "now" (ms) for words that depend on the clock ("3 min ago", "Yours until 3:15 pm (12 min)", "the pickup has
 *  passed"). The first render is the same on the server and in the browser: `server`, the time the page was drawn, passed
 *  down from the server part; 0 when it is not known (nothing has passed yet). The browser's own clock takes over after
 *  the page hydrated, and moves on every `everyMs`. A clock read during render gave another minute in the browser than on
 *  the server, and React drew the page again (#418 on the lead pages). The guard: clock-in-render, tests/lint/component-rules.mjs. */
export function useNow(server = 0, everyMs = 30_000): number {
  const [now, setNow] = useState(server);
  useEffect(() => {
    const run = () => setNow(Date.now());
    const first = setTimeout(run, 0);
    const t = setInterval(run, everyMs);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [everyMs]);
  return now;
}
