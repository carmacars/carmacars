'use client';
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { WhyDisabled } from '@/components/WhyDisabled';
import { useRouter } from 'next/navigation';
import { PackageSignForm } from '@/features/signing/PackageSignForm';
import { companyDocumentCheckCode, companyDocumentFill, companyDocumentFields, companyDocumentRetry, companyDocumentSendCode, companyDocumentSign } from '@/server/actions/company-documents';
import { fieldLabel, itemOwner } from '@/features/company-documents/model';

// Admin > Company documents > one document (r50, migration 5060): the fill-ins (until the first signature), and signing.

/** The fill-ins of a version: complete, it is rendered and sent to the signers. */
export function CompanyDocFields({ document, version, keys, values, sent }: { document: string; version: string; keys: string[]; values: Record<string, string>; sent: boolean }) {
  const router = useRouter();
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(keys.map((k) => [k, values[k] ?? ''])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, run] = useTransition();
  const missing = keys.filter((k) => !v[k]?.trim());
  const save = () => run(async () => {
    setMsg(null);
    const r = await companyDocumentFields(document, version, v);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.sent ? 'Saved and sent: each signer is asked to sign.' : `Saved. Still to fill in: ${r.data.missing.map(fieldLabel).join(', ')}.` });
    router.refresh();
  });
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }} data-testid="cdoc-fields">
      {sent && <p className="small muted">Already sent for signing. Saving a change withdraws the requests and sends the new text to everyone again.</p>}
      <div className="adm-grid adm-grid--2">{keys.map((k) => (
        <label key={k} className="field"><span className="label">{fieldLabel(k)}</span>
          <input className="input" value={v[k] ?? ''} maxLength={2000} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} data-testid={`cdoc-field-${k}`} /></label>))}</div>
      <p className="adm-actions"><button type="submit" className="btn btn--primary btn--sm" disabled={pending} aria-busy={pending || undefined} data-testid="cdoc-fields-save">
        {pending ? 'Saving' : missing.length ? 'Save the fill-ins' : 'Save and send for signing'}</button></p>
      {msg && <p className={msg.ok ? 'small' : 'error'} role={msg.ok ? 'status' : 'alert'} data-testid="cdoc-fields-msg">{msg.text}</p>}
    </form>
  );
}

/** Send again, or file the signed copy again, when that step failed. */
export function CompanyDocRetry({ document, version, what, label }: { document: string; version: string; what: 'send' | 'signed_copy'; label: string }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [pending, run] = useTransition();
  return (<span className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}>
    <button type="button" className="btn btn--ghost btn--sm" disabled={pending} aria-busy={pending || undefined} data-testid={`cdoc-retry-${what}`}
      onClick={() => run(async () => { setErr(null); const r = await companyDocumentRetry(document, version, what); if (!r.ok) setErr(r.message); else router.refresh(); })}>{pending ? 'Working' : label}</button>
    {err && <span className="error small" role="alert">{err}</span>}</span>);
}

