import 'server-only';
import { redirect } from 'next/navigation';
import { DbError, rpc } from '@/lib/db/repo';
import { getSettings } from '@/lib/site';
import { viewAs } from '@/server/view-as';
import type { SessionUser } from '@/lib/auth';

// The guides of migration 0044, as the portals read them: the published guide (HTML rendered once at publish), the
// stored PDF and the reader's state. One database read per page; the page writes nothing while an Admin views as.
const SR = { role: 'service_role' as const };
export type GuidePortal = 'renter' | 'owner' | 'admin' | 'va' | 'field' | 'investor';
export const GUIDE_PORTALS: GuidePortal[] = ['renter', 'owner', 'admin', 'va', 'field', 'investor'];
export const GUIDE_PATH: Record<GuidePortal, string> = { renter: '/account/guide', owner: '/owner/guide', admin: '/admin/guide', va: '/staff/guide', field: '/staff/field/guide', investor: '/investor/guide' };
export const GUIDE_NAME: Record<GuidePortal, string> = { renter: 'Renter', owner: 'Owner', admin: 'Admin', va: 'Staff', field: 'Field work', investor: 'Investor' };
export const isGuidePortal = (p: string): p is GuidePortal => (GUIDE_PORTALS as string[]).includes(p);

export interface GuideData {
  portal: GuidePortal; title: string; promise: string | null; signin_url: string; lands_on: string | null; version: number; published_at: string | null;
  sections: Array<{ id: string; slug: string; kind: 'start' | 'chapter' | 'reference'; title: string; blurb: string | null; html: string }>;
  pdf: { id: string; generated_at: string; source: string; bytes: number; pages: number | null; guide_version: number | null; stale: boolean } | null;
  reader: { last_version: number | null; last_opened_at: string | null; banner_dismissed_at: string | null } | null;
}

/** REQ-104: the number is never written in a guide; {{support_phone}} is the one in Site settings. Every reader of a guide's
 *  html goes through here: the guide page, the "Stuck?" panel (web and app) and the PDF printer. */
export async function fillGuidePhone<T extends { html: string }>(sections: T[]): Promise<T[]> {
  const phone = (await getSettings()).phone_display || 'the number on carmacars.ca/contact';
  return sections.map((s) => ({ ...s, html: s.html.replaceAll('{{support_phone}}', phone) }));
}

/** The published guide for this person; records that they opened it (not while an Admin views as them). */
export async function guideFor(user: SessionUser, portal: GuidePortal, record = true): Promise<GuideData> {
  // REQ-1059 (Dec 12 18:46 UTC, a server error on /account/guide): the database refuses a guide to someone it is not for
  // (an account that is not active, a portal they do not have). That is a wrong door, not a failure: they go to their portals.
  const data = (await rpc('guide_read', { p_by: user.id, p_portal: portal }, SR).catch((e: unknown) => {
    if (guideRefused(e)) redirect('/choose-portal');
    throw e;
  })) as unknown as GuideData;
  if (record && data.version > 0 && !(await viewAs())) {
    await rpc('guide_opened', { p_by: user.id, p_portal: portal }, SR).catch(() => undefined);
  }
  return { ...data, sections: await fillGuidePhone(data.sections) };
}

/** The database's refusal of a guide to someone it is not for (guide_access, 42501). */
export const guideRefused = (e: unknown): boolean => e instanceof DbError && e.code === '42501';

/** Whether the first-visit banner shows for this person and portal. */
export async function guideBanner(userId: string, portal: GuidePortal): Promise<boolean> {
  if (await viewAs()) return false;
  return (await rpc('guide_banner', { p_by: userId, p_portal: portal }, SR).catch(() => false)) === true;
}
