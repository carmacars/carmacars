import Link from '@/components/Link';
import { OWNER_TRIP } from '@/features/request-history/model';
import { ListFilters } from '@/features/list-filters/ListFilters';
import { ReopenOffer } from '@/features/offers/ReopenOffer';
import { Act } from '@/features/admin/Act';
import { LiveWait } from '@/features/admin/shell/LiveWait';
import { opensToYou, type ClaimInfo } from '@/features/offers/claim';
import { CarLine, Chip, Tile, TileBand, Who } from './parts';
import { DueCountdown } from './DueCountdown';
import { ContactButtons } from '@/features/phone/QuoButtons';
import { PhoneSlot, PhoneTop, PhoneWork, type WorkLink, type WorkRow } from '@/features/phone/Work';
import { carRefs } from '@/features/car-picker/model';
import type { CarPic, PhonePill } from '@/features/phone/Phone';
import { bigPic } from '@/lib/car-pic';
import { expiredForLong, money, photoPath, when, type Car } from './model';
import { photoUrl } from '@/lib/photo';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';
import { waitWords } from '@/lib/wait-words';
import { torontoInputOf } from '@/lib/dates';
import type { Cards } from './cards';

// Requests and offers (Release 26 part 2, migration 0332), the same for an Admin and for customer service, fleet and
// Sales: the counts on black, then one queue by urgency. A request waiting for its first offer comes first, the longest
// wait first, with how long the renter has waited (red past the staff's first reply target) and the countdown to what
// the site promises the renter ("within 2 hours"). Then the offers waiting for payment, the offers out (soonest expiry
// first, with the expiry), and the expired ones. Each row: the car with its photo, the dates, the price, the renter with
// Call and Text, the licence, who is answering it, and one clear action. The claim rules of 0177 hold: a request someone
// else is answering opens read-only, and Sales waits until it opens to them.
export type Req = { id: string; /** REQ-993 (6414) */ renter_id?: string; booking_number: string; status: string; state: string; vehicle: string; renter: string; returning: boolean; pickup_at: string; return_at: string; days: number;
  total_cents: number; waiting_minutes: number; offer_expires_at: string | null; flags: string[]; drivers?: string[]; assigned?: string | null;
  claim?: ClaimInfo | null; sales_opens_at?: string | null; sales_waits?: boolean;
  /** 5130: an enquiry on a sample car (a lead, not a booking): its contact and the real cars to offer instead */
  sample?: boolean; lead_id?: string; contact?: { email?: string; phone?: string }; note?: string | null;
  suggestions?: Array<{ id: string; name: string; slug: string; same_class: boolean }>;
  /** 5132: the renter's notes on their request */ renter_notes?: Array<{ id: string; body: string; at: string }> };

/** What the site promises a renter for the first answer (site_settings.reply_wording: "within 2 hours"). */
export const PROMISE_MINUTES = 120;
const RANK: Record<string, number> = { requested: 0, pending_payment: 1, offered: 2, expired: 3 };
const STATE_WORDS: Record<string, string> = { sample: 'Sample car enquiry', new: 'New request', waiting_on_renter: 'Asked the renter', pushed_back: 'Renter asked for changes', offer_out: 'Offer out', awaiting_payment: 'Accepted, not paid', expired: 'Offer expired' };
const FLAG_RED = new Set(['Conflict', 'Blocked renter', 'Under 21']);

export function sortRequests(rows: Req[]): Req[] {
  return [...rows].sort((a, b) => (RANK[a.status] ?? 4) - (RANK[b.status] ?? 4)
    || (a.status === 'requested' ? b.waiting_minutes - a.waiting_minutes
      : a.status === 'offered' ? (a.offer_expires_at ?? '9').localeCompare(b.offer_expires_at ?? '9') : a.pickup_at.localeCompare(b.pickup_at)));
}

/** An expired offer leaves the active queue for the quiet Expired filter 48 hours after it expired, or once its pickup passed.
 *  Release 33: after 7 days expired it leaves the list altogether and becomes a renter lead (Marketing > Leads, migration 0741). */
export function archived(r: Req, c: Cards[string] | undefined, at: number): boolean {
  if (r.status !== 'expired') return false;
  if (new Date(r.pickup_at).getTime() < at) return true;
  return !!c?.expired_at && at - new Date(c.expired_at).getTime() > 48 * 3600_000;
}

