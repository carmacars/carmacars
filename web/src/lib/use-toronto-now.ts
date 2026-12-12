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
