import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { CostsAdmin, SpecsAdmin, type CostRow, type SpecRow } from '@/features/seo/CostsAdmin';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Page costs', path: '/admin/marketing/costs', noindex: true, description: 'Oil, tire and rim prices the car pages show, with their source and date.' });

// Admin > Marketing > Page costs (REQ-678, migration 5971).
export default async function AdminCosts() {
  const { user } = await page('/admin/marketing/costs');
  const rows = await door<CostRow[]>(user.id, 'admin_read', 'seo_costs', {}).catch(() => []);
  const specs = await door<SpecRow[]>(user.id, 'admin_read', 'vehicle_specs_entered', {}).catch(() => []);
  return (<>
    <PageHead title="Page costs" purpose="The oil, tire and rim prices that car pages show with their source and date, next to what our own recorded jobs cost." />
    <CostsAdmin rows={rows} refresh={['/admin/marketing/costs']} />
    <SpecsAdmin rows={specs} refresh={['/admin/marketing/costs']} />
  </>);
}
