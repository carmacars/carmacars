import { rpc } from '@/lib/db/repo';
import { ReleaseButton } from '@/features/tracker-customer/ReleaseButton';
import { Card, Table, t } from '@/features/admin/ui';

type Customer = { user_id: string; name: string | null; email: string; joined: string; points: number | null; alerts_30d: number;
  devices: Array<{ id: string; serial: string; name: string; last_report: string | null; battery_pct: number | null }> };

// REQ-1180: the people who use CarmaCars trackers without renting (their own account, no car), and a way to free a tracker that was claimed by mistake.
export async function TrackerCustomers({ adminId }: { adminId: string }) {
  const rows = ((await rpc('server_tracker_customers_admin', { p_user: adminId }, { role: 'service_role' }).catch(() => null)) as unknown as Customer[] | null) ?? [];
  return (
    <Card title={`Tracker customers (${rows.length})`} id="customers" testId="tracker-customers">
      <Table<Customer> order="one row a customer" testId="customers" rows={rows} empty="No customer has added a tracker yet." cols={[
        { key: 'who', label: 'Customer', render: (c) => <>{c.name ?? c.email}<br /><span className="small muted">{c.email}</span></> },
        { key: 'points', label: 'Points', render: (c) => (c.points ?? 0).toLocaleString('en-CA') },
        { key: 'alerts', label: 'Alerts, 30 days', render: (c) => c.alerts_30d },
        { key: 'devices', label: 'Trackers', render: (c) => (
          <ul className="stack">{/* order: the trackers in the order added */ c.devices.map((d) => (
            <li key={d.id}><b>{d.name}</b> <code>{d.serial}</code> · {d.last_report ? t(d.last_report) : 'no signal yet'}{d.battery_pct != null ? ` · ${d.battery_pct}%` : ''}{' '}
              <ReleaseButton deviceId={d.id} name={d.name} testId={`release-${d.serial}`} />
            </li>))}</ul>) }]} />
    </Card>
  );
}
