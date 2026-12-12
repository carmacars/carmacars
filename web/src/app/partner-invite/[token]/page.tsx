import Link from '@/components/Link';
import { AuthShell } from '@/features/forms/AuthShell';
import { pageMeta } from '@/features/seo/meta';
import { rpc } from '@/lib/db/repo';
import { whenTo } from '@/lib/clock';
import { InviteClaimForm } from '@/features/partner-portal/PartnerForms';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Partner invite', path: '/partner-invite', noindex: true, description: 'Register your company as a CarmaCars partner.' });

type Peek = { ok: true; business_name: string | null; email: string | null; expires_at: string } | { ok: false; reason: 'unknown' | 'used' | 'revoked' | 'expired' };
const WHY: Record<string, string> = {
  unknown: 'This link is not a CarmaCars partner invite. Check you copied all of it.',
  used: 'This link was already used. Sign in instead, or ask us for a new link.',
  revoked: 'This link was cancelled. Ask us for a new link.',
  expired: 'This link has expired. Ask us for a new link.'
};

// REQ-989 (6433): the partner invite link an Admin makes in Admin > Partners. One use, it expires. The company registers in
// about a minute; the sign-in invitation is emailed by the Admin who made the link (server/actions/partner-portal.ts).
export default async function PartnerInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const p = (await rpc('server_partner_invite_peek', { p_token: token }, { role: 'service_role' })) as unknown as Peek;
  return (
    <div className="p-auth">
      <AuthShell side="List your cars with CarmaCars." sideText="You keep your rates. We find the renters, check them and look after the bookings.">
        <h1 className="d2">Partner invite</h1>
        {p.ok ? <>
          <p className="muted" data-testid="partner-invite-lead">Register {p.business_name ?? 'your company'} as a CarmaCars partner. This link works once, until {whenTo(p.expires_at)}.</p>
          <InviteClaimForm token={token} business={p.business_name} email={p.email} />
        </> : <p className="muted" data-testid="partner-invite-bad">{WHY[p.reason]}</p>}
        <p className="small"><Link className="link" href="/sign-in">Sign in</Link></p>
      </AuthShell>
    </div>
  );
}
