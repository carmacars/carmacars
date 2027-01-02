import { Extra } from '@/components/Extra';
import { UploadTray } from '@/features/uploads/UploadTray';
import { CreateMenu } from '@/features/top-bar/CreateMenu';
import { MessagesButton } from '@/features/messenger/MessagesButton';
import '@/styles/portal.css';
import { SortPrefs } from '@/features/admin/SortTable';
import { mySorts } from '@/server/list-sorts';
import '@/styles/owner.css';
import '@/styles/admin.css';
import '@/components/portal-ui/portal-ui.css';
import '@/styles/admin-ui.css';
import '@/styles/ui-kit.css';
import { realUser as currentUser } from '@/server/portal/data';
import { AdminNav, AdminSearch } from '@/features/admin/AdminNav';
import { JUMP } from '@/features/admin/jumpPages';
import { ADMIN_HUBS, ADMIN_SECTIONS } from '@/features/admin/hubs';
import { HubBar } from '@/features/admin/HubBar';
import { RevampScope } from '@/features/admin/revamp/RevampScope';
import { REVAMP_ADMIN } from '@/features/admin/revamp/scope';
import { AdminCommand } from '@/features/admin/shell/AdminCommand';
import { adminGate, requireAdmin } from '@/server/admin/data';
import { adminMoved, requestUrl } from '@/server/portal-access';
import { PortalSwitch, SignOutOrExit } from '@/features/access/Access';
import { GuideBanner, GuideLink } from '@/features/guides/GuideFrame';
import { WhatsNew } from '@/features/whats-new/WhatsNew';
import { HelpStuckHelp } from '@/features/help/StuckHelp';
import { FilterFormUse } from '@/features/list-filters/FilterFormUse';
import { PushInvite } from '@/features/push/PushAlerts';
import { AssistantLauncher as AssistantPanel } from '@/features/assistant/AssistantLauncher';
import { greetName } from '@/features/admin/today/greeting';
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
import { viewAsCookieSet } from '@/server/view-as';
import { BugReportButton } from '@/features/bug-report/BugReport';
import { GuideMe } from '@/features/guide-me/GuideMe';
import { AccountMenu } from '@/components/AccountMenu';
import { MenuGroup } from '@/components/MenuGroup';
import { PreviewAs } from '@/features/view-as/PreviewAs';
import { adminCounts } from '@/server/admin-counts';
import { VoiceEnhancerLazy as VoiceEnhancer } from '@/features/dictation/VoiceEnhancerLazy';
import { PhoneMore, TopLinks } from '@/features/top-bar/TopLinks';
import { ADMIN_CREATE, ADMIN_TOP } from '@/features/top-bar/links';


