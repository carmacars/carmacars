'use client';
import { ResultMsg } from '@/components/ui/Alerts';
import { toStandardImage } from '@/features/uploads/standard-image';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { useState, useTransition } from 'react';
import Link from '@/components/Link';
import { useRouter } from 'next/navigation';
import { fieldAct } from '@/server/actions/field';
import { staffLicenceCheck, staffLicenceUpload } from '@/server/actions/sign-now';
import { startCardRequest } from '@/server/actions/offers';
import { useCardPayments } from '@/features/money/useCardPayments';
import { CardPausedNote } from '@/features/money/CardPausedNote';
import { cardOn } from '@/features/money/card-pay';
import { preparePhoto } from './queue';
import { ID_PHOTO } from '@/lib/image-shrink';
import type { FieldJob, Resolve } from './types';
import { DateInput } from '@/components/DateInput';

import { WhyDisabled } from '@/components/WhyDisabled';
import { SpeakButton } from '@/features/dictation/SpeakButton';
// The ready check resolved on the spot (0151): each line that is not ready says what field staff can do about it here,
// instead of only "Stop". The database decides every step again (app.field_resolve) and records who did what.
const money = (c: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(c / 100);
const KINDS: Array<[string, string]> = [['licence_front', 'Licence, front'], ['licence_back', 'Licence, back'], ['selfie', 'Selfie with the licence']];

function useAct() {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (f: () => Promise<{ ok: boolean; message?: string }>, done: string) => start(async () => {
    setMsg(null);
    const r = await f();
    if (!r.ok) { setMsg({ ok: false, text: r.message ?? 'Not saved.' }); return; }
    setMsg({ ok: true, text: done });
    router.refresh();
  });
  return { msg, pending, run, setMsg };
}

/** The agreement is not signed: the renter signs on this phone (the e-signature; a paper copy is no longer recorded, 0720). */
export function ResolveSignature({ signNow }: { j: FieldJob; signNow: string }) {
  return (
    <div className="fd-fix stack" data-testid="fix-signature">
      <Link prefetch={false} className="btn btn--primary fd-wide" href={signNow} data-testid="fix-sign-now">Sign now on this device</Link>
      <p className="small muted">The renter signs on screen with the e-signature. A signature on paper is not accepted.</p>
    </div>
  );
}

/** A driver's identity is not verified: photograph the licence and the person, confirm each check, done. */
export function ResolveIdentity({ j, r }: { j: FieldJob; r: Resolve }) {
  return (
    <div className="fd-fix stack" data-testid="fix-identity">
      {r.drivers.filter((d) => !d.verified).map((d) => <DriverCheck key={d.driver_id} j={j} r={r} d={d} />)}
    </div>
  );
}
function DriverCheck({ j, r, d }: { j: FieldJob; r: Resolve; d: Resolve['drivers'][number] }) {
  const { msg, pending, run, setMsg } = useAct();
  const router = useRouter();
  const [up, startUp] = useTransition();
  const [c, setC] = useState({ name: false, photo: false, expiry: false, class: false });
  const [num, setNum] = useState('');
  const [exp, setExp] = useState('');
  const l = d.licence as unknown as Record<string, string | null | undefined> & Resolve['drivers'][number]['licence'];
  const needExpiry = !l.expiry;
  const kinds = KINDS.filter(([k]) => k !== 'selfie' || r.selfie_required);
  const have = (k: string) => l[k] === 'submitted' || l[k] === 'approved';
  const allPhotos = kinds.every(([k]) => have(k));
  const photo = (kind: string, f: File | undefined) => {
    if (!f) return;
    startUp(async () => {
      setMsg(null);
      const p = await preparePhoto(f, ID_PHOTO).catch(() => null);
      // Release 24b: HEIC, WEBP or a PDF scan the camera code cannot read: the standard conversion
      let file: File | null = p ? new File([p.blob], `${kind}.jpg`, { type: 'image/jpeg' }) : null;
      if (!file) { try { file = new File([await toStandardImage(f)], `${kind}.jpg`, { type: 'image/jpeg' }); } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'We could not read that file.' }); return; } }
      const fd = new FormData(); fd.set('booking', j.booking!.id); fd.set('driver', d.driver_id); fd.set('kind', kind);
      fd.set('file', file);
      const x = await staffLicenceUpload(fd);
      if (!x.ok) { setMsg({ ok: false, text: x.message }); return; }
      router.refresh();
      // REQ-886: the licence read runs after the upload, never waited on
      if (x.data?.check) void staffLicenceCheck(x.data.check).then((c) => { if (c.ok && c.data?.retake) setMsg({ ok: false, text: c.data.retake }); }).catch(() => undefined);
    });
  };
  const confirm = () => run(() => fieldAct('identity_in_person', { job: j.job.id, driver: d.driver_id, checks: c, licence_number: num || null, licence_expiry: exp || null }),
    `${d.name}'s licence is checked.`);
  return (
    <section className="fd-card stack" aria-label={`Licence of ${d.name}`} data-testid={`fix-driver-${d.role}`}>
      <p><b>{d.name}</b> <span className="small muted">{d.role.replace(/_/g, ' ')}</span></p>
      <ol className="fd-shots">{kinds.map(([k, t]) => (
        <li key={k} className={have(k) ? 'is-done' : undefined}>
          <span><b>{t}</b><span className="small">{have(k) ? ' taken' : l[k] === 'rejected' ? ' rejected: take it again' : ''}</span></span>
          <label className="btn btn--ghost btn--sm fd-cam">{up ? 'Sending' : have(k) ? 'Retake' : 'Take'}
            <input className="vh" type="file" accept={k === 'selfie' ? 'image/*' : PHOTO_ACCEPT} capture={k === 'selfie' ? 'user' : 'environment'} data-testid={`fix-photo-${d.role}-${k}`}
              onChange={(e) => { photo(k, e.target.files?.[0]); e.target.value = ''; }} /></label>
        </li>))}
      </ol>
      <fieldset className="stack" style={{ gap: 'var(--s-2)' }}>
        <legend className="label">Check the original licence in your hand</legend>
        <label className="check"><input type="checkbox" checked={c.name} onChange={(e) => setC({ ...c, name: e.target.checked })} data-testid={`fix-check-name-${d.role}`} /> <span>The name matches the booking ({d.name})</span></label>
        <label className="check"><input type="checkbox" checked={c.photo} onChange={(e) => setC({ ...c, photo: e.target.checked })} data-testid={`fix-check-photo-${d.role}`} /> <span>The photo on the licence is the person in front of me</span></label>
        <label className="check"><input type="checkbox" checked={c.expiry} onChange={(e) => setC({ ...c, expiry: e.target.checked })} data-testid={`fix-check-expiry-${d.role}`} /> <span>Valid past the return date{l.expiry ? ` (expires ${l.expiry})` : ''}</span></label>
        <label className="check"><input type="checkbox" checked={c.class} onChange={(e) => setC({ ...c, class: e.target.checked })} data-testid={`fix-check-class-${d.role}`} /> <span>Class G2 or G, and no sign of alteration</span></label>
      </fieldset>
      {needExpiry && <div className="stack">
        <label className="field"><span className="label">Licence number (from the card)</span><input className="input" autoCapitalize="characters" value={num} onChange={(e) => setNum(e.target.value)} data-testid={`fix-number-${d.role}`} /></label>
        <label className="field"><span className="label">Expiry date</span><DateInput className="input" type="date" value={exp} onChange={(e) => setExp(e.target.value)} data-testid={`fix-expiry-${d.role}`} /></label>
      </div>}
      <><button type="button" className="btn btn--primary fd-wide" disabled={pending || up || !allPhotos || !(c.name && c.photo && c.expiry && c.class) || (needExpiry && !exp)}
        onClick={confirm} data-testid={`fix-identity-confirm-${d.role}`} aria-describedby="why-readyresolve-107">{pending ? 'Saving' : 'The licence checks out'}</button><WhyDisabled id="why-readyresolve-107" why={((!allPhotos) || (!(c.name && c.photo && c.expiry && c.class)) || ((needExpiry && !exp))) ? 'Add every photo and fill in the name, licence class and expiry first' : null} /></>
      {!allPhotos && <p className="small muted">Take the {kinds.filter(([k]) => !have(k)).map(([, t]) => t.toLowerCase()).join(', ')} first.</p>}
      <ResultMsg res={msg} small />
    </section>
  );
}

