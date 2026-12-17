import { BuyIndex, buyIndexMeta } from '@/features/vehicles/buy-index';
import { SaleHub, saleHubMeta, saleHubParts } from '@/features/vehicles/sale-hub';
import { BUY, TwinView, twinMeta, twinPage } from '@/features/vehicles/twin';
import { matrixMeta, matrixPage, MatrixView } from '@/features/vehicles/year-place';
import type { PageTree } from '@/features/vehicles/full-depth';

// /buy (one route for the whole tree, so the Worker carries one route file): /buy lists the makes; then the buying
// help pages of the local SEO release (/buy/<sale term>/<place>, migration 0095); then the for-sale twin of every
// vehicle page (migration 0097): /buy/<make>[/<model>[/<year>[/<trim>[/<place>[/<colour>]]]]] and
// /buy/.../<trim>/colour/<colour>. Rendered on demand with no ISR entry (no KV write per page); the Worker's edge copy
// keeps the vehicle pages for 6 hours (src/lib/edge/page-cache.ts, PROGRAMMATIC). REQ-678: below a model year,
// /buy/<make>/<model>/<year>/<place> is the year in an Ontario place; a trim address answers 301 (year-place.tsx).
const SALE: PageTree = { base: '/buy', term: null };
const matrix = (seg: string[]) => matrixPage(SALE, seg[0]!, seg[1]!, seg[2]!, seg.slice(3));
export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ seg?: string[] }> };

export async function generateMetadata({ params }: Params) {
  const seg = (await params).seg ?? [];
  if (!seg.length) return buyIndexMeta();
  const hub = await saleHubParts(seg);
  if (hub) return saleHubMeta(hub);
  if (seg.length >= 4) return matrixMeta(await matrix(seg), SALE);
  return twinMeta(await twinPage(BUY, seg));
}
export default async function Page({ params }: Params) {
  const seg = (await params).seg ?? [];
  if (!seg.length) return <BuyIndex />;
  const hub = await saleHubParts(seg);
  if (hub) return <SaleHub {...hub} />;
  if (seg.length >= 4) return <MatrixView p={await matrix(seg)} tree={SALE} />;
  return <TwinView {...await twinPage(BUY, seg)} />;
}