export function RequestsQueue({ all: everyone, cards, state, sp, target, at, base, admin, sales = false, pics = {}, menu = [] }: {
  /** the app: the cars' cutouts by booking number, and the page's other places */ pics?: Record<string, CarPic>; menu?: WorkLink[];
  all: Req[]; cards: Cards; state: string; sp: Record<string, string | undefined>; target: { minutes: number; words: string }; at: number; base: '/admin' | '/staff'; admin: boolean;
  /** Sales see only what they can act on now; the rest waits in a folded list */ sales?: boolean;
}) {
  // r33: expired 7 days or more: no longer listed here, it is a renter lead now (Renters > Leads; migration 0741)
  const every = everyone.filter((r) => !expiredForLong(r.status, cards[r.id]?.expired_at, at));
  const old = every.filter((r) => archived(r, cards[r.id], at));
  const all = state === 'expired' ? every : every.filter((r) => !archived(r, cards[r.id], at));
  const notYet = (r: Req) => sales && r.status === 'requested' && (!!r.sales_waits || (!!r.claim && !r.claim.mine));
  const n = (st: string) => (st === 'expired' ? every : all).filter((r) => r.state === st).length;
  const waiting = all.filter((r) => r.status === 'requested' && !notYet(r));
  const late = waiting.filter((r) => r.waiting_minutes > target.minutes).length;
  const listed = all.filter((r) => !state || (state === 'late' ? r.status === 'requested' && r.waiting_minutes > target.minutes : r.state === state));
  const rows = sortRequests(listed.filter((r) => !notYet(r)));
  const later = listed.filter(notYet);
  const refresh = [`${base}/requests`];
  return (
    <div className="bn rq-page" data-testid="requests-queue" data-guide="rq-queue">
      <PhoneSlot at={1}><PhoneTop testId="requests-top" lead={waiting.length ? `${waiting.length} waiting for an offer` : 'Nobody is waiting'} day={`Reply within ${target.words}`} menu={menu} figures={[
        { key: 'late', icon: 'alert', value: late, label: 'Past the target', urgent: late > 0, href: `${base}/requests?state=late`, testId: 'rq-late' },
        { key: 'out', icon: 'send', value: n('offer_out'), label: 'Offers out', href: `${base}/requests?state=offer_out`, testId: 'rq-out' },
        { key: 'pay', icon: 'wallet', value: n('awaiting_payment'), label: 'Accepted, not paid', href: `${base}/requests?state=awaiting_payment`, testId: 'rq-pay' },
        { key: 'exp', icon: 'clock', value: all.filter((r) => r.state === 'expired').length, label: 'Offers expired', href: `${base}/requests?state=expired`, testId: 'rq-exp' }]}>
      <TileBand label="Requests and offers in numbers">
        <Tile k="rq-new" current={state === 'new'} href={`${base}/requests?state=new`} label="Waiting for an offer" n={waiting.length} note={`reply within ${target.words}`} />
        <Tile k="rq-late" current={state === 'late'} href={`${base}/requests?state=late`} label="Past the reply target" n={late} urgent={late > 0} note={late ? 'answer these first' : 'none late'} />
        <Tile k="rq-out" current={state === 'offer_out'} href={`${base}/requests?state=offer_out`} label="Offers out" n={n('offer_out')} note="waiting on the renter" />
        <Tile k="rq-pay" current={state === 'awaiting_payment'} href={`${base}/requests?state=awaiting_payment`} label="Accepted, not paid" n={n('awaiting_payment')} note="follow up for payment" />
        <Tile k="rq-exp" current={state === 'expired'} href={`${base}/requests?state=expired`} label="Offers expired" n={all.filter((r) => r.state === 'expired').length} note={old.length ? `${old.length} older in Expired` : 'send again or close'} />
      </TileBand></PhoneTop></PhoneSlot>
      <PhoneSlot at={2}><div className="bn-bar">
        <ListFilters id="bookings-now-requestsqueue-state" base={`${base}/requests`} sp={sp} chips={{ name: 'state', label: 'State', value: state === 'late' ? 'new' : state, options: [['', `Active (${all.length})`], ['new', `New (${n('new')})`],           ['pushed_back', `Changes asked (${n('pushed_back')})`], ['offer_out', `Offer out (${n('offer_out')})`], ['awaiting_payment', `Accepted, not paid (${n('awaiting_payment')})`], ['expired', `Expired (${n('expired')})`]] }} />
      </div></PhoneSlot>
      <PhoneSlot at={3}><PhoneWork testId="requests" empty={{ icon: 'tick', title: every.length ? (later.length ? 'Nothing to answer right now' : 'No request in this state') : 'No requests waiting' }}
        cars={carRefs(rows)} rows={rows.map((r, i) => phoneRow(r, { c: cards[r.id], pic: pics[r.booking_number], target: target.minutes, at, base, admin, refresh, lead: i === 0 && r.status === 'requested' }))}>
      <CarBar rows={rows} />
      {rows.length ? (
        <div className="rq-list" role="list" data-testid="requests">
          <CarItems rows={rows}>{(r) => (r.sample ? <SampleRow key={r.id} r={r} target={target.minutes} at={at} base={base} />
            : <RequestRow key={r.id} r={r} c={cards[r.id]} target={target.minutes} at={at} base={base} admin={admin} refresh={refresh} />)}</CarItems>
        </div>
      ) : <p className="bn-none" data-testid="requests-empty">{every.length ? (later.length ? 'Nothing to answer right now.' : 'No request in this state. Choose Active to see the queue.') : 'No requests waiting. New booking requests from the website show up here to price and offer.'}</p>}</PhoneWork></PhoneSlot>
      <PhoneSlot at={4}>{later.length > 0 && (
        <PhoneWork fold title="Not open to you yet" icon="lock" count={later.length} cars={carRefs(later)} rows={later.map((r) => ({ id: r.id, title: r.vehicle, sub: `${r.renter} · ${r.booking_number}`, note: r.sales_waits ? opensToYou(r.sales_opens_at) : r.claim?.text ?? null, pic: pics[r.booking_number] ?? null }))}>
        <details className="rq-later" data-testid="rq-later">
          <summary>{later.length} more not open to you yet</summary>
          <ul>{/* order: the request that opens to Sales first */ <CarItems rows={later}>{(r) => (
            <li key={r.id}><b>{r.booking_number}</b> {r.vehicle}, {r.renter} <span className="rq__claim" data-testid={`claim-${r.booking_number}`}>{r.sales_waits ? opensToYou(r.sales_opens_at) : r.claim?.text}</span></li>)}</CarItems>}</ul>
        </details></PhoneWork>)}</PhoneSlot>
    </div>
  );
}

