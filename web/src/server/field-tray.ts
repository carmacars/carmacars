import 'server-only';
import { storage } from '@/integrations/storage';
import { when } from '@/features/agreement/model';
import { door } from '@/server/door';
import type { Tray } from '@/features/field-portal/FieldTray';

/** The Unsorted tray (7591, REQ-953) with a link to each photo good for 15 minutes; null for anyone it is closed to (the database says who). */
export async function fieldTray(userId: string, aal?: 'aal1' | 'aal2' | null): Promise<Tray | null> {
  const t = await door<{ total: number; rows: Array<{ id: string; path: string; at: string; by: string | null; angle: string | null }> }>(userId, 'ops_read', 'field_tray', {}, aal).catch(() => null);
  if (!t) return null;
  const s = await storage();
  return { total: t.total, rows: await Promise.all(t.rows.map(async (r) => ({ id: r.id, taken: when(r.at), by: r.by, angle: r.angle, url: await s.signedDownloadUrl('condition-photos', r.path, 900) }))) };
}
