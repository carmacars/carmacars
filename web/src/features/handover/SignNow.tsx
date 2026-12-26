'use client';
import { useState, useTransition, type ReactNode } from 'react';
import Link from '@/components/Link';
import { useRouter } from 'next/navigation';
import type { Consent } from '@/features/agreement/model';
import type { Clause } from '@/features/agreement/extra';
import { EsignFlow, showMissing } from '@/features/signing/EsignFlow';
import type { EsignMissing, EsignReady } from '@/features/signing/types';
import { useWhenSaved } from '@/features/signing/when-saved';
import { ID_PHOTO, shrinkImage } from '@/lib/image-shrink';
import { toStandardImage } from '@/features/uploads/standard-image';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { prepareAgreementNow, signInPerson, staffLicenceCheck, staffLicenceUpload } from '@/server/actions/sign-now';
import type { Signer, SigningState } from './types';

import { WhyDisabled } from '@/components/WhyDisabled';
// "Sign now on this device" (migration 0130). The staff view lists who still signs, with their licence on file; the
// staff member checks the name and the original licence (and can photograph it), then hands the device over. The
// signer's view shows the agreements (CarmaCars' and Blind Spot's), the statements and the signature; then "hand the
// device back", and the staff view again. The record says it was signed in person, collected by this staff member.
const KINDS: Array<[string, string]> = [['licence_front', 'Licence, front'], ['licence_back', 'Licence, back'], ['selfie', 'Selfie with the licence']];