/** One clear next step for a request. */
function nextOf(r: Req, base: string) {
  const href = `${base}/bookings/${encodeURIComponent(r.booking_number)}`;
  const free = r.status === 'requested' && !(r.claim && !r.claim.mine) && !r.sales_waits;
  return { href, free, primary: free || r.state === 'pushed_back'
    ? { label: 'Turn into offer', href: `${href}?tab=review#rv-send`, kind: 'primary' }
    : ['offered', 'pending_payment'].includes(r.status) || r.state === 'waiting_on_renter' ? { label: 'Follow up', href, kind: 'primary' }
    : { label: 'Open', href, kind: 'ghost' } };
}
const Decline = ({ r, refresh }: { r: Req; refresh: string[] }) => <Act action="decline_request" payload={{ booking: r.id }} label="Decline" title={`Decline ${r.booking_number}`}
  fields={[{ name: 'note', label: 'Reason and any alternative', type: 'textarea', required: true }]} refresh={refresh} />;
const offerFor = (r: Req, base: string, car?: string) => `${base}/offers/new?${car ? `car=${car}&` : ''}from=${encodeURIComponent(torontoInputOf(r.pickup_at))}&to=${encodeURIComponent(torontoInputOf(r.return_at))}`;

/** The same request as the app's row: the car, who and when, its states, one main button, the rest behind "...". */
function phoneRow(r: Req, x: { c: Cards[string] | undefined; pic: CarPic | undefined; target: number; at: number; base: string; admin: boolean; refresh: string[]; lead: boolean }): WorkRow {
  const { c, at, base } = x;
  const { href, free, primary } = nextOf(r, base);
  const requested = r.status === 'requested';
  const late = requested && r.waiting_minutes > x.target;
  const lic = c?.licence ?? 'missing';
  const profile = r.renter_id ? (base === '/admin' ? `/admin/renters/${r.renter_id}` : `/staff/renters?id=${r.renter_id}`) : null;
  const claim = r.sales_waits && requested ? opensToYou(r.sales_opens_at) : requested && r.claim ? (r.claim.mine ? 'You are answering it' : r.claim.text) : !requested && r.assigned ? `Handled by ${r.assigned}` : null;
  const phone = r.sample ? r.contact?.phone ?? null : c?.phone ?? null;
  const call = phone ? <ContactButtons phone={phone} name={r.renter} booking={r.sample ? null : r.booking_number} look="icons" testId="bn-contact" /> : null;
  const photo = photoPath(c?.car.photo, 480);
  return {
    id: r.id, testId: `rq-${r.booking_number}`, lead: x.lead, urgent: late, title: r.vehicle, sub: `${r.renter} · ${r.booking_number}`,
    note: `${when(r.pickup_at, at)} to ${when(r.return_at, at)} · ${r.days} day${r.days === 1 ? '' : 's'}`, pic: (x.lead ? bigPic(x.pic) : x.pic) ?? (photo ? { cut: null, photo: photoUrl(photo) } : null),
    href: r.sample ? `${base}/sales-leads/${r.lead_id ?? r.id}` : primary.href, right: r.sample ? null : money(r.total_cents), rightCalm: true,
    quote: (r.sample ? r.note : r.renter_notes?.at(-1)?.body) ?? null,
    pills: [
      requested ? { label: `Waiting ${waitWords(r.waiting_minutes)}`, tone: late ? 'red' : 'ink' } : r.status === 'offered' && r.offer_expires_at ? { label: `Offer expires ${when(r.offer_expires_at, at)}`, tone: 'warn' } : { label: STATE_WORDS[r.state] ?? r.state.replace(/_/g, ' '), tone: r.status === 'expired' ? 'grey' : 'warn' },
      ...(r.sample ? [{ label: 'Sample car: not a real car', tone: 'warn' as const }] : []), ...(['pushed_back', 'waiting_on_renter'].includes(r.state) ? [{ label: STATE_WORDS[r.state]!, tone: 'warn' as const }] : []),
      ...(c?.owner_trip ? [{ label: OWNER_TRIP, tone: 'warn' as const }] : []), ...(r.sample ? [] : [{ label: r.returning ? 'Returning' : 'New renter' },
        lic === 'verified' ? { label: 'Licence verified', tone: 'ok' } : lic === 'pending' ? { label: 'Licence to review', tone: 'warn' } : { label: 'No licence yet', tone: 'warn' }] as PhonePill[]),
      ...(c?.bill_to && c.bill_to !== 'renter' ? [{ label: 'Insurer', tone: 'ink' as const }] : []), ...r.flags.map((f) => ({ label: f, tone: FLAG_RED.has(f) ? 'red' as const : 'warn' as const })), ...(claim ? [{ label: claim }] : [])] as PhonePill[],
    act: r.sample ? <><Link prefetch={false} className="btn btn--sm btn--primary" href={offerFor(r, base, r.suggestions?.[0]?.id)} data-testid={`rq-go-${r.booking_number}`}>Send an offer</Link>{call}</>
      : <><Link prefetch={false} className={`btn btn--sm btn--${primary.kind}`} href={primary.href} data-testid={`rq-go-${r.booking_number}`} data-guide="rq-go">{primary.label}</Link>
        {r.status === 'expired' && <ReopenOffer booking={r.id} pickupAt={r.pickup_at} returnAt={r.return_at} refresh={x.refresh} testId={`rq-reopen-${r.booking_number}`} />}{call}</>,
    more: r.sample ? <><Link prefetch={false} className="btn btn--sm btn--ghost" href={`${base}/sales-leads/${r.lead_id ?? r.id}`} data-testid={`rq-lead-${r.booking_number}`}>Open the enquiry</Link>
      {r.suggestions?.map((y) => <Link key={y.id} prefetch={false} className="btn btn--sm btn--ghost" href={offerFor(r, base, y.id)}>{`Offer ${y.name}`}</Link>)}</>
      : <>{requested && lic !== 'verified' && <Link prefetch={false} className="btn btn--sm btn--ghost" href={`${href}#booking-doc-review`} data-testid={`rq-verify-${r.booking_number}`}>Verify licence</Link>}
        {profile && <Link prefetch={false} className="btn btn--sm btn--ghost" href={profile} data-testid="renter-profile-link">Renter profile</Link>}
        <Link prefetch={false} className="btn btn--sm btn--ghost" href={href}>Open the booking</Link>
        {x.admin && free && <Decline r={r} refresh={x.refresh} />}</>
  };
}

