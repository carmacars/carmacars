'use client';
import { submitVehicleLead } from '@/server/actions/leads';
import { vehicleLeadSchema } from '@/features/forms/schemas';
import { describedBy, Field } from '@/features/forms/Field';
import { Turnstile } from '@/features/forms/Turnstile';
import { useForm } from '@/features/forms/useForm';
import { LEAD_BUTTON as BUTTON, LEAD_LABELS as L, LEAD_SENT, leadMoney, leadTimeline, type LeadKind as Kind } from './lead-words';

// The vehicle pages' lead forms (migration 0097): "Find me this car" on a for-sale page, a financing or leasing
// question, a detailing or body shop request. Each is a lead for Sales (Leads, with a To do line).
// auto_service (0123): mechanical work we arrange with a trusted shop, never do ourselves; no marketing consent asked
export function LeadForm({ kind, vehicle, service, place, disclaimer }: { kind: Kind; vehicle: string; service?: string; place?: string; disclaimer?: string }) {
  const { state, run, pending, errors: e, clear } = useForm(vehicleLeadSchema, submitVehicleLead);
  const id = (x: string) => `vl-${x}`;
  if (state?.ok) return <div className="stack" tabIndex={-1} ref={(el) => el?.focus()} data-testid="lead-sent"><p className="d4">{LEAD_SENT.title}</p><p className="small muted">{LEAD_SENT.body}</p></div>;
  const money = leadMoney(kind);
  return (
    <form className="stack" onSubmit={run} noValidate aria-label={BUTTON[kind]} data-testid="lead-form">
      {state && !state.ok && state.code !== 'invalid' && <p className="alert alert--error" role="alert"><span>{state.message}</span></p>}
      <input type="hidden" name="kind" value={kind} /><input type="hidden" name="vehicle" value={vehicle} />
      {service && <input type="hidden" name="service" value={service} />}{place && <input type="hidden" name="place" value={place} />}
      <Field float id={id('name')} label={L.name} error={e.name}><input className="input" placeholder=" " id={id('name')} name="name" autoComplete="name" aria-invalid={!!e.name || undefined} aria-describedby={describedBy(id('name'), e.name)} onInput={() => clear('name')} /></Field>
      <div className="field-row">
        <Field float id={id('email')} label={L.email} error={e.email}><input className="input" placeholder=" " id={id('email')} name="email" type="email" autoComplete="email" aria-invalid={!!e.email || undefined} aria-describedby={describedBy(id('email'), e.email)} onInput={() => clear('email')} /></Field>
        <Field float id={id('phone')} label={L.phone} optional error={e.phone}><input className="input" placeholder=" " id={id('phone')} name="phone" type="tel" autoComplete="tel" aria-invalid={!!e.phone || undefined} aria-describedby={describedBy(id('phone'), e.phone)} /></Field>
      </div>
      <div className="field-row">
        {money ? <Field float id={id('budget')} label={L.budget} optional error={e.budget}><input className="input" placeholder=" " id={id('budget')} name="budget" inputMode="numeric" /></Field>
          : <Field float id={id('note')} label={L.note} optional error={e.note}><input className="input" placeholder=" " id={id('note')} name="note" /></Field>}
        <div className="field"><label className="label" htmlFor={id('when')}>{money ? L.whenBuy : L.when}</label>
          <select className="select" id={id('when')} name="timeline" defaultValue={money ? 'month' : 'week'}>
            {leadTimeline(money).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></div>
      </div>
      {disclaimer && <p className="small muted" data-testid="lead-disclaimer">{disclaimer}</p>}
      <Turnstile action={`lead-${kind}`} />
      <button className="btn btn--primary" type="submit" disabled={pending}>{pending ? 'Sending' : BUTTON[kind]}</button>
    </form>
  );
}
