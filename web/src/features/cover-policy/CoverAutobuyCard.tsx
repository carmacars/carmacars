import { rpc } from '@/lib/db/repo';
import { realUser } from '@/server/portal/data';
import { connection } from '@/server/cover-buy';
import { Card, Table, t } from '@/features/admin/ui';
import { CoverAutobuyForm } from './CoverAutobuyForm';

type Would = { booking_number: string; pickup_at: string };

// REQ-1451: the stop switch and daily limit of automatic policy buying, and what it would have bought while it could not.
export async function CoverAutobuyCard() {
  const user = await realUser();
  if (!user) return null;
  const s = (await rpc('cover_autobuy_get' as never, { p_by: user.id } as never, { role: 'service_role' }).catch(() => null)) as unknown as
    { enabled: boolean; daily_limit_cents: number; would_buy: Would[] } | null;
  if (!s) return null;
  return (
    <Card title="Buying Protection Plan policies automatically" testId="cover-autobuy-card">
      <div className="stack">
        <p>{!s.enabled ? 'Off. Policies are bought by hand.' : connection() ? 'On.' : 'On, but the RentalCover key and production address are not set, so nothing is bought.'}</p>
        <CoverAutobuyForm enabled={s.enabled} dailyLimit={s.daily_limit_cents / 100} />
        <Table<Would> order="by pickup" rows={s.would_buy} rowKey={(x) => x.booking_number} empty="Nothing it would have bought." cols={[{ key: 'booking_number', label: 'Would have bought for' }, { key: 'pickup_at', label: 'Pickup', render: (x) => t(x.pickup_at) }]} />
      </div>
    </Card>
  );
}