/** The deposit is not taken: a card hold on the renter's phone, or e-Transfer or cash when allowed. */
export function ResolveDeposit({ j, r, back }: { j: FieldJob; r: Resolve; back: string }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  const [card, startCard] = useTransition();
  const [ref, setRef] = useState('');
  const [owed, setOwed] = useState('');
  const [cardErr, setCardErr] = useState<string | null>(null);
  // hotfix 3650: card payments paused: no card hold here, the renter pays the deposit by e-Transfer or cash
  const cardState = useCardPayments();
  const b = j.booking!;
  // REQ-1300: what the renter hands over in cash or by e-Transfer, the amount that is recorded
  const offline = r.deposit_offline_cents ?? r.deposit_cents;
  // REQ-412: a hold whatever the length (0541, 7418): the processor saves no card without a payment, so "save the card" failed here
  const hold = () => startCard(async () => {
    setCardErr(null);
    const x = await startCardRequest({ booking: b.booking_number, kind: 'hold', channel: 'device', back });
    if (!x.ok) { setCardErr(x.message); return; }
    router.push(x.data.url);
  });
  return (
    <div className="fd-fix stack" id="fix-deposit" data-testid="fix-deposit">
      <p className="small">Deposit {money(r.deposit_cents)}{offline !== r.deposit_cents && !r.deposit_card_only ? ` on a credit card, ${money(offline)} in cash or by e-Transfer` : ''}{j.ready?.deposit === 'declined' ? ': the card was declined. Ask for another credit card in the renter’s name.' : '.'}</p>
      {!cardOn(cardState) ? (r.deposit_card_only ? <p className="alert alert--warn small" data-testid="fix-deposit-paused"><span>Card payments are paused. Call the office before you hand over the car.</span></p> : <CardPausedNote compact card={cardState} bookingNumber={b.booking_number} depositCents={offline} />) : <><button type="button" className="btn btn--primary fd-wide" disabled={card} onClick={hold} data-testid="fix-deposit-card" aria-describedby="why-readyresolve-134">
        {card ? 'Opening' : 'Card hold: hand this phone to the renter'}</button><WhyDisabled id="why-readyresolve-134" why={card ? 'Opening the card form' : null} /></>}
      {cardErr && <p className="alert alert--error small" role="alert"><span>{cardErr}</span></p>}
      {r.deposit_card_only && <p className="small" data-testid="fix-deposit-card-only">Credit card coverage: the deposit goes on that card only. No cash or e-Transfer. For another way, call the office.</p>}
      {r.deposit_methods.includes('e_transfer') && (
        <details className="fd-fix__more" data-testid="fix-deposit-etransfer">
          <summary>Paid by e-Transfer</summary>
          <div className="stack">
            <p className="small">The renter sends {money(offline)}{r.e_transfer_email ? <> to <b>{r.e_transfer_email}</b></> : null} and shows you the confirmation with its reference number.</p>
            <label className="field"><span className="label">e-Transfer reference number</span><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} autoCapitalize="characters" data-testid="fix-etransfer-ref" /></label>
            <><button type="button" className="btn btn--primary fd-wide" disabled={pending || ref.trim().length < 3}
              onClick={() => run(() => fieldAct('deposit_offline', { job: j.job.id, method: 'e_transfer', reference: ref.trim() }), 'Deposit recorded as e-Transfer.')} data-testid="fix-etransfer-save" aria-describedby="why-readyresolve-143">{pending ? 'Saving' : 'Record the e-Transfer'}</button><WhyDisabled id="why-readyresolve-143" why={((ref.trim().length < 3)) ? 'Enter the reference first (3 characters or more)' : null} /></>
          </div>
        </details>)}
      {r.deposit_methods.includes('cash') && (
        <details className="fd-fix__more" data-testid="fix-deposit-cash">
          <summary>Paid in cash</summary>
          <div className="stack">
            <p className="small">Count {money(offline)} in front of the renter, keep it apart, and bring it to the office: Finance gets a task to collect it from you.</p>
            <button type="button" className="btn btn--primary fd-wide" disabled={pending}
              onClick={() => run(() => fieldAct('deposit_offline', { job: j.job.id, method: 'cash' }), 'Cash deposit recorded. Hand it to Finance.')} data-testid="fix-cash-save">{pending ? 'Saving' : `I received ${money(offline)} in cash`}</button>
          </div>
        </details>)}
      {/* r48 (2970): the car goes with the deposit still owed; the renter is asked for it each morning */}
      <details className="fd-fix__more" data-testid="fix-deposit-owed">
        <summary>Let the car go with the deposit owed</summary>
        <div className="stack">
          <p className="small">Only when the renter cannot place it now. They are asked for it each morning; after 48 hours an Admin gets a To do.</p>
          <label className="field"><span className="label">Why the car goes before the deposit is taken</span><input className="input" value={owed} onChange={(e) => setOwed(e.target.value)} data-testid="fix-owed-reason" /></label>
          <><button type="button" className="btn btn--primary fd-wide" disabled={pending || owed.trim().length < 5}
            onClick={() => run(() => fieldAct('deposit_pending_allow', { job: j.job.id, reason: owed.trim() }), 'Done. Go on with the check-in; the deposit stays owed.')} data-testid="fix-owed-save" aria-describedby="why-readyresolve-162">{pending ? 'Saving' : 'Let it go with the deposit owed'}</button><WhyDisabled id="why-readyresolve-162" why={((owed.trim().length < 5)) ? 'Say what is owed first (5 characters or more)' : null} /></>
        </div>
      </details>
      <ResultMsg res={msg} small />
    </div>
  );
}

