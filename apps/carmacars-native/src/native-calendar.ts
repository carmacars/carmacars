import { Platform } from 'react-native';
import type { CalendarEvent } from '@/logic/renter/shared';

// REQ-1122: "Add to calendar" straight into the phone's own calendar: the system's new-event sheet opens filled in (the
// pickup, then the return), the person checks it and taps Add. No calendar access is asked for: the sheet saves it. One
// helper for every screen that offers it (build once, REQ-791). The web preview has no phone calendar.
export const phoneCalendar = Platform.OS === 'ios' || Platform.OS === 'android';

export async function addToPhoneCalendar(events: CalendarEvent[]): Promise<'added' | 'cancelled' | 'failed'> {
  if (!phoneCalendar) return 'failed';
  try {
    const { createEventInCalendarAsync } = await import('expo-calendar/legacy');
    let any = false;
    for (const e of events) {
      const start = new Date(e.start);
      const r = await createEventInCalendarAsync({ title: e.title, startDate: start, endDate: new Date(start.getTime() + e.minutes * 60_000), location: e.place, notes: e.details,
        alarms: [{ relativeOffset: -60 }] }, { startNewActivityTask: false });
      if (r.action === 'saved' || r.action === 'done') any = true;
      else if (r.action === 'canceled') break;
    }
    return any ? 'added' : 'cancelled';
  } catch { return 'failed'; }
}