// The admin portal's frame (docs/blueprint/03-admin.md; simpler since October 16, 2026): who is signed in, one search
// box, seven groups of pages with the counts that need someone. Every page checks the Admin role and two-step sign-in itself (requireAdmin);
// the frame shows the rail only to an Admin.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  // r48 speed: the gate and the view-as cookie together, then the rail's counts, the chat counts and the live tokens
  // together (they were one after another: five round trips before any admin page could show)
  const [gate, viewing, sorts] = user ? await Promise.all([adminGate(user).catch(() => null), viewAsCookieSet().catch(() => false), mySorts()]) : [null, false, {}];
  // R48: the page's own gate here, above the loading boundary, so a refusal is a real 307 (server/portal-access.ts)
  const at = await requestUrl();
  if (at && !/^\/admin\/no-access\/?$/.test(at.path)) { await requireAdmin(at.path); adminMoved(at.path, at.sp); }
  // while viewing a portal as someone, the pop-up keeps its region and reads nothing (the phone reads answer the viewed person)
  // r41: live updates (server/live.ts): the frame's areas, read alongside the rail's counts
  const livePromise = user && gate?.admin ? liveTokens(user.id, ['me', 'bookings', 'requests', 'leads', 'messages', 'field', 'tasks', 'calls']) : Promise.resolve<Awaited<ReturnType<typeof liveTokens>>>({});
  // the same read the To do page waits for first (server/admin-counts.ts), so the frame is not queued behind the page's heavy reads
  const counts: Record<string, number> = user && gate?.admin ? await adminCounts(user.id) : {};
  const live = await livePromise;
  return (
    <div className="adm">
      <div className="adm__frame">
        {gate?.admin ? (
          <aside className="adm__rail">
            <div className="adm__who"><span className="muted"><BrandMark size={22} className="adm__mark" />Admin · <b data-testid="account-email">{gate.name ?? user?.email}</b></span>
              <span className="gd-frame-links">{user ? <AlertPulse topic={live.me} /> : null}{user && gate?.admin ? <LivePortal tokens={live} /> : null}<TopLinks links={ADMIN_TOP} counts={counts} />{user ? <MessagesButton href="/admin/messages" /> : null}{user && !viewing ? <CreateMenu links={ADMIN_CREATE} /> : null}{user ? <AlertsBell userId={user.id} href="/admin/alerts" /> : null}<AccountMenu label="Menu"><PhoneMore links={ADMIN_TOP} create={user && !viewing ? ADMIN_CREATE : []} /><MenuGroup title="Help"><AssistantPanel portal="admin" greeting={greetName(gate)} />{user ? <WhatsNew portal="admin" userId={user.id} /> : null}{user && gate?.admin && !viewing ? <GuideMe portal="admin" admin /> : <GuideLink portal="admin" />}{user && gate?.admin && !viewing ? <SoundAlerts userId={user.id} topics={[live.me, live.leads, live.messages]} /> : null}{user ? <BugReportButton portal="admin" mineHref="/admin/bug-reports?mine=1" /> : null}</MenuGroup><MenuGroup title="Account">{user && gate?.admin && !viewing ? <PreviewAs /> : null}<SignOutOrExit /></MenuGroup></AccountMenu></span>
              </div>
            <PortalSwitch current="admin" />
            <div className="adm__find"><AdminSearch /><AdminCommand groups={JUMP} /></div>
            <AdminNav counts={counts} />
          </aside>
        ) : <div />}
        <div className="adm__main">{gate?.admin && user ? <GuideBanner portal="admin" userId={user.id} /> : null}{gate?.admin && user ? <HelpStuckHelp portal="admin" /> : null}{gate?.admin && user ? <FilterFormUse /> : null}{gate?.admin && user ? <PushInvite portal="admin" home="/admin" userId={user.id} /> : null}{gate?.admin && user ? <AskScreen base="/admin" quiet={Boolean(viewing)} topic={live.me} /> : null}{gate?.admin && user ? <CallerPopup portal="admin" quiet={Boolean(viewing)} topic={live.calls} /> : null}{gate?.admin && user ? <VoiceDock quiet={Boolean(viewing)} dialer /> : null}{gate?.admin ? <HubBar hubs={ADMIN_HUBS} sections={ADMIN_SECTIONS} counts={{ '/admin/listings': counts.rowListings ?? 0, '/admin/applications': counts.rowApplications ?? 0, '/admin/tolls': counts.rowTolls ?? 0,
          '/admin/owner-money?tab=invoices': counts.rowStatements ?? 0, '/admin/owner-money?tab=statements': counts.rowStatements ?? 0, '/admin/money?tab=day': counts.rowRefunds ?? 0 }} /> : null}{gate?.admin && user ? <VoiceEnhancer /> : null}<RevampScope list={REVAMP_ADMIN}><SortPrefs saved={sorts}>{children}</SortPrefs></RevampScope></div>
      </div>
      {/* REQ-1370: photos still on their way. In the portals only: in the root layout every public page carried it */}<Extra><UploadTray /></Extra>
    </div>
  );
}
