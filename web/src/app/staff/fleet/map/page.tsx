import { pageMeta } from '@/features/seo/meta';
import { vaPage, FN_LABEL } from '@/server/va';
import { door } from '@/server/door';
import { PageHead, Tabs } from '@/features/admin/ui';
import { FleetTracking } from '@/features/tracking/FleetTracking';
import type { Fleet } from '@/features/tracking/model';
import { TrackerEventsPanel } from '@/features/tracking/TrackerEvents';
import type { TrackerEvents } from '@/features/tracking/events';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Fleet map', path: '/staff/fleet/map', noindex: true, description: 'Every car on the map with its renter, trips and alerts.' });

const TITLE: Record<string, string> = { fleet: 'Fleet map' };

// Fleet > Fleet map (r27 consolidation: Admin's Cars > Fleet tracking for the fleet role, its own menu link): the live
// panel, the alerts and the trips; the trackers and their settings stay Admin's (the database checks both). r48 (3041):
// every staff function opens it (Find a car and the car and booking pages link to it), read only outside Fleet.
// REQ-1034: one view per tab (Cars, Alerts, Trips, Events), as Admin's Fleet tracking.
const VIEWS = ['cars', 'alerts', 'trips', 'events'] as const;
type View = (typeof VIEWS)[number];
const pick1 = (v: string | string[] | undefined) => (typeof v === 'string' && /^[0-9a-z-]{1,64}$/i.test(v) ? v : null);
export default async function FleetMap({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const tab: View = (VIEWS as readonly string[]).includes(String(sp.tab)) ? (sp.tab as View) : 'cars';
  const { user, aal, fn } = await vaPage('/staff/fleet/map');
  const [f, ev] = await Promise.all([door<Fleet>(user.id, 'ops_read', 'tracker_fleet', { _va: fn }, aal).catch(() => null),
    door<TrackerEvents>(user.id, 'ops_read', 'tracker_events', { _va: fn }, aal).catch(() => null)]);
  const at = new Date().getTime();
  const P = '/staff/fleet/map';
  const open = f?.alerts.filter((a) => !a.ack_at).length ?? 0;
  return (
    <>
      <PageHead title={TITLE[fn] ?? 'Car map'} kicker={FN_LABEL[fn]} purpose={fn === 'fleet' ? undefined : 'Read only.'} />
      <Tabs label="Car map" current={`${P}?tab=${tab}`} items={[[`${P}?tab=cars`, 'Cars'], [`${P}?tab=alerts`, 'Alerts', open], [`${P}?tab=trips`, 'Trips'],
        [`${P}?tab=events`, 'Events', ev?.flags.filter((x) => x.status === 'open').length]]} />
      {tab === 'events' ? <TrackerEventsPanel d={ev} staff />
        : f ? <FleetTracking initial={f} at={at} staff show={tab} focus={pick1(sp.car)} trip={pick1(sp.trip)} here={P} />
        : <p className="alert alert--error" role="alert"><span>Fleet tracking could not be read. Reload the page.</span></p>}
    </>
  );
}
