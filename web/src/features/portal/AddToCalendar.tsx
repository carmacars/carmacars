'use client';
import { useEffect, useRef, useState } from 'react';
import { calendarEvents, googleLink, icsOf, outlookLink, type CalendarEvent } from './booking-ics';

// Add to calendar (02 section 7.2; r50 hotfix 2: one menu for every calendar). Apple Calendar and any other app take the
// .ics file built here in the browser (pickup and return as two events, each with a reminder); Google Calendar and
// Outlook open their own new-event page with the pickup filled in. Nothing is sent to us.
export function AddToCalendar({ number, car, pickup, ret, place, testId = 'add-to-calendar' }: { number: string; car: string; pickup: string; ret: string; place: string; testId?: string }) {
  const box = useRef<HTMLDetailsElement>(null);
  // REQ-910: the page address is read after hydration; read during render it differed between server and browser (React #418)
  const [origin, setOrigin] = useState('');
  // eslint-disable-next-line react-hooks/set-state-in-effect -- window exists only in the browser
  useEffect(() => setOrigin(window.location.origin), []);
  const page = origin ? `${origin}/account/bookings/${number}` : '';
  const events: CalendarEvent[] = calendarEvents(number, car, pickup, ret, place, page);
  useEffect(() => {
    const d = box.current;
    if (!d) return;
    const out = (e: MouseEvent) => { if (d.open && !d.contains(e.target as Node)) d.open = false; };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && d.open) { d.open = false; d.querySelector('summary')?.focus(); } };
    document.addEventListener('click', out);
    d.addEventListener('keydown', key);
    return () => { document.removeEventListener('click', out); d.removeEventListener('keydown', key); };
  }, []);
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([icsOf(events)], { type: 'text/calendar' }));
    a.download = `${number}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    if (box.current) box.current.open = false;
  };
  return (
    <details ref={box} className="cal-menu" data-testid={testId}>
      <summary className="btn btn--ghost btn--sm" data-testid={`${testId}-open`}>Add to calendar</summary>
      <div className="cal-menu__list" role="menu" aria-label="Add your pickup and return to a calendar">
        <button type="button" role="menuitem" className="cal-menu__item" onClick={download} data-testid={`${testId}-apple`}><b>Apple Calendar</b><small>iPhone, iPad and Mac: pickup and return</small></button>
        <a role="menuitem" className="cal-menu__item" href={googleLink(events[0]!)} target="_blank" rel="noopener noreferrer" data-testid={`${testId}-google`}><b>Google Calendar</b><small>Opens Google with your pickup filled in</small></a>
        <a role="menuitem" className="cal-menu__item" href={outlookLink(events[0]!)} target="_blank" rel="noopener noreferrer" data-testid={`${testId}-outlook`}><b>Outlook</b><small>Opens Outlook with your pickup filled in</small></a>
        <button type="button" role="menuitem" className="cal-menu__item" onClick={download} data-testid={`${testId}-ics`}><b>Other calendars (.ics)</b><small>A file any calendar app opens</small></button>
      </div>
    </details>
  );
}
