import { acceptMissing, idConsentWords, licencesToConfirm, sentSteps, verifySteps } from '@/features/portal/verify-steps';
import { ChecklistProgress } from '@/features/motion/Progress';
import Link from '@/components/Link';
import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { when } from '@/features/agreement/model';
import { bookingPath } from '@/features/portal/status';
import { Back } from '@/features/portal/Blocks';
import { UploadCard } from '@/features/portal/UploadCard';
import { CoverageSection } from '@/features/portal/CoverageSection';
import { rpc } from '@/lib/db/repo';
import type { CardList } from '@/features/coverage/cards';
import { myBooking, myCoverage, myProfile, myTripPhotos } from '@/server/portal/data';
import { StepHeader } from '@/features/portal/trip';
import { licenceReadState, licenceState } from '@/features/portal/LicenceNotice';
import { LicenceReadConfirm, MainDriverNeeded } from '@/features/portal/MainDriver';
import { LicenceForm } from '@/features/portal/LicenceForm';
import { ProfileForm } from '@/features/portal/ProfileForm';
import { BookNowButton, BookNowSteps } from '@/features/booking/BookNow';
import { BOOK_NOW, bookNowWords } from '@/features/booking/book-now';
import { instantPath } from '@/server/portal/book-now';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Licence, selfie and coverage', path: '/account/bookings', noindex: true, description: 'Upload your licence, a selfie and proof of coverage before pickup.' });


