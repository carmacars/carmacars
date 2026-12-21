import { calendarExchange } from '@/server/meet/google';
import { googleCallback } from '@/server/google-callback';

// Google's answer to "Connect Google Calendar" (migration 2303); errors come back to Admin > Hiring as a word.
export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return googleCallback(req, { cookie: 'cc-gcalendar', path: 'calendar', purpose: 'google-calendar', page: '/admin/hiring', param: 'calendar', op: 'calendar_google_connect', exchange: (c) => calendarExchange(c) });
}
