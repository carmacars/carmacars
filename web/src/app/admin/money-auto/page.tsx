import { pageMeta } from '@/features/seo/meta';
import { requireAdmin } from '@/server/admin/data';
import { PageHead } from '@/features/admin/ui';
import { BillPay } from '@/features/money-auto/BillPay';
import { CityPay } from '@/features/money-auto/CityPay';
import { MoneyAuto } from '@/features/money-auto/MoneyAuto';
import { billPayView } from '@/server/bill-pay';
import { cityPayView } from '@/server/city-pay';
import { moneyAutoView } from '@/server/money-auto-view';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Automatic releases', path: '/admin/money-auto', noindex: true, description: 'Deposit releases, refunds and payouts that go by themselves when every check passes.' });

// REQ-1446: money that releases itself by checklist, with the switch.
export default async function MoneyAutoPage() {
  const { user } = await requireAdmin('/admin/money-auto');
  const [v, bill, city] = await Promise.all([moneyAutoView(user.id), billPayView(user.id), cityPayView(user.id)]);
  return (<><PageHead title="Automatic releases" kicker="Payments" /><MoneyAuto v={v} /><BillPay v={bill} /><CityPay v={city} /></>);
}