/** The document in a box read to the end, the tick, then the platform's signing steps. */
export function CompanyDocSign({ document, version, request, sha, title, signerName, role, cosign, children }: {
  document: string; version: string; request: string; sha: string; title: string; signerName: string; role: string; cosign?: boolean; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState(false);
  const [ack, setAck] = useState(false);
  const [email, setEmail] = useState('');
  const [codeFor, setCodeFor] = useState<string | null>(null);   // the address a code was sent to
  const [code, setCode] = useState('');
  const [confirmed, setConfirmed] = useState<string | null>(null);   // the address whose code was confirmed
  const [cmsg, setCmsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, run] = useTransition();
  const mailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const emailOk = !cosign || (confirmed !== null && confirmed === email.trim().toLowerCase());
  const sendCode = () => run(async () => {
    setCmsg(null); setConfirmed(null);
    const r = await companyDocumentSendCode(request, email.trim());
    if (!r.ok) { setCmsg({ ok: false, text: r.message }); return; }
    setCodeFor(r.data.email); setCode('');
    setCmsg({ ok: true, text: `We sent a six-digit code to ${r.data.email}. It works for ${r.data.minutes} minutes.` });
  });
  const checkCode = () => run(async () => {
    setCmsg(null);
    const r = await companyDocumentCheckCode(request, codeFor ?? email.trim(), code);
    if (!r.ok) { setCmsg({ ok: false, text: r.message }); return; }
    if (!r.data.verified) { setCmsg({ ok: false, text: `That code does not match.${r.data.triesLeft !== undefined ? ` ${r.data.triesLeft} tries left.` : ''}` }); return; }
    setConfirmed(codeFor); setCmsg({ ok: true, text: 'Email confirmed.' });
  });
  const onScroll = () => { const b = box.current; if (b && b.scrollTop + b.clientHeight >= b.scrollHeight - 24) setRead(true); };
  // a document short enough to show whole is read without scrolling
  useEffect(onScroll, []);
  return (
    <div className="stack-lg">
      <div ref={box} className="cdoc-read" tabIndex={0} role="region" aria-label={`${title}: read to the end`} onScroll={onScroll} data-testid="cdoc-read"
        style={{ maxHeight: '60dvh', overflowY: 'auto', padding: 'var(--s-3)', border: '1px solid var(--grey-200)', borderRadius: 'var(--ui-r-tile)' }}>
        {children}
        <p className="small muted">End of the document.</p>
      </div>
      <label className="check"><input type="checkbox" checked={ack} disabled={!read} onChange={(e) => setAck(e.target.checked)} data-testid="cdoc-ack" />
        <span>I have read it and had the chance to get legal advice.{!read && <span className="muted"> Scroll to the end of the document first.</span>}</span></label>
      {cosign && <div className="stack" data-testid="cdoc-cosign">
        <label className="field"><span className="label">Your personal email (not the shared Admin login): we send a code to it, and it is printed with your signature</span>
          <input className="input" type="email" inputMode="email" autoComplete="email" maxLength={200} value={email} onChange={(e) => { setEmail(e.target.value); setConfirmed(null); }} data-testid="cdoc-personal-email" /></label>
        <p className="adm-actions"><button type="button" className="btn btn--ghost btn--sm" disabled={!mailOk || busy} title={!mailOk ? 'Type your own email address first' : undefined} aria-busy={busy || undefined} onClick={sendCode} data-testid="cdoc-send-code">{codeFor ? 'Send a new code' : 'Send me a code'}</button></p>
        {codeFor && !emailOk && <div className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap', alignItems: 'center' }}>
          <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} data-testid="cdoc-code" />
          <button type="button" className="btn btn--primary btn--sm" aria-describedby="cdoc-why" disabled={code.length !== 6 || busy} onClick={checkCode} data-testid="cdoc-check-code">Confirm the code</button><WhyDisabled id="cdoc-why" why={code.length !== 6 && 'Type the 6-digit code from the email first.'} /></div>}
        {cmsg && <p className={cmsg.ok ? 'small' : 'error'} role={cmsg.ok ? 'status' : 'alert'} data-testid="cdoc-code-msg">{cmsg.text}</p>}
      </div>}
      {ack && emailOk && <PackageSignForm docs={[{ key: request, title }]} signerName={signerName} button={`Sign as ${role}`} testId="cdoc-sign-form"
        consent="By pressing Sign you sign this document electronically, with the same effect as signing on paper. We record the time, your IP address and device, and the document's SHA-256 with your signature."
        esign={{ kind: 'documents', role: 'staff', docs: [{ kind: 'request', ref: request, sha, title }] }}
        action={(input) => companyDocumentSign({ document, version, request, sha, acknowledged: ack, personalEmail: cosign ? email : undefined }, input)} />}
    </div>
  );
}

/** The signers fill in the blanks of the text themselves (migration 5711): each signer's own items, the shared ones by the first
 *  signer and confirmed by the others. When it is complete the document is sent for signing. */
