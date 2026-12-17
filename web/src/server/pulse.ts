import 'server-only';
import { door } from '@/server/door';
import type { Pulse } from '@/features/pulse/model';

// The visitor pulse (migration 5680, REQ-677): one anonymous read for Admin, staff, owners and investors. The answer names
// no one, so one copy is kept 30 seconds for everyone who passed the role check (the database checks the caller again on
// each fresh read). Outside production every call reads afresh.
let kept: { at: number; data: Pulse } | null = null;
let pending: Promise<Pulse> | null = null;
export async function visitorPulse(userId: string, aal?: 'aal1' | 'aal2' | null): Promise<Pulse> {
  const keep = process.env.APP_ENV === 'production' ? 30_000 : 0;
  if (kept && Date.now() - kept.at < keep) return kept.data;
  pending ??= door<Pulse>(userId, 'pulse_read', 'visitor_pulse', {}, aal).then((data) => { kept = { at: Date.now(), data }; return data; }).finally(() => { pending = null; });
  return pending;
}
