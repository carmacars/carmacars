'use client';
import { useState } from 'react';
import { savePartnerContact, type PartnerContactView } from '@/server/actions/partner-contact';
import { PARTNER_CONTACT_WORDS as W, type PartnerContactInput } from '@/features/referral/partner-bank';
import { formatPhone } from '@/features/auth/phone';

// REQ-473 (7021): the partner's contact name, mobile and email, on their own page. A new email is used once its link is pressed.
export function PartnerContact({ id, k, view, confirmed }: { id: string; k: string; view: PartnerContactView; confirmed?: boolean }) {
  const [v, setV] = useState(view);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<PartnerContactInput>({ contact_name: view.contact_name ?? '', phone: view.phone ? formatPhone(view.phone) : '', email: view.email ?? '' });
  const [fe, setFe] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null); setFe({});
    const r = await savePartnerContact(id, k, f);
    setBusy(false);
    if (!r.ok) { setErr(r.message); setFe(r.fieldErrors ?? {}); return; }
    setV(r.data); setOpen(false);
  };
  const input = (n: keyof PartnerContactInput, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label className="label" htmlFor={`pc-${n}`}>{W.label[n]}</label>
      <input className="input" id={`pc-${n}`} value={f[n]} onChange={(e) => setF((x) => ({ ...x, [n]: e.target.value }))} aria-invalid={!!fe[n]} {...extra} data-testid={`pc-${n}`} />
      {fe[n] && <span className="error">{fe[n]}</span>}</div>
  );
  return (
    <section className="stack" aria-labelledby="pc-t" data-testid="partner-contact">
      <h2 className="d4" id="pc-t">{W.title}</h2>
      {confirmed && <p className="alert alert--ok small" role="status"><span>{W.confirmed}</span></p>}
      <p className="small" data-testid="pc-current">{[v.contact_name, v.phone ? formatPhone(v.phone) : null, v.email].filter(Boolean).join(' · ')}</p>
      {v.pending_email && <p className="small" data-testid="pc-pending">{W.pending(v.pending_email)}</p>}
      {!open ? <p><button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(true)} data-testid="pc-change">{W.change}</button></p> : (
        <form className="stack" noValidate onSubmit={save} aria-label={W.title}>
          {input('contact_name', { autoComplete: 'name' })}
          {input('phone', { type: 'tel', autoComplete: 'tel', inputMode: 'tel' })}
          {input('email', { type: 'email', autoComplete: 'email' })}
          {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
          <p><button type="submit" className="btn btn--primary" disabled={busy} data-testid="pc-save">{busy ? W.saving : W.save}</button></p>
        </form>)}
    </section>
  );
}
