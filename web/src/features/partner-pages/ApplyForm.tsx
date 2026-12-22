'use client';
import { useState } from 'react';
import Link from '@/components/Link';
import { submitPartnerSignup } from '@/server/actions/partner-signup';
import { rentalPartnerSignupSchema } from '@/features/forms/schemas';
import { describedBy, Field } from '@/features/forms/Field';
import { Turnstile } from '@/features/forms/Turnstile';
import { useForm } from '@/features/forms/useForm';
import { CA_REGIONS, SYSTEMS, US_REGIONS } from './regions';

// REQ-825 (6190): the partner application of a rental company. A few fields, no payment, no account.
export function PartnerPagesApplyForm({ country = 'CA', region = '', city = '', from = '' }: { country?: 'CA' | 'US'; region?: string; city?: string; from?: string }) {
  const { state, run, pending, errors: e, clear } = useForm(rentalPartnerSignupSchema, submitPartnerSignup);
  const [c, setC] = useState<'CA' | 'US'>(country);
  if (state?.ok) {
    return (
      <div className="stack" tabIndex={-1} ref={(el) => el?.focus()} data-testid="partner-signup-sent">
        <h2 className="d3">Application sent.</h2>
        <p>A person reads every application and replies by email. Sending it commits you to nothing.</p>
        <p><Link className="btn" href="/partners/rental-companies">Back to the partner program</Link></p>
      </div>
    );
  }
  const input = (name: string, label: string, o: { opt?: boolean; type?: string; auto?: string; def?: string; hint?: string } = {}) => (
    <Field float id={`ps-${name}`} label={label} optional={o.opt} error={e[name]} hint={o.hint}>
      <input className="input" placeholder=" " id={`ps-${name}`} name={name} type={o.type ?? 'text'} autoComplete={o.auto} defaultValue={o.def} inputMode={o.type === 'number' ? 'numeric' : undefined}
        aria-invalid={!!e[name] || undefined} aria-describedby={describedBy(`ps-${name}`, e[name], !!o.hint)} onInput={() => clear(name)} />
    </Field>
  );
  const regions = c === 'CA' ? CA_REGIONS : US_REGIONS;
  return (
    <form className="stack-lg" onSubmit={run} noValidate aria-labelledby="ps-h" data-testid="partner-signup-form">
      <h2 className="d3" id="ps-h">Apply to be a partner</h2>
      {state && !state.ok && state.code !== 'invalid' && <p className="alert alert--error" role="alert"><span>{state.message}</span></p>}
      <input type="hidden" name="source_path" value={from} />
      {input('company', 'Company name', { auto: 'organization' })}
      <div className="field-row">{input('contact_name', 'Your name', { auto: 'name' })}{input('email', 'Email', { type: 'email', auto: 'email' })}</div>
      <div className="field-row">{input('phone', 'Phone', { opt: true, type: 'tel', auto: 'tel' })}{input('website', 'Website', { opt: true, hint: 'Start with https://' })}</div>
      <div className="field-row">
        <div className="field"><label className="label" htmlFor="ps-country">Country</label>
          <select className="select" id="ps-country" name="country" value={c} onChange={(ev) => setC(ev.target.value === 'US' ? 'US' : 'CA')}><option value="CA">Canada</option><option value="US">United States</option></select></div>
        <Field id="ps-region" label={c === 'CA' ? 'Province' : 'State'} error={e.region}>
          <select className="select" id="ps-region" name="region" defaultValue={region} key={c} aria-invalid={!!e.region || undefined} aria-describedby={describedBy('ps-region', e.region)} onChange={() => clear('region')}>
            <option value="">Choose</option>{regions.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        </Field>
      </div>
      <div className="field-row">{input('city', 'City your cars are based in', { def: city })}{input('fleet_size', 'How many cars', { type: 'number' })}</div>
      <div className="field"><label className="label" htmlFor="ps-systems">How do you manage your fleet?</label>
        <select className="select" id="ps-systems" name="systems" defaultValue="none">{SYSTEMS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
      <div className="field"><label className="label" htmlFor="ps-wants">What are you looking for?</label>
        <select className="select" id="ps-wants" name="wants" defaultValue="both"><option value="both">Listing and rental requests</option><option value="listing">Listing my cars</option><option value="leads">Rental requests</option></select></div>
      <Field float id="ps-message" label="Anything else" optional error={e.message}>
        <textarea className="textarea" placeholder=" " id="ps-message" name="message" aria-invalid={!!e.message || undefined} aria-describedby={describedBy('ps-message', e.message)} onInput={() => clear('message')} />
      </Field>
      <p className="small muted">No listing fee. CarmaCars keeps a commission of each rental it books. No number of leads or rentals is promised.</p>
      <Turnstile action="partner_signup" />
      <button className="btn btn--primary btn--lg" type="submit" disabled={pending}>{pending ? 'Sending' : 'Send my application'}</button>
    </form>
  );
}
