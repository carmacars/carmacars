import { Extra } from '@/components/Extra';
import { UploadTray } from '@/features/uploads/UploadTray';
import { OnToday } from '@/features/staff/OnToday';
import '@/styles/portal.css';
import { SortPrefs } from '@/features/admin/SortTable';
import { mySorts } from '@/server/list-sorts';
import { requestUrl, staffGate } from '@/server/portal-access';
import '@/styles/owner.css';
import '@/styles/admin.css';
import '@/components/portal-ui/portal-ui.css';
import '@/components/portal-ui/queue.css';
import '@/styles/va.css';
import '@/styles/ui-kit.css';
import Link from '@/components/Link';
import { currentUser } from '@/server/portal/data';
import { DataCheckModal } from '@/features/data-checks/DataCheckModal';
import { dataChecks } from '@/server/data-checks';
import { PortalSwitch, SignOutOrExit } from '@/features/access/Access';
import { GuideBanner, GuideLink } from '@/features/guides/GuideFrame';
import { WhatsNew } from '@/features/whats-new/WhatsNew';
import { HelpStuckHelp } from '@/features/help/StuckHelp';
import { FilterFormUse } from '@/features/list-filters/FilterFormUse';
import { PushInvite } from '@/features/push/PushAlerts';
import { LocationSharer } from '@/features/location/LocationSharer';
import { VoiceEnhancerLazy as VoiceEnhancer } from '@/features/dictation/VoiceEnhancerLazy';
import { BrandMark } from '@/components/BrandMark';
import { AlertsBell } from '@/features/alerts/AlertsBell';
import { SoundAlerts } from '@/features/sounds/SoundAlerts';
import { AlertPulse } from '@/features/motion/AlertPulse';
import { LivePortal } from '@/features/live/realtime/LiveRefresh';
import { liveTokens } from '@/server/live';
import { AskScreen } from '@/features/ask/AskScreen';
import { CallerPopup } from '@/features/caller/CallerPopup';
// r44 (2790): calls in the browser: the phone bar on every page (incoming calls ring here, calls placed show here)
import { VoiceDock } from '@/features/phone/VoiceDock';
import { viewAs } from '@/server/view-as';
import { AssistantLauncher as AssistantPanel } from '@/features/assistant/AssistantLauncher';
import { door, rolesOf } from '@/server/door';
import { DoorProvider } from '@/features/admin/door';
import { StaffNav } from '@/features/staff/StaffNav';
import { HubBar } from '@/features/admin/HubBar';
import { staffHubs, staffSections } from '@/features/staff/nav';
import { RevampScope } from '@/features/admin/revamp/RevampScope';
import { REVAMP_STAFF } from '@/features/admin/revamp/scope';
import { heldFunctions, STAFF_FN_LABEL } from '@/features/staff/nav';
import { TermsGate } from '@/features/terms/TermsGate';
import { HomeAddressBanner, homeAddressOf, type HomeAddressState } from '@/features/staff/HomeAddress';
import { Counted } from '@/components/Counted';
import { Suspense } from 'react';
import { TownhallLink } from '@/features/townhall/TownhallLink';
import { ActivityBeat } from '@/features/staff-clock/ActivityBeat';
import { BugReportButton } from '@/features/bug-report/BugReport';
import { GuideMe } from '@/features/guide-me/GuideMe';
import { AccountMenu } from '@/components/AccountMenu';
import { MenuGroup } from '@/components/MenuGroup';
import { PhoneMore, TopLinks } from '@/features/top-bar/TopLinks';
import { staffCreate, staffTop } from '@/features/top-bar/links';
import { CreateMenu } from '@/features/top-bar/CreateMenu';
import { MessagesButton } from '@/features/messenger/MessagesButton';
import { AdminSearch } from '@/features/admin/AdminNav';

