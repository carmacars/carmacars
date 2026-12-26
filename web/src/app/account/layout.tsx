import { Extra } from '@/components/Extra';
import { UploadTray } from '@/features/uploads/UploadTray';
import { AccountMenu } from '@/components/AccountMenu';
import { GuideMe } from '@/features/guide-me/GuideMe';
import '@/styles/portal.css';
import { SortPrefs } from '@/features/admin/SortTable';
import { mySorts } from '@/server/list-sorts';
import '@/components/portal-ui/portal-ui.css';
import '@/styles/portal-revamp.css';
import '@/styles/ui-kit.css';
import { redirect } from 'next/navigation';
import { rpc } from '@/lib/db/repo';
import { rolesOf } from '@/server/door';
import { PortalNav, RenterMore } from '@/features/portal/PortalNav';
import { currentUser } from '@/server/portal/data';
import { DataCheckModal } from '@/features/data-checks/DataCheckModal';
import { dataChecks } from '@/server/data-checks';
import { viewAs } from '@/server/view-as';
import { PortalSwitch, SignOutOrExit } from '@/features/access/Access';
import { GuideBanner } from '@/features/guides/GuideFrame';
import { WhatsNew } from '@/features/whats-new/WhatsNew';
import { HelpStuckHelp } from '@/features/help/StuckHelp';
import { TermsGate } from '@/features/terms/TermsGate';
import { PushInvite } from '@/features/push/PushAlerts';
import { LocationSharer } from '@/features/location/LocationSharer';
import { LivePortal } from '@/features/live/realtime/LiveRefresh';
import { liveTokens } from '@/server/live';

// The renter portal shell (02-booking-and-renter.md section 7): phone-first tabs, then the page.
// Each page checks the session itself (a page without one redirects to sign in).
import { VoiceEnhancerLazy as VoiceEnhancer } from '@/features/dictation/VoiceEnhancerLazy';

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) return <>{children}</>;
  const [unread, v, roles, live, messages, sorts] = await Promise.all([
    rpc('my_unread_count', {}, { role: 'authenticated', userId: user.id }).then(Number).catch(() => 0),
    viewAs(),
    rolesOf(user.id).catch(() => null),
    // r41: live updates (server/live.ts): the renter's own trips (status, payment, agreement) and alerts
    liveTokens(user.id, ['me', 'renter']),
    // REQ-982: the conversations with a message the renter has not read (the Messages link's number)
    rpc('server_msg_renter' as never, { p_user: user.id, p_call: 'unread', p: {} } as never, { role: 'service_role' }).then((r) => Number((r as { n?: number } | null)?.n) || 0).catch(() => 0),
    mySorts()
  ]);
  // an Admin account has no renter portal (the owner, November 7): its renter profile and bookings stay on file
  if (roles?.admin && !v) redirect('/admin');
  return (
    <div className="pt pt--lux pt--rv pt--renter pt--dock">
      <div className="wrap pt__top">
        <div className="pt__hello">
          <p className="small muted">{v ? 'Viewing as' : 'Signed in as'} <b data-testid="account-email">{user.email}</b></p>
          <span className="gd-frame-links"><AccountMenu><RenterMore unread={unread || 0} /><WhatsNew portal="renter" userId={user.id} /><GuideMe portal="renter" /><SignOutOrExit /></AccountMenu></span>
        </div>
        <PortalSwitch current="account" />
        <PortalNav unread={unread || 0} messages={messages} />
        <GuideBanner portal="renter" userId={user.id} /><HelpStuckHelp portal="renter" />
        <PushInvite portal="renter" home="/account" />
        <LocationSharer />
        <LivePortal tokens={live} />
      </div>
      <div className="wrap pt__body">{/* r48 FE (3197) */}{!(await viewAs().catch(() => null)) && <DataCheckModal issues={await dataChecks(user.id, 'renter')} />}<TermsGate userId={user.id} portal="renter"><SortPrefs saved={sorts}>{children}</SortPrefs></TermsGate><VoiceEnhancer /></div>
      {/* REQ-1370: photos still on their way. In the portals only: in the root layout every public page carried it */}<Extra><UploadTray /></Extra>
    </div>
  );
}