function RequestRow({ r, c, target, at, base, admin, refresh }: { r: Req; c: Cards[string] | undefined; target: number; at: number; base: string; admin: boolean; refresh: string[] }) {
  const car: Car = c?.car ?? { id: r.id, name: r.vehicle, code: null, plate: null, photo: null };
  const { href, free, primary } = nextOf(r, base);
  const requested = r.status === 'requested';
  const otherHolds = requested && !!r.claim && !r.claim.mine;
  const waits = requested && !!r.sales_waits;
  const promise = new Date(at - r.waiting_minutes * 60_000 + PROMISE_MINUTES * 60_000).toISOString();
  const lic = c?.licence ?? 'missing';
  const tone = requested ? (r.waiting_minutes > target ? 'is-late' : 'is-new') : r.status === 'expired' ? 'is-expired' : 'is-offer';
  return (
    <article className={`rq ${tone}`} role="listitem" data-testid={`rq-${r.booking_number}`}>
      <div className="rq__when">
        {requested ? <>
          <span className="bn-k">Waiting</span>
          <b className="rq__wait"><LiveWait key={`${r.id}-${r.waiting_minutes}`} minutes={r.waiting_minutes} target={target} /></b>
          <span className="rq__promise">Promise <DueCountdown to={promise} at={at} left="left" over="over" testId={`rq-promise-${r.booking_number}`} /></span>
        </> : r.status === 'offered' && r.offer_expires_at ? <>
          <span className="bn-k">Offer expires</span><b className="rq__wait">{when(r.offer_expires_at, at)}</b>
          <span className="rq__promise"><DueCountdown to={r.offer_expires_at} at={at} left="left" over="ago" /></span>
        </> : <>
          <span className="bn-k">{r.status === 'pending_payment' ? 'Accepted' : 'Waited'}</span><b className="rq__wait">{waitWords(r.waiting_minutes)}</b>
        </>}
      </div>
      <div className="rq__car">
        <CarLine car={car} number={r.booking_number} href={href} />
        <span className="rq__dates"><b>{when(r.pickup_at, at)}</b> to {when(r.return_at, at)} <span className="rq__days">{r.days} day{r.days === 1 ? '' : 's'}</span></span>
      </div>
      <div className="rq__who">
        <Who r={{ id: r.id, name: r.renter, phone: c?.phone ?? null }} booking={r.booking_number} profile={r.renter_id ? (base === '/admin' ? `/admin/renters/${r.renter_id}` : `/staff/renters?id=${r.renter_id}`) : null} />
        <span className="rq__tags">
          {c?.owner_trip && <Chip tone="amber" testId={`rq-owner-${r.booking_number}`}>{OWNER_TRIP}</Chip>}
          <Chip tone={r.returning ? 'ok' : 'quiet'}>{r.returning ? 'Returning' : 'New renter'}</Chip>
          <Chip tone={lic === 'verified' ? 'ok' : lic === 'pending' ? 'amber' : 'red'} testId={`rq-licence-${r.booking_number}`}>{lic === 'verified' ? 'Licence verified' : lic === 'pending' ? 'Licence to review: send the offer, verify before pickup' : 'No licence yet: send the offer, verify before pickup'}</Chip>
          {c?.bill_to && c.bill_to !== 'renter' && <Chip tone="dark">Insurer</Chip>}
          {r.flags.map((f) => <Chip key={f} tone={FLAG_RED.has(f) ? 'red' : 'amber'}>{f}</Chip>)}
        </span>
      </div>
      {r.renter_notes && r.renter_notes.length > 0 && <div className="rq__notes" data-testid={`rq-notes-${r.booking_number}`}>
        <span className="bn-k">Renter&apos;s note{r.renter_notes.length === 1 ? '' : `s (${r.renter_notes.length})`}</span>
        <p>{r.renter_notes[r.renter_notes.length - 1]!.body}</p></div>}
      <div className="rq__money"><span className="bn-k">Price</span><b>{money(r.total_cents)}</b></div>
      <div className="rq__act">
        <Chip tone={requested ? (r.waiting_minutes > target ? 'red' : 'dark') : r.status === 'expired' ? 'quiet' : 'amber'}>{STATE_WORDS[r.state] ?? r.state.replace(/_/g, ' ')}</Chip>
        {(otherHolds || waits || (requested && r.claim?.mine)) && <span className="rq__claim" data-testid={`claim-${r.booking_number}`}>{waits ? opensToYou(r.sales_opens_at) : r.claim!.mine ? 'You are answering it' : r.claim!.text}</span>}
        {!requested && r.assigned ? <span className="rq__claim" data-testid="rq-handler">Handled by {r.assigned}</span> : null}
        <span className="rq__btns">
          <Link prefetch={false} className={`btn btn--sm btn--${primary.kind}`} href={primary.href} data-testid={`rq-go-${r.booking_number}`} data-guide="rq-go">{primary.label}</Link>
          {/* REQ-879 (the co-owner edit 13): the licence never blocks the offer; Verify licence sits beside Turn into offer, in either order */}
          {requested && lic !== 'verified' && <Link prefetch={false} className="btn btn--sm btn--ghost" href={`${href}#booking-doc-review`} data-testid={`rq-verify-${r.booking_number}`}>Verify licence</Link>}
          {admin && free && <Decline r={r} refresh={refresh} />}
          {r.status === 'expired' && <ReopenOffer booking={r.id} pickupAt={r.pickup_at} returnAt={r.return_at} refresh={refresh} testId={`rq-reopen-${r.booking_number}`} />}
        </span>
      </div>
    </article>
  );
}

