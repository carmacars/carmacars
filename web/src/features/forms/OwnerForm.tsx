'use client';
import Link from '@/components/Link';
import { useState } from 'react';
import { OWNER_FORM as W } from '@/features/site-pages/copy';
import { submitOwnerApplication } from '@/server/actions/leads';
import { AddressInput, type AddressValue } from './AddressInput';
import { describedBy, Field } from './Field';
import { ownerSchema } from './schemas';
import { Turnstile } from './Turnstile';
import { useForm } from './useForm';
import { CaptureNote, SavedAsYouType, useCapture } from '@/features/capture/useCapture';

export function OwnerForm({ ownersEmail, ownerReply }: { ownersEmail?: string; ownerReply: string }) {
  const [addr, setAddr] = useState<AddressValue>({ label: '', placeId: '' });
  const { state, run, pending, errors: e, clear } = useForm(ownerSchema, submitOwnerApplication);
  // contact capture (0090): the name, email and phone are saved as each becomes valid, even if the form is not sent
  const cap = useCapture('owner_lead');
  if (state?.ok) {
    return <div className="panel stack" tabIndex={-1} ref={(el) => el?.focus()}><p className="d3">{W.sentH}</p><p>{W.sent(ownerReply)}</p><p><Link className="btn" href="/">{W.home}</Link></p></div>;
  }
  const inp = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ className: 'input', id, name, 'aria-invalid': !!e[name] || undefined, 'aria-describedby': describedBy(id, e[name]), onInput: () => clear(name), ...extra });
  return (
    <form className="panel stack-lg" onSubmit={run} noValidate aria-labelledby="oh-apply" onBlur={(ev) => cap.onFormBlur(ev)}>
      {state && !state.ok && state.code !== 'invalid' && <p className="alert alert--error" role="alert"><span>{state.message}</span></p>}
      <div className="field-row">
        <Field id="ow-name" label={W.name} error={e.name}><input {...inp('ow-name', 'name', { autoComplete: 'name' })} /></Field>
        <Field id="ow-phone" label={W.phone} error={e.phone}><input {...inp('ow-phone', 'phone', { type: 'tel', autoComplete: 'tel' })} /></Field>
      </div>
      <Field id="ow-email" label={W.email} error={e.email}><input {...inp('ow-email', 'email', { type: 'email', autoComplete: 'email' })} /></Field>
      <Field id="ow-addr" label={W.addr} error={e.carAddress} hint={W.addrHint}>
        <AddressInput id="ow-addr" name="carAddress" value={addr} onChange={(v) => { setAddr(v); clear('carAddress'); }} invalid={!!e.carAddress} describedBy={describedBy('ow-addr', e.carAddress, true)} required />
        <input type="hidden" name="carAddressPlaceId" value={addr.placeId} />
      </Field>
      <div className="field-row field-row--3">
        <Field id="ow-year" label={W.year} error={e.year}><input {...inp('ow-year', 'year', { inputMode: 'numeric', maxLength: 4, placeholder: '2021' })} /></Field>
        <Field id="ow-make" label={W.make} error={e.make}><input {...inp('ow-make', 'make')} /></Field>
        <Field id="ow-model" label={W.model} error={e.model}><input {...inp('ow-model', 'model')} /></Field>
      </div>
      <div className="field-row">
        <Field id="ow-own" label={W.own} error={e.own}>
          <select className="select" id="ow-own" name="own" defaultValue="" aria-invalid={!!e.own || undefined} aria-describedby={describedBy('ow-own', e.own)} onChange={() => clear('own')}>
            <option value="">{W.choose}</option>{W.owns.map((o) => <option key={o}>{o}</option>)}
          </select>
        </Field>
        <Field id="ow-who" label={W.who} error={e.who}>
          <select className="select" id="ow-who" name="who" defaultValue="" aria-invalid={!!e.who || undefined} aria-describedby={describedBy('ow-who', e.who)} onChange={() => clear('who')}>
            <option value="">{W.choose}</option>{W.whos.map((o) => <option key={o}>{o}</option>)}
          </select>
        </Field>
      </div>
      <fieldset className="field"><legend className="label">{W.mode}</legend>
        <div className="seg">{W.modes.map(([v, l], i) => <label key={v}><input type="radio" name="mode" value={v} defaultChecked={i === 0} />{l}</label>)}</div>
      </fieldset>
      <CaptureNote reply={cap.reply} />
      <SavedAsYouType />
      <Turnstile action="owner_application" />
      <button className="btn btn--primary btn--lg btn--block" type="submit" disabled={pending}>{pending ? W.sending : W.send}</button>
      <p className="xs muted">{W.privacy[0]}<Link className="link" href="/privacy">{W.privacy[1]}</Link>{W.privacy[2]}{ownersEmail && <>{W.ask}<a className="link" href={`mailto:${ownersEmail}`}>{ownersEmail}</a>.</>}</p>
    </form>
  );
}
