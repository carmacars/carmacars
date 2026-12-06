import { PartnerPage, partnerMeta } from '@/features/partner-pages/PartnerPage';
import { resolvePartnerPage } from '@/features/partner-pages/data';

// REQ-824: a partner intent page (/partners/rental-companies/<intent>); an unknown address answers 404.
export const revalidate = 86400;
type Params = { params: Promise<{ intent: string }> };
export async function generateMetadata({ params }: Params) { const { intent } = await resolvePartnerPage((await params).intent); return partnerMeta(intent, null); }
export default async function Page({ params }: Params) { const { intent, place } = await resolvePartnerPage((await params).intent); return <PartnerPage intent={intent} place={place} />; }
