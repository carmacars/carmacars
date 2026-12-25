import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { rpc } from '@/lib/db/repo';
import { requireUser } from '@/server/portal/data';
import { AddTracker } from '@/features/tracker-customer/AddTracker';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'My trackers', path: '/account/trackers', noindex: true, description: 'Your CarmaCars trackers: where each one is, its battery and your points.' });

interface View { devices: Array<{ id: string; name: string; status: string; reported_at: string | null; battery_pct: number | null; power_on: boolean | null }>; points: number | null;
  trips: Array<{ device: string; started_at: string; ended_at: string; km: number; max_speed_kmh: number | null }>; alerts: Array<{ device: string; at: string; title: string; detail: string | null }> }
const at = (d: string) => new Date(d).toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' });

// REQ-1180: a person who uses CarmaCars trackers without renting: each tracker with its live status, the Rewards points it
// earns (a month of service is 100 points), and the same Rewards, referral link and Wallet pass as every account.
export default async function Trackers() {
  const user = await requireUser('/account/trackers');
  const v = (await rpc('server_tracker_customer_view', { p_user: user.id }, { role: 'service_role' }).catch(() => null)) as unknown as View | null;
  return (
    <>
      <ChromePageHeader title="My trackers" purpose="Where each tracker is, its battery, and the points it earns." testId="trackers-head"
        action={<Link prefetch={false} className="btn btn--ghost btn--sm" href="/account/rewards">Rewards</Link>} />
      {v ? (
        <section className="pt-card stack" aria-label="Your trackers" data-testid="tracker-list">
          {v.points !== null ? <p><b>{v.points.toLocaleString('en-CA')} points</b> <span className="muted small">(a month of service earns 100 per tracker)</span></p> : null}
          {v.devices.length ? <ul className="stack">{/* order: the trackers in the order added */ v.devices.map((d) => (
            <li key={d.id}><b>{d.name}</b>: {d.status}<br /><span className="small muted">{[d.reported_at ? `Last signal ${at(d.reported_at)}` : null, d.battery_pct !== null ? `Tracker battery ${d.battery_pct}%` : null, d.power_on === false ? 'Unplugged from the car' : null].filter(Boolean).join(' · ')}</span></li>))}</ul>
            : <p>No trackers yet.</p>}
        </section>
      ) : <section className="pt-card"><p>Add your tracker below to see it here and to earn points.</p></section>}
      {v && v.alerts.length ? (
        <section className="pt-card stack" aria-label="Alerts" data-testid="tracker-alerts"><h2 className="h3">Alerts</h2>
          <ul className="stack">{newestFirst(v.alerts, 'at').map((a) => <li key={a.device + a.at}><b>{a.title}</b><br /><span className="small muted">{[at(a.at), a.detail].filter(Boolean).join(' · ')}</span></li>)}</ul></section>) : null}
      {v && v.trips.length ? (
        <section className="pt-card stack" aria-label="Recent trips" data-testid="tracker-trips"><h2 className="h3">Recent trips</h2>
          <ul className="stack">{newestFirst(v.trips, 'started_at').map((t) => <li key={t.device + t.started_at}><b>{t.device}</b>: {t.km} km<br /><span className="small muted">{at(t.started_at)} to {new Date(t.ended_at).toLocaleTimeString('en-CA', { timeZone: 'America/Toronto', timeStyle: 'short' })}{t.max_speed_kmh ? ` · top speed ${t.max_speed_kmh} km/h` : ''}</span></li>)}</ul></section>) : null}
      <AddTracker />
    </>
  );
}
