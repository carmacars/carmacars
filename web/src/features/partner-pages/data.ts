import { notFound } from 'next/navigation';
import { rpc } from '@/lib/db/repo';
import { findIntent, type Intent, type PartnerPlace } from './content';

const SR = { role: 'service_role' as const };

/** A place that has a partner page (public.server_partner_place), or null. */
export async function partnerPlace(slug: string): Promise<PartnerPlace | null> {
  return ((await rpc('server_partner_place', { p_slug: slug }, SR)) as unknown as PartnerPlace | null) ?? null;
}
/** The countries and provinces or states, for the hub's links. */
export async function partnerRoots(): Promise<Array<{ slug: string; name: string; kind: 'country' | 'province'; country: 'CA' | 'US' }>> {
  return ((await rpc('server_partner_roots', {}, SR).catch(() => [])) ?? []) as unknown as Array<{ slug: string; name: string; kind: 'country' | 'province'; country: 'CA' | 'US' }>;
}
/** The intent and place of an address, or a 404 (an address that is neither answers 404, never an empty page). */
export async function resolvePartnerPage(intentSlug: string, placeSlug?: string): Promise<{ intent: Intent; place: PartnerPlace | null }> {
  const intent = findIntent(intentSlug);
  if (!intent) notFound();
  if (!placeSlug) return { intent, place: null };
  const place = await partnerPlace(placeSlug);
  if (!place) notFound();
  return { intent, place };
}