/** The tracker is not reporting: release with a reason, an Admin is told at once. */
export function TrackerOverride({ j, r }: { j: FieldJob; r: Resolve }) {
  const { msg, pending, run } = useAct();
  const [reason, setReason] = useState('');
  if (r.tracker_override) return <p className="fd-line is-ok" data-testid="tracker-overridden"><span aria-hidden="true">✓</span> Released without the tracker: {r.tracker_override.reason}. An Admin was told.</p>;
  if (!r.tracker_override_allowed) return null;
  return (
    <details className="fd-fix__more" data-testid="fix-tracker">
      <summary>The car has to go anyway?</summary>
      <div className="stack">
        <p className="small">Say why. The car is released with the tracker recorded as not reporting, and an Admin gets an urgent task right away.</p>
        <label className="field"><span className="label">Reason</span><textarea className="input" value={reason} onChange={(e) => setReason(e.target.value)} data-testid="fix-tracker-reason" placeholder="Underground parking, no signal; the office confirmed by phone" /><SpeakButton value={reason} onText={setReason} max={500} testId="fix-tracker-reason-speak" /></label>
        <><button type="button" className="btn btn--primary fd-wide" disabled={pending || reason.trim().length < 10}
          onClick={() => run(() => fieldAct('tracker_override', { job: j.job.id, reason: reason.trim() }), 'Recorded. An Admin was told. Go on.')} data-testid="fix-tracker-save" aria-describedby="why-readyresolve-183">{pending ? 'Saving' : 'Release without the tracker'}</button><WhyDisabled id="why-readyresolve-183" why={((reason.trim().length < 10)) ? 'Write the reason first (10 characters or more)' : null} /></>
        <ResultMsg res={msg} small />
      </div>
    </details>
  );
}
