'use client';
import { useState } from 'react';
import { savePartnerBank } from '@/server/actions/partner-bank';
import type { PartnerBankInput } from '@/features/referral/partner-bank';

// REQ-793: the partner's bank account for commission payouts, on their own page. The account number is never shown again
// (last 4 digits only); we confirm a new account by phone before the first transfer.
export interface PartnerBankView { current: { last4: string; holder: string } | null; pending: { last4: string } | null }

export function PartnerBank({ id, k, view }: { id: string; k: string; view: PartnerBankView }) {
  const [pending, setPending] = useState(view.pending?.last4 ?? null);
  const [open, setOpen] = useState(!view.current && !view.pending);
  const [f, setF] = useState<PartnerBankInput>({ holder: '', institution_no: '', transit_no: '', account_no: '' });
  const [fe, setFe] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null); setFe({});
    const r = await savePartnerBank(id, k, f);
    setBusy(false);
    if (!r.ok) { setErr(r.message); setFe(r.fieldErrors ?? {}); return; }
    setPending(r.data.last4); setOpen(false); setF({ holder: '', institution_no: '', transit_no: '', account_no: '' });
  };
  const input = (n: keyof PartnerBankInput, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label className="label" htmlFor={`pb-${n}`}>{label}</label>
      <input className="input" id={`pb-${n}`} value={f[n]} onChange={(e) => setF((x) => ({ ...x, [n]: e.target.value }))} aria-invalid={!!fe[n]} {...extra} data-testid={`pb-${n}`} />
      {fe[n] && <span className="error">{fe[n]}</span>}</div>
  );
  return (
    <section className="stack" aria-labelledby="pb-t" data-testid="partner-bank">
      <h2 className="d4" id="pb-t">Where we pay you</h2>
      {view.current && <p className="small" data-testid="pb-current">Bank account ending {view.current.last4}, in the name of {view.current.holder}. Your commissions are paid to it by bank transfer.</p>}
      {pending && <p className="small" data-testid="pb-pending">Bank account ending {pending} received. We will call you to confirm it before the first payment.</p>}
      {!view.current && !pending && <p className="small">Add a Canadian bank account and your approved commissions are paid to it by bank transfer.</p>}
      {!open ? <p><button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(true)} data-testid="pb-change">Change my bank account</button></p> : (
        <form className="stack" noValidate onSubmit={save} aria-label="Bank account">
          {input('holder', 'Name on the account', { autoComplete: 'name' })}
          {input('institution_no', 'Institution number (3 digits)', { inputMode: 'numeric', maxLength: 3 })}
          {input('transit_no', 'Transit number (5 digits)', { inputMode: 'numeric', maxLength: 5 })}
          {input('account_no', 'Account number', { inputMode: 'numeric', autoComplete: 'off' })}
          {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
          <p><button type="submit" className="btn btn--primary" disabled={busy} data-testid="pb-save">{busy ? 'Saving' : 'Save my bank account'}</button></p>
          <p className="small muted">Only the last 4 digits are shown again. We never ask for bank details by email or text.</p>
        </form>)}
    </section>
  );
}
