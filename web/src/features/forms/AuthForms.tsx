'use client';
import { PasswordInput } from './PasswordInput';
import Link from '@/components/Link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { requestReset, resendConfirmation, signIn, signUp, updatePassword } from '@/server/actions/auth';
import { newPasswordSchema, resetSchema, signInSchema, signUpSchema } from './schemas';
import { describedBy, Field } from './Field';
import { Turnstile } from './Turnstile';
import { AppleRelayNote } from './AppleRelayNote';
import { useForm } from './useForm';
import { SavedAsYouType, useCapture } from '@/features/capture/useCapture';
import { PhoneSignInForm } from './PhoneSignIn';
import { AUTH } from './auth-words';

/** The sign-in this device used last (cc-signin, set at sign-in and from the profile page), or ?method=phone. */
const noSubscribe = () => () => undefined;
function useMethod(initial: string | null): ['email' | 'phone', (m: 'email' | 'phone') => void, 'capped' | 'no_codes' | null] {
  const cookiePhone = useSyncExternalStore(noSubscribe, () => /(?:^|;\s*)cc-signin=phone(?:;|$)/.test(document.cookie), () => false);
  const [chosen, setChosen] = useState<'email' | 'phone' | null>(initial === 'phone' || initial === 'email' ? initial : null);
  // 0212: while email is at its limit (sign-in emails wait too), the phone option opens first; 3410: unless the texts of
  // sign-in codes are failing too: then the password form stays first and says so (never a code that cannot arrive)
  const [held, setHeld] = useState<'capped' | 'no_codes' | null>(null);
  useEffect(() => {
    let live = true;
    fetch('/api/email-status').then((r) => (r.ok ? r.json() : null)).then((j: { capped?: boolean; phone_signin?: boolean; sms_ok?: boolean } | null) => {
      if (!live || !j) return;
      if (j.sms_ok === false) setHeld('no_codes');
      // never swap the form under someone who has started to type
      else if (j.capped && j.phone_signin && document.activeElement?.tagName !== 'INPUT') setHeld('capped');
    }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return [chosen ?? (held === 'no_codes' ? 'email' : cookiePhone || held === 'capped' ? 'phone' : 'email'), setChosen, held];
}

const Err = ({ s }: { s: { ok: boolean; code?: string; message?: string } | null }) =>
  s && !s.ok && s.code !== 'invalid' ? <p className="alert alert--error" role="alert"><span>{s.message}</span></p> : null;

export function SignInForm({ idPrefix = 'si', next }: { idPrefix?: string; next?: string }) {
  const sp = useSearchParams();
  const [method, setMethod, held] = useMethod(sp.get('method'));
  if (method === 'phone') return (<>{held === 'capped' && <p className="alert alert--info" role="status" data-testid="signin-email-held"><span>{AUTH.emailHeld}</span></p>}
    {held === 'no_codes' && <p className="alert alert--warn" role="status" data-testid="signin-codes-down"><span>{AUTH.codesDown} <button type="button" className="link" onClick={() => setMethod('email')}>{AUTH.codesDownLink}</button> {AUTH.codesDownEnd}</span></p>}
    <PhoneSignInForm next={next ?? sp.get('next') ?? ''} onUseEmail={() => setMethod('email')} idPrefix={`${idPrefix}-ph`} /></>);
  // the answer comes a moment after the page: the line stands under the form, so no box moves while someone types
  return (<><EmailSignInForm idPrefix={idPrefix} next={next} onUsePhone={() => setMethod('phone')} />
    {held === 'no_codes' && <p className="small muted" role="status" data-testid="signin-password-first">{AUTH.passwordFirst}</p>}</>);
}

function EmailSignInForm({ idPrefix, next, onUsePhone }: { idPrefix: string; next?: string; onUsePhone: () => void }) {
  const sp = useSearchParams();
  const { state, run, pending, errors: e, clear } = useForm(signInSchema, signIn);
  const n = next ?? sp.get('next') ?? '';
  const email = useRef<HTMLInputElement>(null);
  const code = state && !state.ok ? state.code : null;
  return (
    <form className="stack-lg" onSubmit={run} noValidate aria-label="Sign in">
      {sp.get('error') === 'link' && !state && <p className="alert alert--error" role="alert"><span>{AUTH.linkError} <Link className="link" href="/reset-password">{AUTH.linkErrorLink}</Link>.</span></p>}
      {code !== 'unconfirmed' && <Err s={state as never} />}
      {code === 'unconfirmed' && <div className="alert alert--error" role="alert" data-testid="signin-unconfirmed"><span className="alert__title">{AUTH.unconfirmedTitle}</span><span>{AUTH.unconfirmed}</span></div>}
      {code === 'credentials' && <p className="small muted" data-testid="signin-hint">{AUTH.credentialsHint} <Link className="link" href="/reset-password">{AUTH.credentialsLink}</Link> {AUTH.credentialsEnd}</p>}
      {code === 'unconfirmed' && <ResendConfirmation email={() => email.current?.value ?? ''} />}
      <input type="hidden" name="next" value={n} />
      <Field float id={`${idPrefix}-email`} label={AUTH.email} error={e.email}><input ref={email} className="input" placeholder=" " id={`${idPrefix}-email`} name="email" type="email" autoComplete="username" aria-invalid={!!e.email || undefined} aria-describedby={describedBy(`${idPrefix}-email`, e.email)} onInput={() => clear('email')} /></Field>
      <Field float id={`${idPrefix}-pass`} label={AUTH.password} error={e.password}><PasswordInput className="input" placeholder=" " id={`${idPrefix}-pass`} name="password" autoComplete="current-password" aria-invalid={!!e.password || undefined} aria-describedby={describedBy(`${idPrefix}-pass`, e.password)} onInput={() => clear('password')} /></Field>
      <button className="btn btn--primary btn--lg btn--block" type="submit" disabled={pending}>{pending ? AUTH.signingIn : AUTH.signIn}</button>
      <p className="row small" style={{ flexWrap: 'wrap', gap: 'var(--s-4)' }}><Link className="link link--tap" href="/reset-password">{AUTH.forgot}</Link>
        <button type="button" className="link link--tap" onClick={onUsePhone} data-testid="use-phone">{AUTH.usePhone}</button></p>
    </form>
  );
}

function ResendConfirmation({ email }: { email: () => string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-3)', alignItems: 'center' }}>
      <button className="btn btn--primary" type="button" data-testid="resend-confirmation" disabled={pending}
        onClick={() => start(async () => { const r = await resendConfirmation(email()); setMsg(r.ok ? { ok: true, text: AUTH.resentConfirm } : { ok: false, text: r.message }); })}>
        {pending ? AUTH.sending : AUTH.resendConfirm}</button>
      {msg && <span className={msg.ok ? 'small' : 'small error'} role="status">{msg.text}</span>}
    </div>
  );
}

export function SignUpForm({ minAge }: { minAge: string }) {
  const sp = useSearchParams();
  const [method, setMethod] = useState<'email' | 'phone'>(sp.get('method') === 'phone' ? 'phone' : 'email');
  if (method === 'phone') return <PhoneSignInForm signUp minAge={minAge} next={sp.get('next') ?? ''} onUseEmail={() => setMethod('email')} idPrefix="su-ph" />;
  return <EmailSignUpForm minAge={minAge} onUsePhone={() => setMethod('phone')} />;
}

function EmailSignUpForm({ minAge, onUsePhone }: { minAge: string; onUsePhone: () => void }) {
  const { state, run, pending, errors: e, clear } = useForm(signUpSchema, signUp, (fd) => ({ agree: fd.get('agree') === 'on' }));
  // contact capture (0090): the name and email are saved as each becomes valid, even if the account is not finished.
  // Nothing is shown here: sending this form finishes the account, and it answers an existing address itself.
  const cap = useCapture('signup');
  if (state?.ok) {
    const email = (state as { data?: { email?: string } }).data?.email;
    const onRecord = (state as { data?: { onRecord?: boolean } }).data?.onRecord;
    return <div className="alert alert--ok" role="status" data-guide="su-done"><span className="alert__title">{AUTH.checkEmail}</span><span>{onRecord ? AUTH.onRecord(email) : AUTH.confirmSent(email)}</span></div>;
  }
  return (
    <form className="stack-lg" onSubmit={(ev) => { cap.cancel(); return run(ev); }} noValidate aria-label="Create an account" onBlur={(ev) => cap.onFormBlur(ev, { name: 'name', email: 'email' })}>
      <Err s={state as never} />
      <Field float id="su-name" label={AUTH.fullName} error={e.name}><input className="input" placeholder=" " data-guide="su-name" id="su-name" name="name" autoComplete="name" aria-invalid={!!e.name || undefined} aria-describedby={describedBy('su-name', e.name)} onInput={() => clear('name')} /></Field>
      <Field float id="su-email" label={AUTH.email} error={e.email}><input className="input" placeholder=" " data-guide="su-email" id="su-email" name="email" type="email" autoComplete="email" aria-invalid={!!e.email || undefined} aria-describedby={describedBy('su-email', e.email)} onInput={() => clear('email')} /></Field>
      <AppleRelayNote inputId="su-email" />
      <Field float id="su-pass" label={AUTH.password} error={e.password} hint={AUTH.passwordHint}><PasswordInput className="input" placeholder=" " data-guide="su-pass" id="su-pass" name="password" autoComplete="new-password" aria-invalid={!!e.password || undefined} aria-describedby={describedBy('su-pass', e.password, true)} onInput={() => clear('password')} /></Field>
      <div className={`field${e.agree ? ' has-error' : ''}`}>
        <label className="check" data-guide="su-agree"><input type="checkbox" name="agree" aria-invalid={!!e.agree || undefined} aria-describedby={e.agree ? 'su-agree-err' : undefined} onChange={() => clear('agree')} /><span className="small">{AUTH.agree(minAge)} <Link className="link" href="/terms">{AUTH.terms}</Link> {AUTH.and} <Link className="link" href="/privacy">{AUTH.privacy}</Link>.</span></label>
        <p className="error" role="alert" id="su-agree-err">{e.agree ?? ''}</p>
      </div>
      <Turnstile action="sign_up" />
      <button className="btn btn--primary btn--lg btn--block" type="submit" disabled={pending} data-guide="su-submit">{pending ? AUTH.creating : AUTH.create}</button>
      <SavedAsYouType />
      <p className="small"><button type="button" className="link link--tap" onClick={onUsePhone} data-testid="use-phone">{AUTH.signUpPhone}</button></p>
    </form>
  );
}

export function ResetForm({ email, label = AUTH.sendLink, idPrefix = 'rp' }: { email?: string; label?: string; idPrefix?: string }) {
  const { state, run, pending, errors: e, clear } = useForm(resetSchema, requestReset);
  if (state?.ok) return <div className="alert alert--ok" role="status"><span className="alert__title">{AUTH.checkEmail}</span><span>{AUTH.resetSent}</span></div>;
  return (
    <form className="stack-lg" onSubmit={run} noValidate aria-label="Reset your password">
      <Err s={state as never} />
      <Field float id={`${idPrefix}-email`} label={AUTH.email} error={e.email}><input className="input" placeholder=" " id={`${idPrefix}-email`} name="email" type="email" autoComplete="email" defaultValue={email} aria-invalid={!!e.email || undefined} aria-describedby={describedBy(`${idPrefix}-email`, e.email)} onInput={() => clear('email')} /></Field>
      <Turnstile action="password_reset" />
      <button className="btn btn--primary btn--lg btn--block" type="submit" disabled={pending}>{pending ? AUTH.sending : label}</button>
    </form>
  );
}

export function NewPasswordForm() {
  const sp = useSearchParams();
  const { state, run, pending, errors: e, clear } = useForm(newPasswordSchema, updatePassword);
  if (state && !state.ok && state.code === 'expired') {
    return (
      <div className="stack-lg">
        <p className="alert alert--error" role="alert"><span>{state.message}</span></p>
        <ResetForm label={AUTH.sendNewLink} idPrefix="np-rp" />
      </div>
    );
  }
  return (
    <form className="stack-lg" onSubmit={run} noValidate aria-label="Choose a new password">
      <Err s={state as never} />
      {sp.get('token') && <input type="hidden" name="token" value={sp.get('token')!} />}
      <Field float id="np-pass" label={AUTH.newPassword} error={e.password} hint={AUTH.passwordHint}><PasswordInput className="input" placeholder=" " id="np-pass" name="password" autoComplete="new-password" aria-invalid={!!e.password || undefined} aria-describedby={describedBy('np-pass', e.password, true)} onInput={() => clear('password')} /></Field>
      <button className="btn btn--primary btn--lg btn--block" type="submit" disabled={pending}>{pending ? AUTH.saving : AUTH.savePassword}</button>
    </form>
  );
}

/** The "confirm your email" link again, for the link-expired page. */
export function ResendConfirmForm({ email }: { email?: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  if (msg?.ok) return <div className="alert alert--ok" role="status"><span className="alert__title">{AUTH.checkEmail}</span><span>{msg.text}</span></div>;
  return (
    <form className="stack-lg" aria-label="Send the confirmation link again" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await resendConfirmation(ref.current?.value ?? ''); setMsg(r.ok ? { ok: true, text: AUTH.resentConfirmSpam } : { ok: false, text: r.message }); }); }}>
      {msg && !msg.ok && <p className="alert alert--error" role="alert"><span>{msg.text}</span></p>}
      <Field float id="rc-email" label={AUTH.email}><input ref={ref} className="input" placeholder=" " id="rc-email" name="email" type="email" autoComplete="email" defaultValue={email} /></Field>
      <button className="btn btn--primary btn--lg btn--block" type="submit" disabled={pending}>{pending ? AUTH.sending : AUTH.resendConfirm}</button>
    </form>
  );
}