type StaffCounts = { open: number; chat: number; hot: number; due: number };
const NO_COUNTS: StaffCounts = { open: 0, chat: 0, hot: 0, due: 0 };
// the open tasks and the chats waiting (0060, for customer service and Sales) with the hot visitors on the site now (0086)
async function loadCounts(userId: string, office: boolean, held: string[]): Promise<StaffCounts> {
  const [digest, counts, checks] = await Promise.all([
    office ? door<{ open: number }>(userId, 'va_read', 'digest').catch(() => null) : null,
    office && (held.includes('cs') || held.includes('sales')) ? door<{ waiting: number; hot?: number }>(userId, 'va_read', 'chat_counts').catch(() => null) : null,
    held.includes('field') ? door<Array<{ due: boolean }>>(userId, 'field_read', 'check_list').catch(() => null) : null]);
  return { open: Number(digest?.open) || 0, chat: Number(counts?.waiting) || 0, hot: Number(counts?.hot) || 0, due: checks?.filter((c) => c.due).length ?? 0 };
}
// what looks wrong on the person's own record, in a pop-up (r48 FE 3197), read after the frame is sent
async function DataChecks({ userId }: { userId: string }) { return <DataCheckModal issues={await dataChecks(userId, 'staff')} />; }
async function AddressCard({ read, portal }: { read: Promise<HomeAddressState>; portal: 'va' | 'field' }) {
  const h = await read;
  return h.missing ? <OnToday><HomeAddressBanner portal={portal} /></OnToday> : null;
}
// shows its children only once the home address is in
async function AddressGate({ read, children }: { read: Promise<HomeAddressState>; children: React.ReactNode }) { return (await read).missing ? null : <>{children}</>; }

