import { Suspense } from 'react';
import { KioskHide } from '@/features/booking/KioskHide';
import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { ConfCoverage, ConfEmail, ConfInstantNo, ConfName, ConfRows } from '@/features/booking/Confirmation';
import { pageMeta } from '@/features/seo/meta';
import { RequestNotice } from '@/features/booking/RequestNotice';
import { REQUEST_NEXT } from '@/features/booking/request-copy';
import { Moment } from '@/features/motion/Moment';
import { getFacts, getSettings, getTokens } from '@/lib/site';
import { rpc } from '@/lib/db/repo';
import { SENT } from '@/features/booking/sent-copy';

// The request received page (docs/blueprint/02-booking-and-renter.md, /book/sent/[bookingNumber]).
export const revalidate = 3600;
export const dynamicParams = true;
export async function generateStaticParams() { return []; }
export const metadata = pageMeta({ title: 'Request sent', path: '/book/sent', noindex: true, description: 'Your booking request has been sent. Nothing has been charged. Here is what happens next.' });

export default async function Sent({ params }: { params: Promise<{ number: string }> }) {
  const { number: raw } = await params;
  const number = decodeURIComponent(raw);
  if (!/^[A-Z0-9-]{3,30}$/i.test(number)) notFound();
  const [s, f, t] = await Promise.all([getSettings(), getFacts(), getTokens()]);
  const bookings = f.email_aliases.bookings;
  const T = { brand: s.brand_name, reply: t.reply ?? '', offerHours: t.offerHours ?? '', verifyHours: t.verifyHours ?? '', depLead: t.depLead ?? '', depWhen: t.depWhen ?? '' };
  // a request on a sample car (0065) is an enquiry: EQ-1001, answered with a similar real car
  // 0102: a real car was free for the enquiry's dates (kept on the enquiry): we say so, rather than implying we have none
  const hasMatch = /^EQ-/i.test(number) ? !!(await rpc('enquiry_has_match', { p_reference: number }).catch(() => false)) : false;
  if (/^EQ-/i.test(number)) return (
    <div className="p-conf" data-page="confirmation">
      <Moment kind="sent" />
      <section className="page-head on-dark conf-head">
        <div className="wrap">
          <p className="row"><span className="plate plate--dark plate--lg" data-testid="request-number">{number}</span><span className="small muted">{SENT.enquiryNumber}</span></p>
          <h1 className="d1" data-testid="enquiry-sent">Enquiry sent<ConfName number={number} />.</h1>
          {hasMatch
            ? <p className="lead" data-testid="enquiry-match">{SENT.enquiryMatch}</p>
            : <p className="lead">{SENT.enquiryLead(T)}</p>}
        </div>
      </section>
      <section className="section">
        <div className="wrap grid">
          <div className="c-7 stack-lg">
            <h2 className="d2">{SENT.next}</h2>
            <ol className="seq">
              {SENT.enquirySteps(T, hasMatch).map(([h, p, who], i) => <li key={h}><div><h3>{h}</h3><p>{i === 1 ? <>{SENT.byEmail.trim()}<ConfEmail number={number} />{p}</> : p}</p><span className="seq__who">{who}</span></div></li>)}
            </ol>
          </div>
          <aside className="c-4 s-8 stack-lg" aria-label="Your enquiry">
            <div className="stack"><h2 className="d4">{SENT.questions}</h2><p className="small">{bookings && <>Email <a className="link" href={`mailto:${bookings}`}>{bookings}</a> with your enquiry number</>}{s.phone && <>, or call <a className="link" href={`tel:${s.phone}`}>{s.phone_display}</a></>}.</p></div>
            <p className="row"><Link className="btn" href="/cars">{SENT.back}</Link></p>
          </aside>
        </div>
      </section>
    </div>
  );
  return (
    <div className="p-conf" data-page="confirmation">
      <Suspense fallback={null}><KioskHide /></Suspense>
      <Moment kind="sent" />
      <section className="page-head on-dark conf-head">
        <div className="wrap">
          <p className="row"><span className="plate plate--dark plate--lg" data-testid="request-number">{number}</span><span className="small muted">{SENT.requestNumber}</span></p>
          <h1 className="d1" data-mo-burst="">Request sent<ConfName number={number} />.</h1>
          <p className="lead">{SENT.lead(T)}</p>
          <ConfInstantNo />
        </div>
      </section>
      <section className="section">
        <div className="wrap grid">
          <div className="c-7 stack-lg">
            {/* REQ-697: the licence is optional with the request; the offer cannot be accepted without it */}
            <section className="panel stack" aria-labelledby="sent-lic" data-testid="sent-licence" style={{ border: '2px solid var(--red-600)' }}>
              <h2 className="d3" id="sent-lic">{SENT.licence}</h2>
              <p data-testid="sent-turn-offer"><b>{SENT.turnOffer}.</b>{SENT.turnOfferBody} <Link href="/account/profile" data-testid="sent-profile-link">{SENT.turnOfferLink}</Link>.</p>
              <p>{SENT.licenceBody}</p>
              <p><Link className="btn btn--primary" href={`/account/bookings/${encodeURIComponent(number)}/verify`} data-testid="sent-licence-link">{SENT.licenceButton}</Link></p>
              <p className="small muted">{SENT.licenceNote}</p>
            </section>
            <RequestNotice testId="sent-request-notice" />
            <h2 className="d2">{SENT.next}</h2>
            <ol className="seq">
              {REQUEST_NEXT.map(([h, t], i) => <li key={i}><div><h3>{h}</h3><p>{t}{i === 0 && SENT.replyLine(T)}{i === 1 && <>{SENT.byEmail}<ConfEmail number={number} />. {SENT.offerLine(T)}</>}{i === 2 && SENT.takenLine}</p><span className="seq__who">{i === 2 ? SENT.you : s.brand_name}</span></div></li>)}
              <li><div><h3>{SENT.coverage}</h3><p>{SENT.coverageBody(T)}<ConfCoverage number={number} /></p><span className="seq__who">{SENT.you}</span></div></li>
              <li><div><h3>{SENT.pickupDay}</h3><p>{SENT.pickupDayBody(T)}</p><span className="seq__who">{SENT.both}</span></div></li>
            </ol>
          </div>
          <aside className="c-4 s-8 stack-lg" aria-label="Your request">
            <ConfRows number={number} depWhen={t.depWhen!} />
            <div className="stack"><h2 className="d4">{SENT.change}</h2><p className="small">{bookings && <>Email <a className="link" href={`mailto:${bookings}`}>{bookings}</a> with your request number</>}{s.phone && <>, or call <a className="link" href={`tel:${s.phone}`}>{s.phone_display}</a></>}.</p></div>
            <p className="row"><Link className="btn" href="/cars">{SENT.back}</Link><Link className="btn btn--ghost" href="/how-it-works">{SENT.how}</Link></p>
          </aside>
        </div>
      </section>
    </div>
  );
}