export function CompanyDocFill({ document, version, keys, values, slots }: {
  document: string; version: string; keys: string[]; values: Record<string, string>;
  slots: Array<{ slot_id: string; place: number; name: string; role_label: string; confirmed: boolean }>;
}) {
  const router = useRouter();
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(keys.map((k) => [k, values[k] ?? ''])));
  const [msg, setMsg] = useState<{ slot: string; ok: boolean; text: string } | null>(null);
  const [pending, run] = useTransition();
  const shared = keys.filter((k) => itemOwner(k) === 0);
  const submit = (slot: { slot_id: string; place: number }, confirm: boolean) => run(async () => {
    setMsg(null);
    const mine = keys.filter((k) => (itemOwner(k) === slot.place || (itemOwner(k) === 0 && slot.place === 1)) && (v[k] ?? '').trim() !== (values[k] ?? '').trim());
    const r = await companyDocumentFill({ document, version, slot: slot.slot_id, values: Object.fromEntries(mine.map((k) => [k, v[k] ?? ''])), confirm });
    if (!r.ok) { setMsg({ slot: slot.slot_id, ok: false, text: r.message }); return; }
    const d = r.data;
    setMsg({ slot: slot.slot_id, ok: true, text: d.sent ? 'Everything is filled in and confirmed: it is sent for signing.' : d.missing.length ? `Saved. Still to fill in: ${d.missing.map(fieldLabel).join(', ')}.` : d.unconfirmed ? `Saved. Waiting for ${d.unconfirmed} signer${d.unconfirmed > 1 ? 's' : ''} to confirm the shared details.` : 'Saved.' });
    router.refresh();
  });
  return (
    <div className="stack-lg" data-testid="cdoc-fill">
      <p className="small muted">Fill in your part. Each signer fills their own details. The first signer fills the shared details and the others confirm them. When it is complete, the document is sent for signing.</p>
      {slots.map((s) => {
        const own = keys.filter((k) => itemOwner(k) === s.place);
        const first = s.place === 1;
        return (
          <section key={s.slot_id} className="stack" aria-label={`${s.name}'s part`} data-testid="cdoc-fill-slot">
            <h3 className="d4">{s.name}, {s.role_label}</h3>
            {own.length > 0 && <div className="adm-grid adm-grid--2">{own.map((k) => (
              <label key={k} className="field"><span className="label">{fieldLabel(k)}</span>
                <input className="input" value={v[k] ?? ''} maxLength={2000} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} data-testid={`cdoc-fill-${k}`} /></label>))}</div>}
            {shared.length > 0 && <>
              <p className="label">{first ? 'Shared details (you fill them, the others confirm)' : 'Shared details to confirm'}</p>
              {first
                ? <div className="adm-grid adm-grid--2">{shared.map((k) => (
                    <label key={k} className="field"><span className="label">{fieldLabel(k)}</span>
                      <input className="input" value={v[k] ?? ''} maxLength={2000} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} data-testid={`cdoc-fill-${k}`} /></label>))}</div>
                : <table className="adm-table"><tbody>{shared.map((k) => <tr key={k}><th scope="row">{fieldLabel(k)}</th><td>{values[k] || <span className="muted">Not filled in yet</span>}</td></tr>)}</tbody></table>}
            </>}
            <p className="adm-actions">
              <button type="button" className="btn btn--primary btn--sm" disabled={pending} aria-busy={pending || undefined} onClick={() => submit(s, false)} data-testid="cdoc-fill-save">{first ? 'Save my part' : own.length ? 'Save my part' : 'Save'}</button>
              {!first && shared.length > 0 && <button type="button" className="btn btn--ghost btn--sm" disabled={pending || s.confirmed || shared.some((k) => !(values[k] ?? '').trim())} title={shared.some((k) => !(values[k] ?? '').trim()) ? 'Fill in every shared blank first' : undefined} onClick={() => submit(s, true)} data-testid="cdoc-fill-confirm">{s.confirmed ? 'Confirmed' : 'Confirm the shared details'}</button>}
            </p>
            {msg?.slot === s.slot_id && <p className={msg.ok ? 'small' : 'error'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
          </section>
        );
      })}
    </div>
  );
}
