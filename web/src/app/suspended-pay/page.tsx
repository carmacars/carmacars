import { redirect } from 'next/navigation';
import Link from '@/components/Link';
import { AuthShell } from '@/features/forms/AuthShell';
import { seoMeta } from '@/features/seo/meta';
import { AccessReasonNote } from '@/features/access/Access';
import { PayDetails } from '@/features/staff/PayDetails';
import { payeeState } from '@/features/staff/pay-details';
import { restoreLink, staffAccessReason } from '@/server/after-sign-in';
import { suspendedPayDone } from '@/server/actions/staff-pay';
import { suspendedPay, suspendedPayUser } from '@/server/suspended-pay';

// REQ-1272 (8014): a suspended staff member still owed money: the bank account it goes to and where each payment is.
// Opened by the pass sign-in sets (server/suspended-pay.ts); nobody is signed in here.
export const dynamic = 'force-dynamic';
export function generateMetadata() {
  return seoMeta({ title: 'My pay | CarmaCars', path: '/suspended-pay', noindex: true, description: 'Where the pay owed to you goes.' });
}
export default async function SuspendedPayPage() {
  const user = await suspendedPayUser();
  const s = user ? await suspendedPay(user) : null;
  if (!user || !s) redirect('/sign-in?next=%2Fstaff%2Fmy-pay');
  const [why, back] = await Promise.all([staffAccessReason({ user }), restoreLink(user)]);
  const ended = why?.state === 'ended';
  return (
    <div className="p-auth">
      <AuthShell side="CarmaCars staff" sideText={ended ? 'Your access has ended, and you are still owed pay.' : 'Your access is suspended, and you are still owed pay.'}>
        <h1 className="d2">My pay</h1>
        <AccessReasonNote r={why} />
        {s.can_save ? <PayDetails portal="suspended" view={s.pay_details} />
          : <p data-testid="suspended-on-file">{s.pay_details.current ? `Your pay goes to: ${s.pay_details.current.shown}.` : 'No pay details are on file.'} {ended ? 'To change this, answer any email from us.' : 'To change this, ask for your access back.'}</p>}
        {s.statements.length > 0 && <ul className="stack" data-testid="suspended-statements">{s.statements.map((x, i) => (
          <li key={`${x.period}-${i}`} className="row"><b>{x.period}</b><span>{x.amount}, {payeeState(x)}</span></li>))}</ul>}
        <form action={suspendedPayDone} className="row">
          {back && !ended && <Link className="btn btn--ghost" href={back} data-testid="suspended-restore">Ask for my access back</Link>}
          <button type="submit" className="btn btn--ghost" data-testid="suspended-done">Done</button>
        </form>
      </AuthShell>
    </div>
  );
}
