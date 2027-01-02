import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { door, requireInvestor } from '@/server/door';
import { Requests } from '@/features/investor/Requests';
import { money } from '@/lib/format';
import { auth } from '@/lib/auth';
import { notifyReach } from '@/server/sign-in-settings';
import { NotifyChannelCard } from '@/features/portal/NotifyChannel';
import { PushAlerts } from '@/features/push/PushAlerts';
import { NotifyPanel } from '@/features/notifications/NotifyPanel';
import { AppProfile } from '@/features/app-shell/AppProfile';
import { ChangeEmail } from '@/features/portal/ChangeEmail';
import { SignInSettings } from '@/features/portal/SignInSettings';
import { signInState } from '@/server/sign-in-settings';
import { selfProfile } from '@/server/self-profile';
import { SelfProfile } from '@/features/portal/SelfProfile';
import { PROFILE, REQUESTS } from '@/features/app-words/investor';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: PROFILE.title, path: '/investor/profile', noindex: true, description: 'Contact details, notices and sign-in.' });

type Home = { investor: { legal_name: string; email: string | null; phone: string | null; address: string | null }; bank_last4: string | null; election_effective_month: string;
  investments: Array<{ id: string; invested_amount_cents: number; investment_date: string }>; documents?: unknown };

// Account (07-investor.md section 2; r27 portals: its file list moved to Documents, Your files, with links): contact
// details read-only, bank account last four, the notices an investor may send, two-step sign-in.
export default async function Profile() {
  const { user } = await requireInvestor('/investor/profile');
  const [h, factors] = await Promise.all([door<Home>(user.id, 'investor_read', 'home'), (await auth()).mfaFactors().catch(() => [])]);
  const [nc, si, sp] = await Promise.all([notifyReach(user.id), signInState(user.id), selfProfile(user.id)]);
  const twoStep = factors.some((f) => f.verified);
  const eff = new Intl.DateTimeFormat('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${h.election_effective_month}T12:00:00Z`));
  return (
    <div className="stack">
      <ChromePageHeader title={PROFILE.title} purpose={PROFILE.purpose} />
      <section className="pt-card" aria-labelledby="ct-t"><h2 className="d4" id="ct-t">{PROFILE.contact}</h2>
        <dl className="pt-dl"><div><dt>{PROFILE.name}</dt><dd>{h.investor.legal_name}</dd></div><div><dt>{PROFILE.email}</dt><dd>{h.investor.email || user.email || PROFILE.none}</dd></div><div><dt>{PROFILE.phone}</dt><dd>{h.investor.phone ?? PROFILE.none}</dd></div>
          <div><dt>{PROFILE.address}</dt><dd>{h.investor.address ?? PROFILE.none}</dd></div><div><dt>{PROFILE.bank}</dt><dd>{PROFILE.bankEnding(h.bank_last4)}</dd></div></dl>
        <p className="small">{PROFILE.askUs}</p>
      </section>
      {sp && <SelfProfile data={sp} />}
      {si ? <SignInSettings state={si} /> : <section className="pt-card"><ChangeEmail current={h.investor.email} /></section>}
      {nc && <NotifyChannelCard reach={nc} />}
      <PushAlerts userId={user.id} portal="investor" />
      {/* r48 (3260): each kind of notification by channel, quiet hours, instant or a summary */}
      <NotifyPanel userId={user.id} portal="investor" idp="np-investor" />
      <AppProfile userId={user.id} lock />
      <Requests investments={h.investments.map((x) => ({ id: x.id, label: REQUESTS.investmentLabel(money(x.invested_amount_cents, { cents: true }), x.investment_date) }))} effective={eff} />
      <p className="small muted">{PROFILE.filesAt} <Link className="link" href="/investor/documents?tab=files">{PROFILE.filesLink}</Link>.</p>
      <section className="pt-card" aria-labelledby="ts-t" data-testid="two-step-offer"><h2 className="d4" id="ts-t">{PROFILE.twoStep}</h2>
        {twoStep ? <p className="small">{PROFILE.twoStepOn}</p>
          : <><p className="small">{PROFILE.twoStepOff}</p><Link className="btn btn--ghost btn--sm" href="/two-step/setup?next=/investor/profile">{PROFILE.twoStepSetup}</Link></>}</section>
      <AppProfile userId={user.id} deletion />
    </div>
  );
}
