// REQ-564: every calendar event (town hall, Admin call, interview, field shift) on the CarmaCars admin Google Calendar, once an
// Admin has connected Google Calendar (the one click). Pure (tested): the event id, the body and the requests for one event.
import { CALENDAR_API } from './event.ts';

export interface AdminCalEvent {
  uid: string; kind: string; summary: string; description: string; location: string; starts_at: string; ends_at: string;
  rrule: string | null; exdates: string[]; cancelled: boolean;
}
export interface AdminCalRequest { method: 'POST' | 'PUT' | 'PATCH'; url: string; body: Record<string, unknown> }

/** Google event ids use the characters a-v and 0-9 (5 to 1024 long): "cc" and the 32 hex characters of the uid's MD5. */
export const eventId = (md5hex: string): string => `cc${md5hex.toLowerCase()}`;

const stamp = (iso: string): string => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** The body of one event. A weekly series carries its RRULE and the weeks that were skipped (EXDATE). */
export function eventBody(ev: AdminCalEvent): Record<string, unknown> {
  const zone = 'America/Toronto';
  return {
    summary: ev.summary, description: ev.description, ...(ev.location ? { location: ev.location } : {}),
    start: { dateTime: ev.starts_at, timeZone: zone }, end: { dateTime: ev.ends_at, timeZone: zone },
    ...(ev.rrule ? { recurrence: [`RRULE:${ev.rrule}`, ...(ev.exdates.length ? [`EXDATE:${ev.exdates.map(stamp).join(',')}`] : [])] } : {}),
    status: 'confirmed', guestsCanInviteOthers: false, guestsCanSeeOtherGuests: false, reminders: { useDefault: true }, source: { title: 'CarmaCars Admin', url: 'https://carmacars.ca/admin' },
  };
}

/** The first request for an event: a new event (insert), or a cancel (patch: nothing is made for an event that is not there). */
export function firstRequest(ev: AdminCalEvent, id: string, calendarId: string): AdminCalRequest {
  const cal = `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId || 'primary')}/events`;
  // sendUpdates none: nobody is invited from Google, the people already have our own emailed invite
  return ev.cancelled ? { method: 'PATCH', url: `${cal}/${id}?sendUpdates=none`, body: { status: 'cancelled' } }
    : { method: 'POST', url: `${cal}?sendUpdates=none`, body: { id, ...eventBody(ev) } };
}

/** When the insert answers 409 (the event is already there, also one that was cancelled), the whole event is written again. */
export function updateRequest(ev: AdminCalEvent, id: string, calendarId: string): AdminCalRequest {
  return { method: 'PUT', url: `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId || 'primary')}/events/${id}?sendUpdates=none`, body: eventBody(ev) };
}
