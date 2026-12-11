import 'server-only';
import { door, rolesOf } from '@/server/door';

// REQ-787 (6040): "Book a meeting" on an owner lead opens Meetings with ?lead=<id>: the lead's name for the form, read
// through the lead page's own read (the database decides whether this person sees the lead). Not an owner lead, or not
// theirs: no lead, the form books a team meeting.
export async function leadForMeeting(userId: string, id: string | undefined): Promise<{ id: string; name: string } | null> {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  try {
    const r = await rolesOf(userId);
    const d = await door<{ id: string; name: string | null; type?: string }>(userId, r.admin ? 'admin_read' : 'va_read', 'sales_lead', { id });
    return d?.id && d.type === 'owner' ? { id: d.id, name: d.name?.trim() || 'the owner' } : null;
  } catch { return null; }
}
