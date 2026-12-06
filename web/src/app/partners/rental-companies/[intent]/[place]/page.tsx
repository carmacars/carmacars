import { PartnerPage, partnerMeta } from '@/features/partner-pages/PartnerPage';
import { resolvePartnerPage } from '@/features/partner-pages/data';

// REQ-824: a partner intent in a place (/partners/rental-companies/<intent>/<place>): every province, state and larger city
// of Canada and the United States. Rendered on demand and kept a day; an address that is no place answers 404.
export const revalidate = 86400;
type Params = { params: Promise<{ intent: string; place: string }> };
export async function generateMetadata({ params }: Params) { const p = await params; const { intent, place } = await resolvePartnerPage(p.intent, p.place); return partnerMeta(intent, place); }
export default async function Page({ params }: Params) { const p = await params; const { intent, place } = await resolvePartnerPage(p.intent, p.place); return <PartnerPage intent={intent} place={place} />; }
