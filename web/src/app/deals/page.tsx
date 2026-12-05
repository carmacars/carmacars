import { DealsHub } from '@/features/promos/deals';
import { seoMeta } from '@/features/seo/meta';

// The deals hub (REQ-669, migration 5823): every promo on the promo calendar that is scheduled or live.
export const dynamic = 'force-dynamic';
export async function generateMetadata() { return seoMeta({ title: 'Car Rental Deals in Toronto', description: 'Holiday, sale and GTA event promos on car rental in Toronto: the code, the offer and when it ends. Request with no payment.', path: '/deals' }); }
export default function Page() { return <DealsHub />; }
