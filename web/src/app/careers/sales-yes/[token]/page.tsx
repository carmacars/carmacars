import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { salesOffer } from '@/server/sales-yes';
import { salesYesAction } from '@/server/actions/sales-yes';
import { CAREER } from '@/features/careers/token-words';

// r48 FE (3191): the one click of the Sales referral. No new form: the Sales application is made from the one the
// applicant sent, and the AI interview link goes to them at once (and opens here).
export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Join our Sales team | CarmaCars', path: '/careers/sales-yes', noindex: true,
  description: 'One click puts your application in Sales at CarmaCars, with what you already sent us, and opens your video interview.' });
export default async function SalesYesPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const v = await salesOffer(token);
  return (
    <div className="p-careers">
      <section className="section">
        <div className="wrap cr-narrow stack-lg" data-testid="sales-yes">
          {!v ? <><h1 className="d2">{CAREER.invalidTitle}</h1><p>{CAREER.invalidShort}</p><p><Link prefetch={false} className="link" href="/careers">{CAREER.openRoles}</Link></p></>
            : v.done ? <><h1 className="d2">{CAREER.salesIn(v.first_name)}</h1>
                <p>{v.interview_url ? CAREER.salesOpen : v.interview_state === 'scored' || v.interview_state === 'submitted' ? CAREER.salesDone : CAREER.salesNext}</p>
                {v.interview_url && <p><a className="btn btn--primary" href={new URL(v.interview_url).pathname} data-testid="sales-yes-interview">{CAREER.startInterview}</a></p>}</>
            : <>
                <h1 className="d2">{CAREER.salesJoin(v.first_name)}</h1>
                <p>{CAREER.salesApplied(v.from_role)} <b>{v.sales_role}</b>.</p>
                {v.sales_summary && <p className="muted">{v.sales_summary}</p>}
                <p>{CAREER.salesOneClick}</p>
                {sp.error && <p className="alert alert--error" role="alert"><span>{sp.error}</span></p>}
                <form action={salesYesAction}><input type="hidden" name="token" value={token} />
                  <button className="btn btn--primary" type="submit" data-testid="sales-yes-button">{CAREER.salesYes}</button></form>
                <p className="small muted">{CAREER.salesNot}</p>
              </>}
        </div>
      </section>
    </div>
  );
}
