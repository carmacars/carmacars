import { Extra } from '@/components/Extra';
import { UploadTray } from '@/features/uploads/UploadTray';
import { GuideMe } from '@/features/guide-me/GuideMe';
import { AccountMenu } from '@/components/AccountMenu';
import '@/styles/portal.css';
import { SortPrefs } from '@/features/admin/SortTable';
import { mySorts } from '@/server/list-sorts';
import { ownerMoved, requestUrl } from '@/server/portal-access';
import { requireOwner } from '@/server/owner/data';
import '@/styles/owner.css';
import '@/components/portal-ui/portal-ui.css';
import '@/styles/portal-revamp.css';
import '@/styles/ui-kit.css';
import { rpc } from '@/lib/db/repo';
import { OwnerMore, OwnerNav } from '@/features/owner/OwnerNav';
import { currentUser } from '@/server/portal/data';
import { DataCheckModal } from '@/features/data-checks/DataCheckModal';
import { dataChecks } from '@/server/data-checks';
import { viewAs } from '@/server/view-as';
import { PortalSwitch, SignOutOrExit } from '@/features/access/Access';
import { GuideBanner } from '@/features/guides/GuideFrame';
import { WhatsNew } from '@/features/whats-new/WhatsNew';
import { HelpStuckHelp } from '@/features/help/StuckHelp';
import { FilterFormUse } from '@/features/list-filters/FilterFormUse';
import { TermsGate } from '@/features/terms/TermsGate';
import { PushInvite } from '@/features/push/PushAlerts';
import { LocationSharer } from '@/features/location/LocationSharer';
import { LivePortal } from '@/features/live/realtime/LiveRefresh';
import { liveTokens } from '@/server/live';

// The owner portal shell (04-owner.md): the same phone-first frame as the renter portal. Each page
// checks the session and the owner role itself (requireOwner).
import { VoiceEnhancerLazy as VoiceEnhancer } from '@/features/dictation/VoiceEnhancerLazy';

export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  // R48: the home's own gate here, above the loading boundary, so a refusal is a real 307 (server/portal-access.ts). The
  // other owner pages keep their own checks (some open from emailed links without a session).
  const at = await requestUrl();
  if (at && /^\/owner\/?$/.test(at.path)) await requireOwner('/owner');
  if (at) ownerMoved(at.path, at.sp);
  const user = await currentUser();
  if (!user) return <>{children}</>;
  // the refusal page of someone who is not an owner: no owner frame (its menu, alerts, live reads and their server
  // actions are not theirs; an action there with a stray view-as cookie was sent to Read only)
  if (at && /^\/owner\/not-an-owner\/?$/.test(at.path)) return <div className="pt pt--lux"><div className="wrap pt__body">{children}</div></div>;
  const [unread, partner, live, messages, sorts] = await Promise.all([
    rpc('my_unread_count', {}, { role: 'authenticated', userId: user.id }).then(Number).catch(() => 0),
    rpc('partner_agreement_state', { p_by: user.id }, { role: 'service_role' }).then((r) => !!r).catch(() => false),
    // r41: live updates (server/live.ts): the owner's own bookings and alerts
    liveTokens(user.id, ['me', 'owner']),
    // REQ-982: the owner's unread messages from CarmaCars (the Messages link's number)
    rpc('server_msg_owner' as never, { p_user: user.id, p_call: 'unread', p: {} } as never, { role: 'service_role' }).then((r) => Number((r as { n?: number } | null)?.n) || 0).catch(() => 0),
    mySorts()
  ]);
  return (
    <div className="pt pt--lux pt--rv pt--dock">
      <div className="wrap pt__top">
        <div className="pt__hello">
          <p className="small muted">{partner ? 'Partner portal' : 'Owner portal'} · <b data-testid="account-email">{user.email}</b></p>
          <span className="gd-frame-links"><AccountMenu><OwnerMore unread={unread || 0} partner={partner} /><WhatsNew portal={partner ? 'partner' : 'owner'} userId={user.id} /><GuideMe portal="owner" /><SignOutOrExit /></AccountMenu></span>
        </div>
        <PortalSwitch current="owner" />
        <OwnerNav unread={unread || 0} messages={messages} partner={partner} />
        <GuideBanner portal="owner" userId={user.id} name={partner ? 'Partner' : undefined} /><HelpStuckHelp portal="owner" /><FilterFormUse />
        <PushInvite portal="owner" home="/owner" userId={user.id} />
        <LocationSharer />
        <LivePortal tokens={live} />
      </div>
      <div className="wrap pt__body">{/* r48 FE (3197) */}{!(await viewAs().catch(() => null)) && <DataCheckModal issues={await dataChecks(user.id, 'owner')} />}<TermsGate userId={user.id} portal="owner"><SortPrefs saved={sorts}>{children}</SortPrefs></TermsGate><VoiceEnhancer /></div>
      {/* REQ-1370: photos still on their way. In the portals only: in the root layout every public page carried it */}<Extra><UploadTray /></Extra>
    </div>
  );
}
