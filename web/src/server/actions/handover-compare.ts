'use server';
import { revalidatePath } from 'next/cache';
import { rpc } from '@/lib/db/repo';
import { door } from '@/server/door';
import { realUser } from '@/server/portal/data';
import { newDamage } from '@/server/handover-sort';
import { SORT_ANGLES } from '@/features/handover/compare';
import type { HandoverReportData } from '@/features/handover/types';

const SR = { role: 'service_role' as const, skipViewAs: true };

/** The booking's report as this person may read it (staff only): every path used below must be on it. */
async function report(number: string) {
  const user = await realUser();
  if (!user) return null;
  const r = await door<HandoverReportData | null>(user.id, 'ops_read', 'handover_report', { booking: number }).catch(() => null);
  return r ? { user, r } : null;
}

export async function moveHandoverPhoto(number: string, path: string, angle: string, refresh: string): Promise<{ ok: boolean }> {
  const x = await report(number);
  if (!x || !(SORT_ANGLES as readonly string[]).includes(angle) || !x.r.reports.some((s) => s.photos.some((p) => p.path === path))) return { ok: false };
  // the database refuses a role that may read the report but not hand over
  try { await rpc('server_handover_angle_move' as never, { p_by: x.user.id, p_path: path, p_angle: angle } as never, SR); } catch { return { ok: false }; }
  revalidatePath(refresh);
  return { ok: true };
}

export async function checkNewDamage(number: string, before: string, after: string): Promise<{ ok: true; found: string[] } | { ok: false }> {
  const x = await report(number);
  const all = x?.r.reports.flatMap((s) => s.photos) ?? [];
  const a = all.find((p) => p.path === before); const b = all.find((p) => p.path === after);
  if (!x || !a || !b) return { ok: false };
  return newDamage(x.r.booking_id, a, b).catch(() => ({ ok: false as const }));
}
