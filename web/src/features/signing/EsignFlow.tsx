'use client';
import { useEffect, useRef, useState } from 'react';
import { SignaturePad } from '@/features/portal/SignaturePad';
import { CONSENTS, type ConsentCode } from '@/features/agreement/extra';
import { DOC_CONSENTS, type Term } from './terms';
import { esignCheckCode, esignSaved, esignSendCode, esignSetMobile, esignStart, esignStep, esignUseSaved } from '@/server/actions/esign';
import { sameName } from './names';
import { clearsPad } from './id-match';
import type { EsignContext, EsignMissing, EsignReady, EsignView } from './types';

import { WhyDisabled } from '@/components/WhyDisabled';

// REQ-671: the longest a step may take before the signer is told it did not save. The signature step has no limit: it
// waits for our own server's AI to compare it with the ID (owner Dec 4: "It's OK if it takes some time it's literally free")
const STEP_WAIT_MS = 60_000;

/** REQ-671: bring the missing step into view and put the focus on it (the page's own error names it). */
export function showMissing(m: EsignMissing | null | undefined) {
  const el = m?.target ? document.getElementById(m.target) : null;
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  (el.matches('input, button, canvas, [tabindex]') ? el : el.closest<HTMLElement>('section') ?? el).focus?.({ preventScroll: true });
}
// The signature that holds up (migration 0154), the same on every signing page (since 0193 every signature on the site): 1. confirm it is you with a code sent
// to the phone or email on file (0186: only when Program settings require it; otherwise an optional link); 2. say you
// read the documents; 3. initial each key term (saved when the signer presses Save initials; Clear takes it back); 4.
// give the consents; 5. draw your signature. Each step is recorded with its time, IP address and device (and the place, if the signer allows it)
// and goes in the certificate of completion. The page's own Sign button is enabled once onReady gives the session.
// REQ-671: until then onReady also names the first step still missing (its words and where it is on the page), so the
// page's error points to that step, never to the whole list.
export function EsignFlow({ ctx, terms, onReady, docsLabel = 'the agreement above' }: { ctx: EsignContext; terms: Term[]; onReady: (r: EsignReady | null, missing?: EsignMissing) => void; docsLabel?: string }) {
  const consentText: Record<string, string> = ctx.kind === 'documents' || ctx.kind === 'cosigner' ? DOC_CONSENTS : CONSENTS;
  const [v, setV] = useState<EsignView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [channel, setChannel] = useState<'sms' | 'email'>('sms');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  // REQ-186 (5420): the full name, typed in its own field; the signature itself is always drawn
  const [fullName, setFullName] = useState('');
  const [nameSaved, setNameSaved] = useState('');
  const [sigPath, setSigPath] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  // initials drawn or typed but not saved yet, by key term (saved only on Save initials)
  const [drafts, setDrafts] = useState<Record<string, string | null>>({});
  // REQ-722: the initials and the signature drawn once in this signing, offered with one tap on each next box
  const [myInitials, setMyInitials] = useState<string | null>(null);
  const [drawOwn, setDrawOwn] = useState<Record<string, boolean>>({});
  const [mySig, setMySig] = useState<string | null>(null);
  const geoAsked = useRef(false);
  // the drawing made before a refresh, shown in place of an empty box (the box would clear it)
  const [keptSig, setKeptSig] = useState<string | null>(null);
  // r48: the drawing is stored once the signer stops drawing (not at every stroke), and the Sign button waits for it:
  // a Sign pressed while the last stroke was uploading sent an earlier stroke ("does not match the one drawn")
  const [sigBusy, setSigBusy] = useState(false);
  // REQ-671: the last drawing that did not save, for "Save my signature again" (no need to draw again)
  const [sigFailed, setSigFailed] = useState<string | null>(null);
  const sigTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sigSeq = useRef(0);
  // REQ-186: a drawing that looked different from the ID empties the box (a new key remounts the pad)
  const [padKey, setPadKey] = useState(0);
  // r48 (2911): a returning renter's saved signature and initials, one tap each
  const [saved, setSaved] = useState<{ saved_signature: boolean; saved_initials: boolean; initials: string | null } | null>(null);
  const [usedSaved, setUsedSaved] = useState(false);

  const restore = (d: EsignView) => {
    const k = d.kept;
    if (k?.full_name) { setFullName(k.full_name); setNameSaved(k.full_name); }
    if (k?.signature_png && d.path) { setSigPath(d.path); setKeptSig(k.signature_png); setMySig(k.signature_png); }
    if (k?.initials_png) setMyInitials(k.initials_png);
  };
  useEffect(() => {
    let live = true;
    esignStart(ctx).then((r) => {
      if (!live) return;
      if (r.ok) {
        setV(r.data); setChannel(r.data.default_channel ?? r.data.channels[0]?.channel ?? 'email');
        restore(r.data);
        void esignSaved(ctx, r.data.id).then((s) => { if (live && s.ok) setSaved(s.data); });
      } else setErr(r.message);
    });
    return () => { live = false; if (sigTimer.current) clearTimeout(sigTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // the place, once identity is confirmed (or the code is not asked for), if the signer's device allows it (never in the way)
  const codeOk = !!v && (v.verified || !v.code_required);
  useEffect(() => {
    if (!v || !codeOk || geoAsked.current || typeof navigator === 'undefined' || !navigator.geolocation) return;
    geoAsked.current = true;
    navigator.geolocation.getCurrentPosition((p) => { void esignStep(ctx, v.id, { kind: 'geolocation', lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }); }, () => undefined, { timeout: 8000, maximumAge: 600000 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codeOk]);

  // one step at a time, in the order given: each answer is the session after that step (a later step never sees an
  // earlier answer arrive after it)
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const canFix = ctx.kind === 'renter' || ctx.kind === 'amendment' || ctx.kind === 'in_person';
  const run = (f: () => Promise<{ ok: true; data: EsignView & { devCode?: string; path?: string } } | { ok: false; message: string }>, waitMs: number | null = STEP_WAIT_MS) => {
    const p = queue.current.then(async () => {
      setBusy(true); setErr(null);
      // REQ-671: a step that throws (the connection dropped, the server failed) or takes over a minute ends with an
      // error the signer can act on; before, the step's promise never settled and "Saving your signature..." stayed
      try {
        const r = waitMs === null ? await f() : await Promise.race([f(), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), waitMs))]);
        if (r.ok) { setV(r.data); if (r.data.devCode) setDevCode(r.data.devCode); return r.data; }
        setErr(r.message); return null;
      } catch { setErr('That step did not save: the connection dropped or the site is slow. Try again.'); return null; } finally { setBusy(false); }
    });
    queue.current = p.catch(() => undefined);
    return p;
  };
  function saveName() {
    const n = fullName.trim();
    if (!v || n.length < 3 || n === nameSaved) return;
    void run(() => esignStep(ctx, v.id, { kind: 'full_name', fullName: n })).then((d) => { if (d) setNameSaved(n); });
  }
  // REQ-671: the first step still missing, in the order of the page
  function firstMissing(): EsignMissing {
    if (!v) return { text: 'The signing steps are still loading. Wait a moment, or reload the page.', target: null };
    const want = terms.filter((t) => v.required_initials.includes(t.code));
    const done = want.filter((t) => v.initials.includes(t.code)).length;
    if (!(v.verified || !v.code_required)) return { text: 'Confirm it is you: send the code and type it in, then press Confirm.', target: 'es-1' };
    if (!v.viewed) return { text: `Tick "I have read ${docsLabel}".`, target: 'es-2' };
    if (done < want.length) return { text: `Initial the key terms: ${done} of ${want.length} saved. Draw your initials in each box, then press Save initials under it.`, target: 'es-3' };
    if (!v.required_consents.every((c) => v.consents.includes(c))) return { text: 'Tick each consent box.', target: 'es-4' };
    if (fullName.trim().length < 3) return { text: 'Type your full name, as on your ID, above the signature box.', target: 'es-full-name' };
    if (!nameSaved) return busy ? { text: 'Your name is still saving. Wait a moment, then press the button again.', target: 'es-full-name', saving: true }
      : { text: 'Your name did not save. Tap the name box, then tap outside it to save it again.', target: 'es-full-name' };
    if (sigFailed) return { text: 'Your signature did not save. Press "Save my signature again".', target: 'es-sig-retry' };
    if (sigBusy) return { text: 'Your signature is still saving. Wait a moment, then press the button again.', target: 'es-sig', saving: true };
    if (!sigPath) return { text: 'Draw your signature in the box.', target: 'es-sig' };
    return { text: 'A step did not save. Reload the page: the steps you finished stay saved.', target: null };
  }
  useEffect(() => {
    if (v?.ready && sigPath && !sigBusy && nameSaved) onReady({ session: v.id, method: 'drawn', drawnPath: sigPath, typedName: nameSaved });
    else onReady(null, firstMissing());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, sigPath, sigBusy, nameSaved, fullName, sigFailed, busy]);
  // REQ-671: the name saves as it is typed (a short pause), not only when the field is left: on an iPhone, a finger on
  // the signature box does not take the focus from the field, so the name was never saved and Sign stayed refused
  useEffect(() => {
    const n = fullName.trim();
    if (!v || n.length < 3 || n === nameSaved) return;
    const t = setTimeout(saveName, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullName]);
  if (!v) return <p className="small muted" role="status" data-testid="esign-loading">{err ?? 'Preparing your signature…'}</p>;
  // the drawing: stored 600 ms after the last stroke; only the newest drawing's answer is kept
  const drew = (png: string | null) => {
    // an empty box (it is fitted again when the screen turns) leaves a saved signature in place
    if (!png && usedSaved) return;
    if (sigTimer.current) clearTimeout(sigTimer.current);
    const seq = ++sigSeq.current;
    setUsedSaved(false); setSigFailed(null);
    if (!png) { setSigPath(null); setSigBusy(false); return; }
    setSigBusy(true);
    sigTimer.current = setTimeout(() => saveSignature(png, seq), 600);
  };
  const saveSignature = (png: string, seq: number) => {
    let redraw = false;
    setSigBusy(true); setSigFailed(null);
    void run(() => esignStep(ctx, v.id, { kind: 'signature', png, fullName: nameSaved || fullName.trim() || undefined }).then((r) => { redraw = clearsPad(r); return r; })).then((d) => {
      if (seq !== sigSeq.current) return;
      if (redraw) setPadKey((k) => k + 1);
      const p = (d as { path?: string } | null)?.path ?? null;
      setSigPath(p); setSigBusy(false); setSigFailed(!p && !redraw ? png : null);
      if (p) setMySig(png); else if (redraw) setMySig(null);
    });
  };
  const useSavedSignature = () => {
    if (sigTimer.current) clearTimeout(sigTimer.current);
    const seq = ++sigSeq.current;
    setSigBusy(true); setSigFailed(null);
    void run(() => esignUseSaved(ctx, v.id, 'signature')).then((d) => {
      if (seq !== sigSeq.current) return;
      const p = (d as { path?: string } | null)?.path ?? null;
      setSigPath(p); setUsedSaved(!!p); setSigBusy(false);
    });
  };
  const nameDiffers = fullName.trim().length > 2 && !sameName(fullName, v.signer_name);
  const want = terms.filter((t) => v.required_initials.includes(t.code));
  const initialsDone = want.every((t) => v.initials.includes(t.code));
  const consentsDone = v.required_consents.every((c) => v.consents.includes(c));
  // step 1 is shown when the code is required, already confirmed, or the signer chose to verify by code
  const askCode = v.code_required || v.verified || showCode;
  const n0 = askCode ? 1 : 0;
  const saveInitials = (code: string, step: { png?: string }) => run(() => esignStep(ctx, v.id, { kind: 'initial', code, ...step }))
    .then((d) => { if (d) { setDrafts((x) => ({ ...x, [code]: null })); if (step.png) setMyInitials(step.png); } });
  // clearing a saved initial removes it from the session: the signer initials again (and signs again after)
  const clearInitials = (code: string) => run(() => esignStep(ctx, v.id, { kind: 'initial_clear', code }))
    .then((d) => { if (d) { setDrafts((x) => ({ ...x, [code]: null })); setSigPath(null); } });
  return (
    <div className="es-flow" data-testid="esign-flow" data-ready={v.ready ? 'true' : 'false'} data-complete={v.ready && sigPath && !sigBusy && nameSaved ? 'true' : 'false'}>
      {!askCode && <p className="small" data-testid="esign-code-optional">
        <button type="button" className="link" onClick={() => setShowCode(true)} data-testid="esign-code-open">Verify by code (optional)</button></p>}
      {askCode && <section className="es-step" data-state={v.verified ? 'done' : 'open'} aria-labelledby="es-1">
        <div className="es-step__head"><h3 className="d4" id="es-1">1. Confirm it is you{v.code_required ? '' : ' (optional)'}</h3>{v.verified && <span className="badge" data-testid="esign-verified">Confirmed</span>}</div>
        {!v.verified && <>
          <p className="small">We send a 6-digit code to {v.signer_name.split(' ')[0]}&apos;s phone or email on file. It shows the signature is yours.</p>
          {v.channels.length === 0 && !canFix ? <p className="alert alert--error" role="alert"><span>No mobile number or email is on file for {v.signer_name}. Ask CarmaCars to add one.</span></p> : <>
            <fieldset className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-3)' }}><legend className="vh">Where to send the code</legend>
              {v.channels.map((c) => <label key={c.channel} className="check"><input type="radio" name="es-channel" checked={channel === c.channel} onChange={() => setChannel(c.channel)} data-testid={`esign-channel-${c.channel}`} />
                <span>{c.channel === 'sms' ? 'Text' : 'Email'} to {c.to}{c.channel === 'email' && v.email_held ? ' (our emails are delayed right now)' : ''}</span></label>)}
            </fieldset>
            {!v.channels.some((c) => c.channel === 'sms') && <p className="small muted" data-testid="esign-no-mobile">No mobile number on file: the code goes by email.</p>}
            <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', alignItems: 'end' }}>
              <button className="btn btn--ghost" type="button" disabled={busy} onClick={() => run(() => esignSendCode(ctx, v.id, channel))} data-testid="esign-send">{v.code_sent_to ? 'Send a new code' : 'Send the code'}</button>
              {v.code_sent_to && <>
                <label className="field" style={{ margin: 0 }}><span className="label">Code sent to {v.code_sent_to}</span>
                  <input className="input es-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} data-testid="esign-code" /></label>
                <><button className="btn btn--primary" type="button" disabled={busy || code.length !== 6} onClick={() => run(() => esignCheckCode(ctx, v.id, code)).then((d) => { if (d) restore(d as EsignView); })} data-testid="esign-confirm" aria-describedby="why-esignflow-139">Confirm</button><WhyDisabled id="why-esignflow-139" why={((code.length !== 6)) ? 'Enter the 6-digit code first' : null} /></>
              </>}
            </div>
            {devCode && <p className="xs muted" data-testid="esign-dev-code">Test code (local only): {devCode}</p>}
            {canFix && (!fixing ? <p className="small"><button type="button" className="link" onClick={() => setFixing(true)} data-testid="esign-fix-phone">{v.channels.some((c) => c.channel === 'sms') ? 'Wrong phone number? Change it' : 'Add a mobile number'}</button></p>
              : <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', alignItems: 'end' }}>
                <label className="field" style={{ margin: 0 }}><span className="label">The right mobile number</span>
                  <input className="input" type="tel" inputMode="tel" autoComplete="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} data-testid="esign-new-phone" /></label>
                <><button className="btn btn--ghost" type="button" disabled={busy || newPhone.replace(/\D/g, '').length < 10}
                  onClick={() => run(() => esignSetMobile(ctx, v.id, newPhone)).then((d) => { if (d) { setFixing(false); setNewPhone(''); setCode(''); setChannel('sms'); } })} data-testid="esign-save-phone" aria-describedby="why-esignflow-147">Save the number</button><WhyDisabled id="why-esignflow-147" why={((newPhone.replace(/\D/g, '').length < 10)) ? 'Enter a 10-digit mobile number first' : null} /></>
                <button className="btn btn--ghost" type="button" onClick={() => setFixing(false)}>Cancel</button></div>)}
          </>}
        </>}
      </section>}
      {v.licence && <p className="xs muted" data-testid="esign-licence">Licence on file: {[v.licence.licence_front && 'front', v.licence.licence_back && 'back', v.licence.selfie && 'selfie'].filter(Boolean).join(', ') || 'none yet'}{v.licence.verified ? ', verified' : ''}.</p>}

      {codeOk && <section className="es-step" data-state={v.viewed ? 'done' : 'open'} aria-labelledby="es-2">
        <h3 className="d4" id="es-2">{n0 + 1}. Read</h3>
        <label className="check"><input type="checkbox" checked={v.viewed} disabled={v.viewed || busy} onChange={() => run(() => esignStep(ctx, v.id, { kind: 'viewed' }))} data-testid="esign-viewed" />
          <span>I have read {docsLabel}.</span></label>
      </section>}

      {codeOk && v.viewed && want.length > 0 && <section className="es-step" data-state={initialsDone ? 'done' : 'open'} aria-labelledby="es-3">
        <div className="es-step__head"><h3 className="d4" id="es-3">{n0 + 2}. Initial the key terms</h3><span className="small muted">{v.initials.filter((c) => want.some((t) => t.code === c)).length} of {want.length}</span></div>
        {saved?.saved_initials && !initialsDone && <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', alignItems: 'center' }}>
          <button className="btn btn--primary btn--sm" type="button" disabled={busy} onClick={() => void run(() => esignUseSaved(ctx, v.id, 'initials'))} data-testid="esign-saved-initials">
            Initial all with your saved initials{saved.initials ? ` (${saved.initials})` : ''}</button>
          <span className="small muted">Read each term below first. Or initial each one yourself.</span></div>}
        {want.map((t) => <div key={t.code} className="es-term" data-testid={`esign-term-${t.code}`}>
          <p className="small"><b>{t.title}.</b> {t.text}</p>
          {v.initials.includes(t.code) ? <div className="row" style={{ gap: 'var(--s-2)', alignItems: 'center' }}><p className="fd-line is-ok" style={{ margin: 0 }}><span aria-hidden="true">✓</span> Initialled</p>
              <button className="btn btn--quiet btn--sm" type="button" disabled={busy} onClick={() => void clearInitials(t.code)} aria-label={`Clear your initials for ${t.title} and initial again`} data-testid={`esign-clear-initials-${t.code}`}>Clear</button></div>
            : myInitials && !drawOwn[t.code] ? <div className="stack" style={{ gap: 'var(--s-1)' }}>
                <button className="sigpad__box sigpad--small es-reuse" type="button" disabled={busy} onClick={() => void saveInitials(t.code, { png: myInitials })}
                  aria-label={`Initial ${t.title} with the same initials`} data-testid={`esign-reuse-initials-${t.code}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={myInitials} alt="" style={{ display: 'block', height: 72, maxWidth: '100%' }} /><span className="sigpad__hint">Tap to initial here</span></button>
                <div><button className="link small" type="button" onClick={() => setDrawOwn((x) => ({ ...x, [t.code]: true }))} data-testid={`esign-draw-initials-${t.code}`}>Draw different initials</button></div></div>
            : <div className="stack" style={{ gap: 'var(--s-1)' }}>
                <SignaturePad id={`es-in-${t.code}`} small minPoints={4} testId={`initials-${t.code}`} label={`Initials box for ${t.title}: draw your initials`}
                  onChange={(png) => setDrafts((x) => ({ ...x, [t.code]: png }))} />
                <div><><button className="btn btn--ghost btn--sm" type="button" disabled={busy || !drafts[t.code]} onClick={() => { const png = drafts[t.code]; if (png) void saveInitials(t.code, { png }); }}
                  data-testid={`esign-save-initials-${t.code}`} aria-describedby="why-esignflow-178">Save initials</button><WhyDisabled id="why-esignflow-178" why={((!drafts[t.code])) ? 'Draw your initials first' : null} /></></div></div>}
        </div>)}
      </section>}

      {codeOk && v.viewed && initialsDone && <section className="es-step" data-state={consentsDone ? 'done' : 'open'} aria-labelledby="es-4">
        <h3 className="d4" id="es-4">{n0 + (want.length > 0 ? 3 : 2)}. Consent</h3>
        {v.required_consents.map((c) => <label key={c} className="check"><input type="checkbox" checked={v.consents.includes(c)} disabled={v.consents.includes(c) || busy}
          onChange={() => run(() => esignStep(ctx, v.id, { kind: 'consent', code: c as ConsentCode }))} data-testid={`esign-consent-${c}`} /><span>{consentText[c] ?? c}</span></label>)}
      </section>}

      {codeOk && v.viewed && initialsDone && consentsDone && <section className="es-step" data-state={v.signature ? 'done' : 'open'} aria-labelledby="es-5">
        <div className="es-step__head"><h3 className="d4" id="es-5">{n0 + (want.length > 0 ? 4 : 3)}. Sign</h3></div>
        <label className="field"><span className="label">Your full name, as on your ID</span>
          <input className="input" id="es-full-name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} onBlur={saveName} data-testid="esign-full-name" data-signer={v.signer_name} /></label>
        {nameSaved && <p className="xs muted" data-testid="esign-name-saved">Name saved.</p>}
        <>
            {saved?.saved_signature && !(keptSig && sigPath) && <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', alignItems: 'center', marginBottom: 'var(--s-2)' }}>
              <><button className={`btn btn--sm ${usedSaved ? 'btn--ghost' : 'btn--primary'}`} type="button" disabled={busy || usedSaved} onClick={useSavedSignature} data-testid="esign-saved-signature" aria-describedby="why-esignflow-196">
                {usedSaved ? 'Your saved signature is in' : 'Sign with your saved signature'}</button><WhyDisabled id="why-esignflow-196" why={((usedSaved)) ? 'Your saved signature is already used' : null} /></>
              <span className="small muted">{usedSaved ? 'Press the button below to finish. To change it, draw a new one in the box.' : 'The one you used last time. Or draw a new one below.'}</span></div>}
            {mySig && !sigPath && !sigBusy && !sigFailed && <button className="btn btn--primary btn--sm" type="button" disabled={busy} onClick={() => saveSignature(mySig, ++sigSeq.current)} data-testid="esign-reuse-signature">
              Tap to sign with the signature you drew</button>}
            {keptSig && sigPath ? <div className="stack" style={{ gap: 'var(--s-1)' }} data-testid="esign-kept-signature">
                <div className="sigpad__box is-signed">{/* eslint-disable-next-line @next/next/no-img-element */}
                  <img id="es-sig" src={keptSig} alt="The signature you drew" style={{ display: 'block', height: '100%', maxWidth: '100%', margin: '0 auto', objectFit: 'contain' }} /></div>
                <p className="small muted">Your signature is saved. <button type="button" className="link" onClick={() => { setKeptSig(null); setSigPath(null); }} data-testid="esign-kept-redraw">Draw it again</button></p>
              </div>
              : <SignaturePad key={padKey} id="es-sig" onChange={drew} />}
            {sigBusy && <p className="alert" role="status" data-testid="esign-sig-saving"><span>Saving your signature.</span></p>}
            {sigFailed && !sigBusy && <button className="btn btn--primary btn--sm" type="button" id="es-sig-retry" onClick={() => saveSignature(sigFailed, ++sigSeq.current)} data-testid="esign-sig-retry">Save my signature again</button>}
          </>
        {nameDiffers && <p className="small muted" data-testid="esign-name-differs">This is not quite the name on your booking ({v.signer_name}). You can still sign: we check it and may ask you to confirm.</p>}
      </section>}
      {err && <p className="alert alert--error" role="alert" data-testid="esign-error"><span>{err}</span></p>}
      <p /* density-allow: e-signature consent the signer must read */ className="xs muted">Your electronic signature and initials are binding. We record the time, IP address and device of each step, and the place (from your device if you allow it, otherwise from your internet address), in a certificate attached to your signed copy. Your drawn signature is compared with the signature on your ID.</p>
    </div>
  );
}
