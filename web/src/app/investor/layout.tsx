import { GuideMe } from '@/features/guide-me/GuideMe';
import { AccountMenu } from '@/components/AccountMenu';
import '@/styles/portal.css';
import { SortPrefs } from '@/features/admin/SortTable';
import { mySorts } from '@/server/list-sorts';
import '@/components/portal-ui/portal-ui.css';
import '@/styles/portal-revamp.css';
import '@/styles/investor.css';
import '@/styles/ui-kit.css';
import { InvestorNav } from '@/features/investor/InvestorNav';
import { PortalSwitch, SignOutOrExit } from '@/features/access/Access';
import { currentUser } from '@/server/portal/data';
import { GuideBanner } from '@/features/guides/GuideFrame';
import { WhatsNew } from '@/features/whats-new/WhatsNew';
import { HelpStuckHelp } from '@/features/help/StuckHelp';
import { PushInvite } from '@/features/push/PushAlerts';
import { TermsGate } from '@/features/terms/TermsGate';
import { door, rolesOf } from '@/server/door';
import { investorGate, requestPath } from '@/server/portal-access';

// The investor area (07-investor.md): statements for existing investors only. Not linked from anywhere
// public, not in the sitemap, disallowed in robots.txt and sent with noindex.
export default async function InvestorLayout({ children }: { children: React.ReactNode }) {
  // R49: the page's own gate here, above the loading boundary (the investor skeleton), so a refusal is a real 307 and
  // another investor's statement a real 404 (server/portal-access.ts investorGate). Each page keeps its own check.
  const path = await requestPath();
  if (path) await investorGate(path);
  const user = await currentUser();
  const roles = user ? await rolesOf(user.id).catch(() => null) : null;
  const investor = roles?.investor ?? false;
  // the investor deck (0083): for investors while the Admin shows it, for Admins always
  const deck = investor ? await door<{ visible: boolean }>(user!.id, 'investor_read', 'deck_visible').then((r) => r.visible).catch(() => false) : roles?.admin ?? false;
  return (
    <div className="pt pt--lux pt--rv pt--dock">
      <div className="container iv-frame" style={{ paddingBlock: 'var(--s-4) var(--s-6)' }}>
        {user && (
          <div className="pt__top iv-top">
            <div className="pt__hello"><p className="small muted">Investor portal · <b data-testid="account-email">{user.email}</b></p>
              <span className="gd-frame-links"><AccountMenu>{investor && <WhatsNew portal="investor" userId={user.id} />}{investor && <GuideMe portal="investor" />}<SignOutOrExit /></AccountMenu></span></div>
            <PortalSwitch current="investor" />
            <InvestorNav deck={deck} investor={investor} />
            {investor && <GuideBanner portal="investor" userId={user.id} />}{investor && <HelpStuckHelp portal="investor" />}
            {investor && <PushInvite portal="investor" home="/investor" />}
          </div>
        )}
        <div className="iv-body">{user && investor ? <TermsGate userId={user.id} portal="investor"><SortPrefs saved={await mySorts()}>{children}</SortPrefs></TermsGate> : children}</div>
      </div>
    </div>
  );
}
