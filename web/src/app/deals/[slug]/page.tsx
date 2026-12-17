import { DealPage, dealMeta } from '@/features/promos/deals';

// A deal page (REQ-669, migration 5823): /deals/<slug>, one promo of the promo calendar.
export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Params) { return dealMeta((await params).slug); }
export default async function Page({ params }: Params) { return <DealPage slug={(await params).slug} />; }