// 5130: an enquiry on a sample car (an example car, not a real one) waits here like a request: who asked, for which dates,
// and up to three real cars free then to offer instead. Send an offer opens the offer form on the first one with the dates.
function SampleRow({ r, target, at, base }: { r: Req; target: number; at: number; base: string }) {
  const lead = `${base}/sales-leads/${r.lead_id ?? r.id}`;
  const offer = offerFor(r, base, r.suggestions?.[0]?.id);
  return (
    <article className={`rq rq--sample ${r.waiting_minutes > target ? 'is-late' : 'is-new'}`} role="listitem" data-testid={`rq-${r.booking_number}`}>
      <div className="rq__when">
        <span className="bn-k">Waiting</span>
        <b className="rq__wait"><LiveWait key={`${r.id}-${r.waiting_minutes}`} minutes={r.waiting_minutes} target={target} /></b>
      </div>
      <div className="rq__car">
        <span className="bn-carline"><span className="bn-carline__text"><span className="bn-carline__name">{r.vehicle}</span>
          <span className="bn-carline__id">{r.booking_number}</span></span></span>
        <span className="rq__dates"><b>{when(r.pickup_at, at)}</b> to {when(r.return_at, at)} <span className="rq__days">{r.days} day{r.days === 1 ? '' : 's'}</span></span>
      </div>
      <div className="rq__who">
        <Who r={{ id: r.id, name: r.renter, phone: r.contact?.phone ?? null }} booking={null} />
        <span className="rq__tags">
          <Chip tone="amber" testId={`rq-sample-${r.booking_number}`}>Sample car: not a real car</Chip>
          {r.contact?.email && <Chip tone="quiet">{r.contact.email}</Chip>}
        </span>
        {r.note && <p className="rq__note small">{r.note}</p>}
      </div>
      <div className="rq__suggest" data-testid={`rq-suggest-${r.booking_number}`}>
        <span className="bn-k">Offer a real car</span>
        {r.suggestions && r.suggestions.length > 0
          ? <ul>{r.suggestions.map((x) => <li key={x.id}><Link prefetch={false} className="bn-link" href={offerFor(r, base, x.id)}>{x.name}</Link>{x.same_class ? <span className="muted small"> same class</span> : null}</li>)}</ul>
          : <p className="small muted">No real car is available for these dates: call to suggest other dates.</p>}
      </div>
      <div className="rq__act">
        <Chip tone={r.waiting_minutes > target ? 'red' : 'dark'}>{STATE_WORDS.sample}</Chip>
        {r.assigned ? <span className="rq__claim" data-testid="rq-handler">Handled by {r.assigned}</span> : null}
        <span className="rq__btns">
          <Link prefetch={false} className="btn btn--sm btn--primary" href={offer} data-testid={`rq-go-${r.booking_number}`}>Send an offer</Link>
          <Link prefetch={false} className="btn btn--sm btn--ghost" href={lead} data-testid={`rq-lead-${r.booking_number}`}>Open the enquiry</Link>
        </span>
      </div>
    </article>
  );
}
