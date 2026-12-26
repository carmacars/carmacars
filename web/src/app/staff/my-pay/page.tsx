import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf } from '@/server/door';
import { AccessReasonNote, SignOutOrExit } from '@/features/access/Access';
import { staffAccessReason } from '@/server/after-sign-in';
import { PayDetails } from '@/features/staff/PayDetails';
import { payeeState, type PayeeSummary } from '@/features/staff/pay-details';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'My pay', path: '/staff/my-pay', noindex: true, description: 'Your pay statements and what is still owed to you.' });

// REQ-1114 (6684, the owner Dec 12): the one page a staff member whose access ended can open while they are still owed money:
// their pay details, their pay statements and where each payment is. No menu, no other page. Once all is paid it shows only
// their statements, for a year (REQ-1283, 7572). Active staff are sent to their own pay page.
export default async function MyPay() {
  const user = await currentUser();
  if (!user) redirect('/sign-in?next=%2Fstaff%2Fmy-pay');
  const roles = await rolesOf(user.id);
  if (roles.field) redirect('/staff/field/pay');
  if (roles.va) redirect('/staff/profile#pay');
  if (!roles.payee_only) redirect('/staff/no-access');
  const [s, why] = await Promise.all([door<PayeeSummary>(user.id, 'ops_read', 'payee_summary'), staffAccessReason({ user: user.id })]);
  return (
    <div className="stack-lg" style={{ maxWidth: '40rem' }} data-testid="payee-page">
      <PageHead title="My pay" />
      <AccessReasonNote r={why} />
      {s.owed ? <><p className="small">Your access has ended. This page stays open until everything owed to you is paid.</p>
        <PayDetails portal="payee" view={s.pay_details} /></>
        : <p className="small" data-testid="payee-all-paid">Everything owed to you is paid. You can open your pay statements here for a year after your last payment.</p>}
      <section className="pt-card stack" aria-labelledby="payee-st">
        <h2 className="d4" id="payee-st">Pay statements</h2>
        {s.statements.length ? <ul className="stack" data-testid="payee-statements">{s.statements.map((x, i) => (
          <li key={`${x.statement_number ?? x.period}-${x.currency}-${i}`} className="row"><span className="small"><b>{x.period}</b>{x.statement_number ? ` · ${x.statement_number}` : ''}</span>
            <span className="small">{x.amount}, {payeeState(x)}{x.id && <> · <a className="link" href={`/files/pay_statement/${x.id}`}>PDF</a></>}</span></li>))}</ul>
          : <p className="small muted">Your final pay is worked out on the 10th for the month before.</p>}
      </section>
      <div><SignOutOrExit className="btn btn--ghost btn--sm" /></div>
    </div>
  );
}
