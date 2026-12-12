import Link from '@/components/Link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { realUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { portalsFor } from '@/server/portals';
import { CHOOSE_PORTAL as W, portalCard } from '@/features/access/portal-list';
import { SignOutOrExit } from '@/features/access/Access';
import { LAST_PORTAL_COOKIE, orderCards, PortalChooser } from '@/features/access/PortalChooser';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Choose a portal', path: '/choose-portal', noindex: true, description: 'Choose which CarmaCars portal to open.' });

// After sign-in, for a person with more than one portal (an Admin who also works as an assistant, an owner who is
// also an investor). One card per portal, the last one used first (0720); the frame of each portal links to the others too.
// The list and its words: src/features/access/portal-list.ts (shared with the native app's chooser).
export default async function ChoosePortal({ searchParams }: { searchParams: Promise<{ password?: string }> }) {
  const user = await realUser();
  if (!user) redirect('/sign-in?next=/choose-portal');
  const { password } = await searchParams;
  const roles = await rolesOf(user.id);
  const list = portalsFor(roles);
  if (list.length === 1) redirect(list[0]!.href);
  const last = (await cookies()).get(LAST_PORTAL_COOKIE)?.value ?? null;
  const known = list.some((p) => p.key === last) ? last : null;
  return (
    <PortalChooser email={user.email} last={known} cards={orderCards(list.map((p) => portalCard(p, roles)), known)}
      banner={password ? <p className="alert alert--ok" role="status"><span className="alert__title">{W.passwordSaved}</span><span>{W.passwordSavedBody}</span></p> : null}
      footer={<div className="cp__foot">
        {!list.length && <p>{W.none} <Link className="link" href="/cars">{W.noneLink}</Link>.</p>}
        {roles.admin && <p className="small muted">{W.admin} <Link prefetch={false} className="link" href="/admin/portals">{W.adminLink}</Link>.</p>}
        <SignOutOrExit className="btn btn--ghost" />
      </div>} />
  );
}