export function SignNow({ s, base, agreement, consents, staffName, terms, pickupPrinted, notice }: { s: SigningState; base: string; agreement: ReactNode; consents: Consent[]; staffName: string; terms: Clause[]; pickupPrinted?: boolean;
  /** what only the staff member should see: gone once the device is handed over */ notice?: ReactNode }) {
  const router = useRouter();
  const [who, setWho] = useState<Signer | null>(null);
  const [mode, setMode] = useState<'staff' | 'signer' | 'done'>('staff');
  const [checks, setChecks] = useState<Record<string, { name: boolean; licence: boolean }>>({});
  const [doneMsg, setDoneMsg] = useState('');
  const open = s.agreement && (s.agreement.status === 'open' || s.agreement.status === 'signed');
  const waiting = s.signers.filter((x) => !x.signed_at);
  if (!open) return <PrepareNow s={s} />;

  if (mode === 'signer' && who) return (
    <SignerView s={s} who={who} agreement={agreement} consents={who.role === 'renter' ? consents : consents.filter((c) => c.n <= 3)} terms={terms}
      identity={{ name_confirmed: !!checks[who.id]?.name, licence_seen: !!checks[who.id]?.licence }}
      onCancel={() => setMode('staff')}
      onSigned={(declined) => { setDoneMsg(declined ? `Signed. The card was not charged: ${declined}` : 'Signed.'); setMode('done'); }} />
  );
  if (mode === 'done' && who) return (
    <div className="pt-card hr-sign__handoff stack" role="status" data-testid="sign-now-done">
      <h2 className="d3">{doneMsg} Thank you, {who.name.split(' ')[0]}.</h2>
      <p className="lead">Please hand the device back to {staffName}.</p>
      <button className="btn btn--primary btn--lg" type="button" onClick={() => { setWho(null); setMode('staff'); router.refresh(); }} data-testid="sign-now-back">Back to the staff view</button>
    </div>
  );
  return (
    <div className="stack-lg" data-testid="sign-now-staff">
      {notice}
      {waiting.length > 0 && <p className="small" data-testid="sign-now-pickup">{pickupPrinted ? 'The agreement shows the check-in readings (time, kilometres and fuel out): signing now makes them part of the signed copy.' : 'Signing at pickup? Record the odometer and fuel on the check-in first: the agreement then shows them and the signed copy holds them.'}</p>}
      {waiting.length === 0 && <p className="alert alert--ok" role="status" data-testid="sign-now-all-signed"><span className="alert__title">Everyone has signed</span><span><Link prefetch={false} className="link" href={base}>Back to the booking</Link></span></p>}
      {/* order: the renter first, then the other drivers */ s.signers.map((g) => (
        <section key={g.id} className={`pt-card${g.signed_at ? '' : ' pt-card--next'}`} aria-labelledby={`sn-${g.id}`} data-testid={`sign-now-signer-${g.role}`}>
          <div className="pt-card__head"><h2 className="d4" id={`sn-${g.id}`}>{g.name}</h2><span className="badge badge--outline">{g.role === 'renter' ? 'Renter' : 'Additional driver'}</span></div>
          {g.signed_at ? <p className="fd-line is-ok"><span aria-hidden="true">✓</span> Signed{g.in_person ? ' in person' : ''}</p> : (
            <div className="stack">
              <Licence s={s} g={g} />
              <fieldset className="stack" style={{ gap: 'var(--s-2)' }}>
                <legend className="label">Before you hand over the device</legend>
                <label className="check"><input type="checkbox" checked={!!checks[g.id]?.name} onChange={(e) => setChecks((c) => ({ ...c, [g.id]: { name: e.target.checked, licence: !!c[g.id]?.licence } }))} data-testid="sn-name" /> <span>The person in front of me is {g.name}: the name matches their licence.</span></label>
                <label className="check"><input type="checkbox" checked={!!checks[g.id]?.licence} onChange={(e) => setChecks((c) => ({ ...c, [g.id]: { name: !!c[g.id]?.name, licence: e.target.checked } }))} data-testid="sn-licence" /> <span>I saw the original licence: the photo matches the person and it has not expired.</span></label>
              </fieldset>
              <><button className="btn btn--primary" type="button" disabled={!checks[g.id]?.name || !checks[g.id]?.licence} onClick={() => { setWho(g); setMode('signer'); window.scrollTo(0, 0); }} data-testid={`sn-hand-${g.role}`} aria-describedby="why-signnow-59">
                Hand the device to {g.name.split(' ')[0]}</button><WhyDisabled id="why-signnow-59" why={((!checks[g.id]?.name) || (!checks[g.id]?.licence)) ? 'Check the name and the licence first' : null} /></>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function Licence({ s, g }: { s: SigningState; g: Signer }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const l = g.licence;
  const up = (kind: string, f: File | undefined) => {
    if (!f || !g.driver_id) return;
    const driver = g.driver_id;
    start(async () => {
      // a licence or selfie: redrawn at most 2560 px, upright, without the camera's metadata (lib/image-shrink)
      const p = await shrinkImage(f, ID_PHOTO).catch(() => ({ blob: f as Blob, width: 0 }));
      // Release 24b: a photo the camera code cannot read (HEIC, WEBP, a PDF scan) through the standard conversion
      let file: File | null = p.width ? new File([p.blob], `${kind}.jpg`, { type: 'image/jpeg' }) : null;
      if (!file) { try { file = new File([await toStandardImage(f)], `${kind}.jpg`, { type: 'image/jpeg' }); } catch (e) { setErr(e instanceof Error ? e.message : 'We could not read that file.'); return; } }
      const fd = new FormData(); fd.set('booking', s.booking_id); fd.set('driver', driver); fd.set('kind', kind);
      fd.set('file', file);
      const r = await staffLicenceUpload(fd); setErr(r.ok ? null : r.message); if (!r.ok) return;
      router.refresh();
      // REQ-886: the licence read runs after the upload, never waited on
      if (r.data?.check) void staffLicenceCheck(r.data.check).then((c) => { if (c.ok && c.data?.retake) setErr(c.data.retake); }).catch(() => undefined); });
  };
  return (
    <div className="stack" style={{ gap: 'var(--s-2)' }} data-testid="sn-licence-state">
      <p className="small">{l.complete ? <>Licence on file{l.verified ? ', verified' : ', in review'}{l.expiry ? `, expires ${l.expiry}` : ''}.</> : <>Licence still needed: {l.missing.join(', ')}.</>}</p>
      {g.outside_ontario && <p className="small" data-testid="sn-outside-ontario">Licence from {g.outside_ontario}: add a main driver with an Ontario licence, or an Admin can let it go on the booking.</p>}
      {!l.complete && g.driver_id && <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        {KINDS.filter(([k]) => !(l as unknown as Record<string, string | null>)[k] || (l as unknown as Record<string, string | null>)[k] === 'rejected').map(([k, t]) => (
          <label key={k} className="btn btn--ghost btn--sm">{pending ? 'Uploading' : k === 'selfie' ? `Photograph: ${t}` : `Add: ${t} (camera or photos)`}
            <input className="vh" type="file" accept={k === 'selfie' ? 'image/*' : PHOTO_ACCEPT} capture={k === 'selfie' ? 'user' : undefined} data-testid={`sn-photo-${k}`} onChange={(e) => { up(k, e.target.files?.[0]); e.target.value = ''; }} /></label>
        ))}
      </div>}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

function SignerView({ s, who, agreement, consents, terms, identity, onCancel, onSigned }: { s: SigningState; who: Signer; agreement: ReactNode; consents: Consent[]; terms: Clause[]; identity: { name_confirmed: boolean; licence_seen: boolean };
  onCancel: () => void; onSigned: (declined: string | null) => void }) {
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [sig, setSig] = useState<EsignReady | null>(null);
  const [missing, setMissing] = useState<EsignMissing | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const all = consents.every((c) => ticked.has(c.code));
  const submit = () => {
    if (!all) { setErr(`Tick the ${consents.length === 4 ? 'four' : 'three'} statements.`); return; }
    // REQ-671: the error names the first step still missing and the page scrolls to it
    if (!sig) { setErr(missing?.text ?? 'Finish the signing steps above.'); showMissing(missing); return; }
    setErr(null);
    start(async () => {
      const r = await signInPerson({ booking: s.booking_id, signer: who.id, sha: s.agreement!.document_sha256, companionSha: who.role === 'renter' && s.companion?.status === 'open' ? s.companion.document_sha256 : null,
        consents: [...ticked], typedName: sig.method === 'typed' ? sig.typedName : undefined, drawnPath: sig.method === 'drawn' ? sig.drawnPath : undefined, session: sig.session,
        device: typeof navigator !== 'undefined' ? navigator.userAgent : undefined, identity });
      if (!r.ok) { setErr(r.message); return; }
      onSigned(r.data.declined);
    });
  };
  const saved = useWhenSaved(sig, missing, submit);
  const press = () => { if (all && saved.hold()) setErr(null); else submit(); };
  return (
    <div className="stack-lg hr-sign" data-testid="sign-now-signer">
      <header className="stack"><p className="pt-kicker">Booking {s.booking_number}</p><h1 className="d2">{who.name.split(' ')[0]}, please read and sign</h1>
        <p className="muted">{who.role === 'renter' ? 'Your rental agreement, filled in with your booking and your details.' : 'You are an additional driver on this booking. Read the agreement and accept it.'}</p></header>
      <details className="sg-docs" open><summary>Read the full rental agreement</summary>{agreement}</details>
      {who.role === 'renter' && s.companion && <p className="small" data-testid="sn-companion">We rent under Blind Spot Car Rental&apos;s insurance, so your rental also has their agreement, filled in with the same booking and details. Your one signature below signs both agreements.</p>}
      {who.role === 'renter' && (s.partners ?? []).some((p) => p.status === 'open') && <p className="small" data-testid="sn-partner">Your rental also has the car owner&apos;s own agreement: {(s.partners ?? []).filter((p) => p.status === 'open').map((p) => p.title).join(', ')}. It is in your documents to read, and your one signature below signs it too.</p>}
      <fieldset className="pt-consents">
        <legend>Before you sign</legend>
        <label className="check pk-all"><input type="checkbox" checked={all} onChange={(e) => setTicked(e.target.checked ? new Set(consents.map((c) => c.code)) : new Set())} data-testid="sn-consents-all" />
          <span><b>All {consents.length === 4 ? 'four' : 'three'}</b>: I agree to each statement below</span></label>
        <div className="pk-statements">{consents.map((c) => (
          <label key={c.code} className="check"><input type="checkbox" checked={ticked.has(c.code)} onChange={(e) => { const n = new Set(ticked); if (e.target.checked) n.add(c.code); else n.delete(c.code); setTicked(n); }} />
            <span><b>{c.n}. {c.title}.</b> {c.text}</span></label>))}</div>
      </fieldset>
      <EsignFlow key={`${who.id}:${s.agreement?.document_sha256 ?? ''}`} ctx={{ kind: 'in_person', booking: s.booking_id, signer: who.id }} terms={terms} onReady={(v, m) => { setSig(v); setMissing(m ?? null); }} docsLabel={who.role === 'renter' && (s.companion || (s.partners ?? []).some((p) => p.status === 'open')) ? 'all the agreements' : 'the agreement'} />
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        <button className="btn btn--primary btn--lg" type="button" disabled={pending || saved.waiting} onClick={press} data-testid="sn-sign">{pending || saved.waiting ? 'Signing' : who.role === 'renter' ? 'Sign the agreement' : 'Accept and sign'}</button>
        <button className="btn btn--ghost" type="button" disabled={pending} onClick={onCancel}>Give the device back without signing</button>
      </div>
      <p className="xs muted">We record the time, the device and that you signed in person with CarmaCars staff.</p>
    </div>
  );
}

// No agreement yet (sim item 2): make it here, so the renter signs on this device without first saving their details at home.
function PrepareNow({ s }: { s: SigningState }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  // r44 (2812): an ended rental too (an Admin makes its agreement for the insurer's file; the database says who may)
  const can = ['pending_payment', 'confirmed', 'on_rent', 'returned', 'closed'].includes(s.status) && !s.agreement;
  return (
    <div className="pt-empty stack" data-testid="sign-now-none">
      <p>No rental agreement is waiting for a signature on this booking yet.</p>
      {can && <p><button className="btn btn--primary" type="button" disabled={pending} data-testid="sign-now-prepare"
        onClick={() => start(async () => { setErr(null); const r = await prepareAgreementNow(s.booking_id); if (r.ok) router.refresh(); else setErr(r.message); })}>{pending ? 'Preparing the agreement' : 'Prepare the agreement to sign now'}</button></p>}
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
    </div>
  );
}