// Identity and coverage (02 section 7.3, 08-forms.md section 7): three photos per driver and the proof
// for the chosen coverage option, each reviewed by our team. Status from booking_readiness.
export default async function VerifyPage({ params, searchParams }: { params: Promise<{ number: string }>; searchParams: Promise<{ own?: string; change?: string; need?: string }> }) {
  const { b, user } = await myBooking((await params).number, 'verify');
  const q = await searchParams;
  // licence photos, the selfie and the coverage proof: before pickup, or while a rental added already underway is out (0074)
  // the licence from the request on (0130): requested and offered show the licence alone, the coverage comes after approval
  const early = ['requested', 'offered'].includes(b.status);
  if (!early && !['pending_payment', 'confirmed'].includes(b.status) && !(b.status === 'on_rent' && b.added_mode === 'in_progress')) redirect(bookingPath(b.booking_number));
  const [lic, photos, rd] = await Promise.all([licenceState(b.id, user.id), myTripPhotos(user), licenceReadState(b.id, user.id)]);
  // release 31: the main driver's licence is not from Ontario and nobody has been added yet: one plain screen
  const swapNeeded = rd?.swap?.state === 'needed' && !rd.swap.to_driver_id;
  const here = `${bookingPath(b.booking_number, 'verify')}`;
  if (swapNeeded && !q.own) {
    return (
      <>
        <Back href={bookingPath(b.booking_number)}>Booking {b.booking_number}</Back>
        <StepHeader b={b} photo={photos[b.vehicle_id] ?? null} title="Main driver" />
        <MainDriverNeeded number={b.booking_number} own={`${here}?own=1`} />
      </>
    );
  }
  const asks = (rd?.drivers ?? []).filter((d) => d.ask);   // REQ-1291: what the licence check asked for
  const me = lic?.drivers.find((d) => d.role === 'renter');
  const formOpen = !!me && (!me.licence.expiry_ok || !!q.change);
  const toConfirm = licencesToConfirm(rd?.drivers ?? [], formOpen ? me!.driver_id : null);
  const up = (kind: string, driver: string | null) => b.uploads.filter((u) => u.kind === kind && u.driver_id === driver).pop();
  // REQ-1420: an open request that can become an offer by itself: this page is its final step, with what is left on it
  const path = b.status === 'requested' ? await instantPath(b.booking_number, user.id) : null;
  const now = bookNowWords(path);
  const contact = path?.items.some((i) => ['address', 'mobile'].includes(i.key) && i.state !== 'done') ? await myProfile(user).catch(() => null) : null;
  const missing = b.readiness?.missing ?? [];
  const cov = early ? null : await myCoverage(user, b.id).catch(() => null);
  // 1400: the card list the renter picks from (option 2)
  const cards = cov?.option === 2 ? (((await rpc('card_coverage_public', {}).catch(() => null)) as unknown as CardList | null)?.cards ?? []) : [];
  return (
    <>
      <Back href={bookingPath(b.booking_number)}>Booking {b.booking_number}</Back>
      <StepHeader b={b} photo={photos[b.vehicle_id] ?? null} title={now ? (now.cta ? BOOK_NOW.full : now.title) : early ? 'Your driver\'s licence' : 'Licence, selfie and coverage'} />
      <header className="stack">
        <p className="lead">{now ? now.text : early ? 'Needed before you accept the offer: the front and back of your licence and a selfie holding it. A licence already on file from an earlier rental is used again while it is valid. You can pay with a credit or a debit card: choose debit when you pay.'
          : `Needed by ${when(new Date(new Date(b.pickup_at).getTime() - 24 * 3600e3).toISOString())}, 24 hours before pickup.`}</p>
      </header>
      {b.status === 'offered' && me && !acceptMissing(me.licence.missing).length && <p className="alert alert--ok" role="status" data-testid="verify-offer-ready"><span className="alert__title">{BOOK_NOW.readyTitle}</span><span>{BOOK_NOW.readyText}</span> <Link prefetch={false} className="btn btn--primary" href={bookingPath(b.booking_number, 'offer')}>{BOOK_NOW.see}</Link></p>}
      {path && now && <section className="bnw" aria-label={BOOK_NOW.kicker} data-testid="verify-book-now"><BookNowSteps path={path} />{path.state === 'ready' && <div className="bnw__go"><BookNowButton number={b.booking_number} path={path} /></div>}</section>}
      {contact?.renter && <section className="pt-card pt-card--next" id="details" aria-labelledby="pt-contact" data-testid="verify-contact"><h2 className="d4" id="pt-contact">Your contact details</h2>
        <ProfileForm initial={{ mobile: contact.renter.mobile ?? contact.user?.phone ?? '', address_line1: contact.renter.address_line1 ?? '', address_line2: contact.renter.address_line2 ?? '', city: contact.renter.city ?? '', province: contact.renter.province ?? '', postal_code: contact.renter.postal_code ?? '', country: contact.renter.country ?? 'Canada' }} /></section>}
      <p className="pt-note">{idConsentWords(b.agreement?.status)} Our staff who verify drivers, and our insurer where required, see these images. We delete licence and face photos 90 days after your rental ends.</p>
      {asks.map((d) => <p key={d.driver_id} className="alert alert--warn" role="status" data-testid="licence-ask"><span className="alert__title">Please send this{d.driver_id === me?.driver_id ? '' : ` for ${d.name}`}</span><span>{d.ask}</span></p>)}
      {toConfirm.map((d) => <LicenceReadConfirm key={d.driver_id} number={b.booking_number} d={d} onChange={d.driver_id === me?.driver_id ? `${here}?change=1#pt-licd` : undefined} />)}
      {me && formOpen && (
        <section className="pt-card pt-card--next" aria-labelledby="pt-licd" data-testid="licence-details"><h2 className="d4" id="pt-licd">Licence details</h2>
          <p className="small">{me.licence.expiry ? 'Your licence must be valid after your return date. Check the expiry date.' : 'The number and the expiry date of your licence.'}</p>
          <LicenceForm number={b.booking_number} initial={{ licence_number: rd?.drivers.find((x) => x.driver_id === me.driver_id)?.licence_number ?? '', licence_class: rd?.drivers.find((x) => x.driver_id === me.driver_id)?.licence_class ?? 'G', licence_issuer: rd?.drivers.find((x) => x.driver_id === me.driver_id)?.licence_issuer ?? 'ON', licence_expiry: me.licence.expiry ?? '' }} />
        </section>
      )}
      {me && !acceptMissing(me.licence.missing).length && early && !now && b.status !== 'offered' && <p className="alert alert--ok" role="status" data-testid="licence-complete" data-guide="licence-complete"><span className="alert__title">Licence received</span><span>Nothing more is needed before you accept the offer.</span></p>}
      {!early && b.readiness && (
        <section className="pt-card" aria-labelledby="pt-ready" data-testid="readiness"><h2 className="d4" id="pt-ready">Before pickup</h2>
          {/* r36: how far along the checklist is, the bar filling to it */}
          {(() => { const steps = verifySteps(missing, b.drivers, sentSteps(b.uploads, lic?.drivers ?? [], cov));
            return <><ChecklistProgress done={steps.filter((x) => x.done).length} total={steps.length} label="Before pickup" testId="readiness-progress" />
              <ol className="pt-steps">{steps.map((x) => <li key={x.key} className={x.done ? 'is-done' : ''}>{x.text}<span className="vh">{x.done ? ', done' : x.checking ? ', being checked' : ', to do'}</span></li>)}</ol></>; })()}
        </section>
      )}
      {/* order: the renter first, then the other drivers */ b.drivers.filter((d) => !early || d.role === 'renter').map((d) => (
        <section key={d.id} className="stack" aria-labelledby={`pt-drv-${d.id}`}>
          <h2 className="pt-section-title" id={`pt-drv-${d.id}`}>{d.full_name}{d.identity_verified_on ? ' · verified' : ''}</h2>
          <div className="pt-uploads">
            {([['licence_front', 'Licence, front', 'Lay the licence on a dark surface. All four corners visible, no glare.'], ['licence_back', 'Licence, back', 'The back of the same licence, all four corners visible.'], ['selfie', 'Selfie with your licence', 'Hold the licence beside your face. Use the front camera.']] as const).map(([k, t, h]) => {
              const u = up(k, d.driver_id);
              return <UploadCard key={k} number={b.booking_number} kind={k} driverId={d.driver_id} title={t} hint={h} status={u?.status} reason={u?.reject_reason} />;
            })}
          </div>
        </section>
      ))}
      {!early && <section className="stack" aria-labelledby="pt-cov">
        <h2 className="pt-section-title" id="pt-cov">Coverage for damage to the car</h2>
        <div className="pt-card">{cov ? <CoverageSection number={b.booking_number} c={cov} cards={cards} need={q.need ?? null} /> : <p>Tell us how you will cover damage to the car: call or message us.</p>}</div>
      </section>}
    </>
  );
}
