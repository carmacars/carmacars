import '@/styles/portal.css';
import '@/styles/ui-kit.css';
import { Moment } from '@/features/motion/Moment';
import { pageMeta } from '@/features/seo/meta';
import { when } from '@/features/agreement/model';
import { money } from '@/lib/format';
import { extendedHolds, markPayLinkOpened, payLinkFacts, payreqSavedCard } from '@/server/paylink';
import { PayLinkForm } from '@/features/money/PayLinkForm';
import { rpc } from '@/lib/db/repo';
import { EtransferPay } from '@/features/money/EtransferPay';
import { cardOn, type RenterEtransfer } from '@/features/money/card-pay';
import { cardPayments } from '@/server/card-provider';
import type { DepositState } from '@/features/money/deposit-state';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Pay securely', path: '/pay', noindex: true, description: 'Pay CarmaCars by card for your booking.' });

const WHAT: Record<string, string> = { rental: 'the rental', fees: 'the fees', later: 'a charge on your booking', deposit: 'the refundable deposit', card: 'your card on file' };

// A card payment staff started for a booking (0129): the renter, on their phone or on the staff device handed to them,
// types the card in the processor's frame. No account needed: the link is the key, valid for a few days (two hours on a device).
export default async function PayLink({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const token = (await params).token;
  // the staff page to go back to on a device handed to the renter (only a staff address)
  const back = (await searchParams).back;
  const backTo = back && /^\/(field|admin|va|account|staff)\/[\w/-]*$/.test(back) ? back : null;
  const f = await payLinkFacts(token);
  if (f?.status === 'open') await markPayLinkOpened(token);
  // REQ-1293: a deposit hold: the card already saved is offered in one tap; a deposit taken meanwhile needs nothing more
  const saved = f?.status === 'open' && f.kind === 'hold' ? await payreqSavedCard(f.id).catch(() => null) : null;
  if (saved?.taken) return (
    <div className="pt"><div className="wrap pt__body stack" style={{ maxWidth: '36rem' }} data-testid="paylink-taken">
      <h1 className="d2">Deposit taken, thank you</h1>
      <p>Nothing more is needed for the deposit.</p>
      {backTo && <a className="btn btn--ghost btn--sm" href={backTo}>Back to the job</a>}
    </div></div>
  );
  if (saved?.busy) return (
    <div className="pt"><div className="wrap pt__body stack" style={{ maxWidth: '36rem' }} data-testid="paylink-busy">
      <h1 className="d2">Your bank is checking the hold</h1>
      <p>Do not pay again. Wait a minute, then reload this page.</p>
    </div></div>
  );
  if (!f || f.status !== 'open') return (
    <div className="pt"><div className="wrap pt__body stack" style={{ maxWidth: '36rem' }} data-testid="paylink-closed">
      {f?.status === 'paid' && <Moment kind="receipt" />}
      <h1 className="d2">{f?.status === 'paid' ? 'Paid, thank you' : 'This link is no longer open'}</h1>
      <p>{f?.status === 'paid' ? 'We have it. Your receipt is in your email.' : 'Pay links work for a few days and only once. Ask us for a new one, or call us.'}</p>
    </div></div>
  );
  // REQ-1401: what the sum is made of (the rental line by line, or each charge after it), what was paid and what is open
  const made = (f.lines?.length ?? 0) > 1 ? (
    <dl className="pt-dl" data-testid="paylink-lines">{f.lines!.map((l, i) => <div key={i}><dt>{l.total ? <b>{l.label}</b> : l.label}</dt><dd>{l.total ? <b>{money(l.cents, { cents: true })}</b> : money(l.cents, { cents: true })}</dd></div>)}</dl>
  ) : null;
  // hotfix 3650: card payments paused: the link shows what to send by e-Transfer instead (the screenshot is uploaded on
  // the booking, where the renter is signed in); saving a card needs nothing now
  const card = await cardPayments();
  if (!cardOn(card)) {
    // REQ-1424: card coverage is paid by that card only, so no e-Transfer is offered for it
    if (f.booking_id && (await rpc('server_booking_card_pays_only', { p_booking: f.booking_id }, { role: 'service_role' }).catch(() => false))) return (
      <div className="pt"><div className="wrap pt__body stack" style={{ maxWidth: '36rem' }} data-testid="paylink-card-cover">
        <h1 className="d2">Card payments are paused</h1>
        <p>Your coverage is on your credit card, so this is paid by that card. Try the link again later, or message us to change to the Protection Plan.</p>
      </div></div>
    );
    const dep = f.kind === 'hold' ? ((await rpc('server_booking_deposit_options', { p_booking: f.booking_id }, { role: 'service_role' }).catch(() => null)) as unknown as DepositState | null) : null;
    const et: RenterEtransfer = { card: card as NonNullable<typeof card>, booking_number: f.booking_number, status: '', e_transfer_email: card?.e_transfer_email ?? null,
      rental_cents: f.kind === 'charge' ? f.amount_cents : 0, rental_cash: false, deposit_method: 'e_transfer',
      deposit_cents: f.kind === 'hold' ? Math.max(0, (dep?.offline_cents ?? f.amount_cents) - (dep?.taken_cents ?? 0)) : 0,
      deposit_card_cents: f.kind === 'hold' ? f.amount_cents : 0, may_report: true, open: null, declined: null };
    return (
      <div className="pt"><div className="wrap pt__body stack" style={{ maxWidth: '36rem' }} data-testid="paylink-card-off">
        <header className="stack">
          <p className="pt-kicker">Booking {f.booking_number}</p>
          <h1 className="d2">{f.kind === 'setup' ? 'No card needed now' : 'Pay by e-Transfer'}</h1>
          <p className="muted">{f.vehicle_name}, {when(f.pickup_at)} to {when(f.return_at)}</p>
        </header>
        {f.kind === 'setup'
          ? <p className="pt-card" data-testid="paylink-setup-off">Card payments are paused for a short while, so there is no card to save. Anything owed is paid by Interac e-Transfer: we send you the details.</p>
          : <>{made}<EtransferPay s={et} upload={false} title={f.kind === 'hold' ? 'The refundable deposit' : `Pay ${money(f.amount_cents, { cents: true })}`} /></>}
      </div></div>
    );
  }
  // r42: a deposit hold asks for an extended authorization (Program settings, on)
  const longHold = f.kind === 'hold' && await extendedHolds();
  // r50: a rental longer than the card processor's hold window: the deposit is charged now and refunded at release
  return (
    <div className="pt"><div className="wrap pt__body stack" style={{ maxWidth: '36rem' }}>
      <header className="stack">
        <p className="pt-kicker">Booking {f.booking_number}</p>
        <h1 className="d2">{f.kind === 'hold' ? 'Deposit hold' : f.kind === 'setup' ? 'Save your card' : `Pay ${money(f.amount_cents, { cents: true })}`}</h1>
        <p className="muted">{f.vehicle_name}, {when(f.pickup_at)} to {when(f.return_at)}</p>
      </header>
      <section className="pt-card stack" aria-labelledby="pl-what">
        <h2 className="d4" id="pl-what">What this is</h2>
        <p data-testid="paylink-what">{f.kind === 'hold'
          ? `A hold of ${money(f.amount_cents, { cents: true })} for ${WHAT.deposit}. Nothing is charged now: the hold is released after the rental, unless a charge in your agreement applies. A hold lasts about ${f.hold_days} days${longHold ? ', or up to about 30 days on most credit cards' : ''}.`
          : f.kind === 'setup' ? 'Your card is saved for the deposit and the later charges you agreed to in your rental agreement. Nothing is charged now.'
          : `${money(f.amount_cents, { cents: true })} for ${f.reason ? f.reason.charAt(0).toLowerCase() + f.reason.slice(1) : WHAT[f.covers] ?? 'your booking'}.`}</p>
        {made}
        <PayLinkForm token={token} kind={f.kind} amountCents={f.amount_cents} legalName={f.renter_name} backTo={backTo} savedCard={saved?.last4 ? `${(saved.brand ?? 'card').replace(/^./, (c) => c.toUpperCase())} ending ${saved.last4}` : null}
          debitOk={(await rpc('booking_takes_debit', { p_booking: f.booking_id }, { role: 'service_role' }).catch(() => false)) === true}
          debitDepositCents={f.kind === 'hold' ? ((await rpc('server_payreq_debit_deposit', { p_id: f.id }, { role: 'service_role' }).catch(() => null)) as number | null) : null} />
      </section>
      <p className="small muted">The card is entered in our payment processor&apos;s secure form (card, Apple Pay or Google Pay). CarmaCars never sees or keeps the card number.</p>
    </div></div>
  );
}