// The staff portal's frame (0197; docs/blueprint/05-va.md and 06-field.md): one portal for every kind of staff work. The
// menu holds the groups of every function the person has (customer service, fleet, finance, sales, field work); the
// role switcher (r48 ops: one for every role of the account, features/access) picks the office function the screens work in. Every page checks the function and the second factor itself
// (vaPage, requireStaff). 1154: the Academy link sits in the rail's header in every state, held or not.
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  // r48 speed: the roles and the view-as state together, then every read of the frame together (they were six round trips
  // one after another before any staff page could show)
  // an Admin viewing the portal as someone (read only) gets the pop-up's empty region and no live read (the Admin's own, in Admin)
  const [roles, viewing, sorts] = user ? await Promise.all([rolesOf(user.id).catch(() => null), viewAs().catch(() => null), mySorts()]) : [null, null, {}];
  // R48: the homes' and the shared pages' own gate here, above the loading boundary, so a refusal is a real 307 or 404
  // (server/portal-access.ts)
  const at = await requestUrl();
  if (at) await staffGate(at.path, at.sp);
  const held = heldFunctions(roles?.functions?.length ? roles.functions : [...(roles?.va_functions ?? (roles?.va ? [roles.va] : [])), ...(roles?.field ? ['field'] : [])]);
  const office = !!roles?.va;
  const staff = office || !!roles?.field;
  // r41: live updates (server/live.ts): the areas this person's functions read (field staff: the field area)
  const livePromise = user && staff ? liveTokens(user.id, office ? ['me', 'bookings', 'requests', 'leads', 'messages', 'field', 'tasks', 'calls'] : ['me', 'field', 'tasks']) : Promise.resolve({} as Awaited<ReturnType<typeof liveTokens>>);
  // not awaited: the frame is sent first and the counts and the address card follow (components/Counted.tsx)
  const countsP = user && roles && staff ? loadCounts(user.id, office, held) : Promise.resolve(NO_COUNTS);
  // the first sign-in (0059): the home address, asked on every page until it is in
  // 0325: view-as shows the frame exactly as the person sees it (the card too while their address is missing)
  // REQ-1456: only for the people who add rentals; a driver, Fleet or Finance person never does
  const sells = held.includes('sales') || held.includes('cs');
  const addressP = user && roles && staff && sells ? homeAddressOf(user.id, office ? 'va' : 'field') : null;
  const portal = office ? 'va' : 'field';
  const live = await livePromise;
  return (
    <div className="adm va">
      <div className="adm__frame">
        {staff && roles ? (
          <aside className="adm__rail">
            <div className="adm__who"><span className="muted"><BrandMark size={22} className="adm__mark" />{held.length > 2 ? <span title={held.map((f) => STAFF_FN_LABEL[f]).join(', ')}>{held.length} roles</span> : held.length > 1 ? held.map((f) => STAFF_FN_LABEL[f]).join(' and ') : office ? STAFF_FN_LABEL[roles.va!] : STAFF_FN_LABEL.field} · <b data-testid="account-email">{roles.preferred_name ?? roles.name ?? user?.email}</b></span>
              <span className="gd-frame-links">{user ? <AlertPulse topic={live.me} /> : null}{user && staff ? <LivePortal tokens={live} /> : null}<Counted read={countsP} empty={NO_COUNTS}>{(c) => <TopLinks links={staffTop(office ? roles.va : 'field', held)} counts={{ '/staff': c.open, '/staff/visitors': c.chat + c.hot, '/staff/field/check-in': c.due }} />}</Counted>{user ? <MessagesButton href="/staff/messages" /> : null}{user ? <CreateMenu links={staffCreate(held)} /> : null}{user ? <AlertsBell userId={user.id} href="/staff/alerts" /> : null}<AccountMenu label="Menu"><PhoneMore links={staffTop(office ? roles.va : 'field', held)} create={user ? staffCreate(held) : []} /><MenuGroup title="Help"><AssistantPanel portal={portal} />{user ? <WhatsNew portal="staff" userId={user.id} /> : null}{user && !viewing ? <GuideMe portal={portal} functions={held} /> : <GuideLink portal={portal} />}{user && staff && !viewing ? <SoundAlerts userId={user.id} topics={[live.me, live.leads, live.messages]} /> : null}{user && !viewing ? <BugReportButton portal={office ? 'staff' : 'field'} mineHref="/staff/bug-reports" /> : null}</MenuGroup><MenuGroup title="Account"><Link prefetch={false} className="btn btn--quiet btn--sm hd-act" href={office ? '/staff/profile' : '/staff/field/profile'} title="Profile" data-testid="va-profile-link"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.6-3.6 3.2-5.5 7-5.5s6.4 1.9 7 5.5" /></svg><span className="hd-lbl">Profile</span></Link><Link prefetch={false} className="btn btn--quiet btn--sm hd-act" href="/staff/academy" title="Academy" data-testid="va-academy-link"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8l9-4 9 4-9 4-9-4z" /><path d="M7 10v5c1.5 1.5 3 2 5 2s3.5-.5 5-2v-5" /></svg><span className="hd-lbl">Academy</span></Link><SignOutOrExit /></MenuGroup></AccountMenu></span>
              </div>
            <PortalSwitch current="va" />
            {/* REQ-984: the search box on every page (booking number, name or plate) */}
            <div className="adm__find"><AdminSearch staff /></div>
            {/* r35 part C (1505): the weekly townhall's call link, on every staff portal */}
            {user && !viewing ? <TownhallLink userId={user.id} /> : null}
            {/* 1800: the inactivity tracker (the fact of activity only) for the staff who clock in */}
            {user && !viewing && (held.includes('cs') || held.includes('fleet') || held.includes('finance')) ? <ActivityBeat /> : null}
            <Counted read={countsP} empty={NO_COUNTS}>{(c) => <StaffNav functions={held} open={c.open} chat={c.chat} hot={c.hot} manager={!!roles.manager} />}</Counted>
          </aside>
        ) : <div />}
        <div className="adm__main">{/* r48 FE (3197): what looks wrong on the person's own record, in a pop-up */}{staff && user && !viewing ? <Suspense fallback={null}><DataChecks userId={user.id} /></Suspense> : null}{addressP ? <Suspense fallback={null}><AddressCard read={addressP} portal={portal} /></Suspense> : null}{staff && user ? <GuideBanner portal={portal} userId={user.id} /> : null}{staff && user ? <HelpStuckHelp portal={portal} /> : null}{staff && user ? <FilterFormUse /> : null}{staff && user ? <AskScreen base="/staff" quiet={Boolean(viewing)} topic={live.me} /> : null}{office && user ? <CallerPopup portal="va" quiet={Boolean(viewing)} topic={live.calls} /> : null}{staff && user ? <VoiceDock quiet={Boolean(viewing)} dialer={Boolean(office)} /> : null}{staff && user && addressP ? <Suspense fallback={null}><AddressGate read={addressP}><PushInvite portal={office ? 'staff' : 'field'} home={office ? '/staff' : ['/staff', '/staff/field']} userId={user.id} /></AddressGate></Suspense> : null}{staff && user && !viewing ? <LocationSharer /> : null}{staff && user && !viewing ? <VoiceEnhancer /> : null}{staff ? <HubBar hubs={staffHubs(held)} sections={staffSections(held)} meHref={office ? '/staff/profile' : '/staff/field/profile'} /> : null}<DoorProvider kind="va"><RevampScope list={REVAMP_STAFF}><SortPrefs saved={sorts}>{staff && user ? <TermsGate userId={user.id} portal={office ? 'staff' : 'field'}>{children}</TermsGate> : children}</SortPrefs></RevampScope></DoorProvider></div>
      </div>
      {/* REQ-1370: photos still on their way. In the portals only: in the root layout every public page carried it */}<Extra><UploadTray /></Extra>
    </div>
  );
}
