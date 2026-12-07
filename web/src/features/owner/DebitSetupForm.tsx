'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { setUpDebit } from '@/server/actions/owner';
import { MandateBlock } from './MandateBlock';
import type { DebitTerms } from './types';

// Banking > Set up pre-authorized debit (REQ-792): the owner gives a Canadian bank account and accepts the pre-authorized debit
// agreement. The numbers go to Airwallex once, through the server, and are not kept. Airwallex confirms the account with two small
// deposits and emails the owner a copy of the agreement; the debit starts once it is confirmed.
export function DebitSetupForm({ ownerType, terms, replace, holderName = '' }: { ownerType: 'individual' | 'corporation'; terms: DebitTerms; replace: boolean; holderName?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [bank, setBank] = useState({ holder: holderName, institution: '', transit: '', account: '' });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const kind = ownerType === 'corporation' ? 'business' : 'personal';

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agree) { setMsg({ kind: 'error', text: 'Tick the box to accept the pre-authorized debit agreement.' }); return; }
    setBusy(true); setMsg(null);
    const r = await setUpDebit({ ...bank, institution: bank.institution.trim(), transit: bank.transit.trim(), account: bank.account.replace(/\s/g, '') });
    setBusy(false);
    if (!r.ok) { setMsg({ kind: 'error', text: r.message }); return; }
    setMsg({ kind: 'ok', text: r.data.message });
    setBank({ holder: holderName, institution: '', transit: '', account: '' }); setAgree(false); setOpen(false); router.refresh();
  };

  if (!open) return (
    <>
      {msg && <p className={`alert ${msg.kind === 'ok' ? 'alert--ok' : 'alert--error'}`} role="status"><span>{msg.text}</span></p>}
      <button type="button" className={`btn ${replace ? 'btn--ghost' : 'btn--primary'}`} onClick={() => { setOpen(true); setMsg(null); }} data-testid="debit-setup-open">
        {replace ? 'Use another bank account' : 'Set up pre-authorized debit'}
      </button>
    </>
  );
  const field = (k: keyof typeof bank, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label className="label" htmlFor={`ds-${k}`}>{label}</label>
      <input className="input" id={`ds-${k}`} value={bank[k]} onChange={(e) => setBank({ ...bank, [k]: e.target.value })} {...props} /></div>
  );
  return (
    <form className="stack" onSubmit={go} aria-label="Set up pre-authorized debit" aria-busy={busy} data-testid="debit-setup-form">
      <p className="small">Your bank details go to Airwallex, our payment processor, to confirm your account with two small deposits (1 to 3 business days). We do not keep them.</p>
      {field('holder', 'Name on the bank account', { autoComplete: 'name' })}
      <div className="field-row">{field('institution', 'Institution number', { inputMode: 'numeric', maxLength: 3 })}{field('transit', 'Transit number', { inputMode: 'numeric', maxLength: 5 })}</div>
      {field('account', 'Account number', { inputMode: 'numeric', autoComplete: 'off', maxLength: 16 })}
      <MandateBlock kind={kind} terms={terms} id="ds-mandate-h" />
      <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} data-testid="debit-setup-agree" /><span>I accept the pre-authorized debit agreement above.</span></label>
      {msg && <p className={`alert ${msg.kind === 'ok' ? 'alert--ok' : 'alert--error'}`} role="alert"><span>{msg.text}</span></p>}
      <div className="row"><button className="btn btn--primary" type="submit" disabled={busy} data-testid="debit-setup-submit">{busy ? 'Sending' : 'Save the bank account'}</button>
        <button className="btn btn--ghost" type="button" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}
