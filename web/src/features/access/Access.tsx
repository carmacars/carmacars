import Link from '@/components/Link';
import { signOut } from '@/server/actions/auth';
import { currentUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { viewAs } from '@/server/view-as';
import { staffAccessReason, type StaffAccessReason } from '@/server/after-sign-in';
import { PORTAL_HOME, portalsFor, type PortalKey } from '@/server/portals';
import { oneStaffRole, rolesFor } from './roles';
import { RoleSwitcher } from './RoleSwitcher';
import { NOT_OWNER } from '@/features/app-words/owner-cars';

// Shared pieces of every portal's frame and refusal page: who is signed in, the portals that account has, and
// Sign out (or Exit, while an Admin views as someone).

/** Sign out. 0325: while an Admin views as someone the frame looks exactly as theirs (Sign out shown, and inert: it would
 *  sign the Admin out); the way back is Exit on the red banner, the only thing view-as adds. */
export async function SignOutOrExit({ className = 'btn btn--quiet btn--sm hd-act' }: { className?: string }) {
  if (await viewAs()) return <button className={className} type="button" aria-disabled="true" title="Read only while viewing: use Exit on the red banner" data-testid="sign-out-viewing"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H9M15 8l4 4-4 4M19 12H9" /></svg><span className="hd-lbl">Sign out</span></button>;
  return <form action={signOut}><button className={className} type="submit" title="Sign out"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H9M15 8l4 4-4 4M19 12H9" /></svg><span className="hd-lbl">Sign out</span></button></form>;
}

/** The role switcher of a portal frame (r48 ops; RoleSwitcher.tsx): every role of the account in one row, with the pages
 *  of the other roles under it. Nothing when the account has only this one role. `current` is the frame it sits in. */
export async function PortalSwitch({ current }: { current: PortalKey }) {
  const user = await currentUser();
  if (!user) return null;
  const roles = await rolesOf(user.id).catch(() => null);
  if (!roles) return null;
  const list = oneStaffRole(rolesFor(roles));
  if (list.length < 2) return null;
  return <RoleSwitcher roles={list} activeFn={roles.va} portal={current === 'field' ? 'va' : current} />;
}

const WHAT: Record<Exclude<PortalKey, 'account'>, { title: string; text: string }> = {
  admin: { title: 'This area is for CarmaCars admins', text: 'This account does not have admin access. If it should, ask an Admin to add the role in Admin > Staff.' },
  va: { title: 'This area is for CarmaCars staff', text: 'This account does not have a staff role. If you work with us, ask an Admin to add it.' },
  field: { title: 'This area is for CarmaCars staff doing field work', text: 'This account does not have field work. Ask an Admin if you think it should.' },
  investor: { title: 'No investments for this account', text: 'This area holds statements for existing investors, invited by CarmaCars.' },
  owner: { title: NOT_OWNER.title, text: NOT_OWNER.text }
};

/** A refusal page that says plainly who is signed in, and offers their own portals and Sign out. */
/** REQ-556 (7030): why a staff account is suspended or ended, in the person's own words. Shared by No access, My pay and the
 *  restore page. */
export function AccessReasonNote({ r }: { r: StaffAccessReason | null }) {
  if (!r) return null;
  return (
    <p className="alert alert--warn" role="status" data-testid="access-reason">
      <span className="alert__title">{r.state === 'ended' ? 'Your staff access was ended' : 'Your staff access is suspended'}{r.since ? ` on ${r.since}` : ''}</span>
      <span>Why: {r.reason}.</span>
    </p>
  );
}

export async function NoAccess({ portal }: { portal: Exclude<PortalKey, 'account'> }) {
  const user = await currentUser();
  const w = WHAT[portal];
  if (!user) {
    return (
      <div className="pt-empty" data-testid="no-access">
        <h1 className="d3">{w.title}</h1>
        <p className="muted">Sign in to continue.</p>
        <Link prefetch={false} className="btn btn--primary" href={`/sign-in?next=${PORTAL_HOME[portal]}`}>Sign in</Link>
      </div>
    );
  }
  const roles = await rolesOf(user.id).catch(() => null);
  const mine = roles ? portalsFor(roles) : [];
  const v = await viewAs();
  // REQ-1116: a field staff member on an office page was told the account "does not have a staff role"
  const fieldOnly = portal === 'va' && !!roles?.field && !roles.va && !roles.admin;
  const t = fieldOnly ? { title: 'This page is for office staff', text: 'Your work is in Field work.' }
    // a Support, Sales or Finance person on a page of another team was told the same (REQ-1516)
    : portal === 'va' && roles?.va ? { title: 'This page is for another team', text: 'It is not part of your work. If you need it, ask an Admin.' } : w;
  // REQ-556: a suspended or ended staff member reads why
  const why = portal === 'va' && !v && !roles?.va && !roles?.field ? await staffAccessReason({ user: user.id }) : null;
  return (
    <div className="pt-empty" data-testid="no-access">
      <h1 className="d3">{t.title}</h1>
      <AccessReasonNote r={why} />
      <p>{v ? <>Viewing as <b data-testid="no-access-email">{user.email}</b></> : <>You are signed in as <b data-testid="no-access-email">{user.email}</b></>}</p>
      <p className="muted">{t.text}</p>
      {portal === 'owner' && !mine.some((p) => p.key === 'owner') && <p><Link className="link" href="/list-your-car/apply">Apply to list your car</Link></p>}
      {mine.length > 0 && <>
        <p className="small muted">{v ? 'Their portals' : 'Your portals'}</p>
        <ul className="portals" data-testid="my-portals">{mine.map((p) => <li key={p.href}><a className="btn btn--primary" href={p.href}>{p.label}</a></li>)}</ul>
      </>}
      {roles?.admin && !v && portal !== 'admin' && <p className="small">To see this portal as one of its people, use <Link prefetch={false} className="link" href="/admin/portals">Admin &gt; Portals</Link>.</p>}
      <SignOutOrExit className="btn btn--ghost" />
    </div>
  );
}
