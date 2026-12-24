'use client';
import { useId } from 'react';
import { CATS, VISIBILITY, type OwnerChoiceValue, type OwnerDefaults } from './owner-choice';
export { ownerChoiceInitial, ownerChoicePayload, VISIBILITY, type OwnerDefaults, type OwnerChoiceValue } from './owner-choice';
export function OwnerChoice({ d, value, onChange, withDeductions = false, testPrefix }: { d: OwnerDefaults | null | undefined; value: OwnerChoiceValue; onChange: (v: OwnerChoiceValue) => void; withDeductions?: boolean; testPrefix: string }) {
  const id = useId();
  if (!d || (!d.may && !(withDeductions && d.may_deduct))) return null;
  const set = <K extends keyof OwnerChoiceValue>(k: K, x: OwnerChoiceValue[K]) => onChange({ ...value, [k]: x });
  return (
    <div className="stack" data-testid={`${testPrefix}-owner`}>
      {d.may && <div className="adm-fields">
        <div className="field adm-field"><label className="label" htmlFor={`${id}-vis`}>What the owner sees</label>
          <select className="select" id={`${id}-vis`} value={value.visibility} onChange={(e) => set('visibility', e.target.value)} data-testid={`${testPrefix}-owner-visibility`}>
            {VISIBILITY.map(([k, l]) => <option key={k} value={k}>{l}{k === d.visibility ? ' (the default)' : ''}</option>)}</select>
          {/* density-allow: owner money rule staff must see before acting */}
          <p className="hint">A hidden booking shows to the owner as Booked, with its dates, and the owner&apos;s statement includes it. An insurance replacement hidden from the owner, and any booking that does not block the calendar, is not part of the owner&apos;s revenue: it stays off their statements and payouts.</p></div>
        {value.visibility !== 'shown' && <div className="field adm-field"><label className="label" htmlFor={`${id}-why`}>Reason (optional, kept in the history)</label>
          <input className="input" id={`${id}-why`} value={value.reason} onChange={(e) => set('reason', e.target.value)} data-testid={`${testPrefix}-owner-reason`} /></div>}
      </div>}
      {withDeductions && d.may_deduct && <details data-testid={`${testPrefix}-owner-deductions`}><summary className="link small">Owner deductions on this booking (optional)</summary>
        <p className="hint">Shown to the owner, itemized with the reason, on their statement and in their portal.</p>
        <div className="adm-fields">
          <div className="field adm-field"><label className="label" htmlFor={`${id}-cat`}>Booking expense</label>
            <select className="select" id={`${id}-cat`} value={value.exp_category} onChange={(e) => set('exp_category', e.target.value)}>{CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="field adm-field"><label className="label" htmlFor={`${id}-amt`}>Amount ($)</label>
            <input className="input" id={`${id}-amt`} inputMode="decimal" value={value.exp_amount} onChange={(e) => set('exp_amount', e.target.value)} data-testid={`${testPrefix}-owner-expense-amount`} /></div>
          <div className="field adm-field adm-field--wide"><label className="label" htmlFor={`${id}-er`}>Reason the owner reads</label>
            <input className="input" id={`${id}-er`} value={value.exp_reason} onChange={(e) => set('exp_reason', e.target.value)} data-testid={`${testPrefix}-owner-expense-reason`} /></div>
          <div className="field adm-field"><label className="label" htmlFor={`${id}-rc`}>Receipt (number or link, optional)</label>
            <input className="input" id={`${id}-rc`} value={value.exp_receipt} onChange={(e) => set('exp_receipt', e.target.value)} /></div>
          <div className="field adm-field"><label className="label" htmlFor={`${id}-sh`}>Revenue Share for this booking (%; empty: the car&apos;s terms)</label>
            <input className="input" id={`${id}-sh`} inputMode="decimal" value={value.share} onChange={(e) => set('share', e.target.value)} /></div>
          {value.share.trim() && <div className="field adm-field adm-field--wide"><label className="label" htmlFor={`${id}-sr`}>Why (the owner reads it)</label>
            <input className="input" id={`${id}-sr`} value={value.share_reason} onChange={(e) => set('share_reason', e.target.value)} /></div>}
          {value.share.trim() && d.may_override && <label className="check" htmlFor={`${id}-ab`}><input type="checkbox" role="switch" className="switch" id={`${id}-ab`} checked={value.above} onChange={(e) => set('above', e.target.checked)} /> <span>Above the car&apos;s signed terms (an Admin only)</span></label>}
        </div></details>}
    </div>
  );
}
