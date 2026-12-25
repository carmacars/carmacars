'use client';
import { MAX_SIGNERS, type SignerInput } from './model';

// REQ-1339: the signers of a PDF, each with a full name, an email and their role. No account is needed: each gets a link.
export function SignersFields({ list, onChange }: { list: SignerInput[]; onChange: (l: SignerInput[]) => void }) {
  const set = (i: number, p: Partial<SignerInput>) => onChange(list.map((s, n) => (n === i ? { ...s, ...p } : s)));
  return (
    <fieldset className="stack" style={{ minWidth: 0 }} data-testid="pdf-sign-signers"><legend className="label">Who signs it</legend>
      {list.map((s, i) => (
        <div key={i} className="stack" style={{ gap: 'var(--s-2)', borderTop: i ? '1px solid var(--grey-200)' : undefined, paddingTop: i ? 'var(--s-3)' : undefined }} data-testid="pdf-sign-signer">
          <div style={{ display: 'grid', gap: 'var(--s-2)', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))' }}>
            <label className="field"><span className="label">Full name</span><input className="input" value={s.name} maxLength={80} autoComplete="off" onChange={(e) => set(i, { name: e.target.value })} data-testid="pdf-sign-name" /></label>
            <label className="field"><span className="label">Email</span><input className="input" type="email" value={s.email} maxLength={200} autoComplete="off" onChange={(e) => set(i, { email: e.target.value })} data-testid="pdf-sign-email" /></label>
            <label className="field"><span className="label">Role</span><input className="input" value={s.role_label} maxLength={60} placeholder="For example: Director" onChange={(e) => set(i, { role_label: e.target.value })} data-testid="pdf-sign-role" /></label>
          </div>
          {list.length > 1 && <p><button type="button" className="btn btn--ghost btn--sm" onClick={() => onChange(list.filter((_, n) => n !== i))}>Remove this signer</button></p>}
        </div>))}
      {list.length < MAX_SIGNERS && <p><button type="button" className="btn btn--ghost btn--sm" onClick={() => onChange([...list, { name: '', email: '', role_label: '', from: null }])} data-testid="pdf-sign-add-signer">Add a signer</button></p>}
    </fieldset>
  );
}
