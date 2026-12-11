'use client';
import { useState } from 'react';
import { submitTrackerWaitlist } from '@/server/actions/trackers';
import { trackerWaitlistSchema } from '@/features/forms/schemas';
import { describedBy, Field } from '@/features/forms/Field';
import { Turnstile } from '@/features/forms/Turnstile';
import { useForm } from '@/features/forms/useForm';
import { money } from '@/lib/format';
import { Ico } from '@/features/seo/kit/icons';
import type { Prices, Tier } from './pages';
import { quoteParts, sentWords } from './quote';

// The tracker waitlist and pre-order form (release 48): two fields to join (email and the number of cars), what the
// person pays shown as they choose (vehicle owner, pre-order or waitlist), and the rest optional. The server decides the
// tier that is recorded (public.submit_tracker_waitlist); the line here is what the page's prices say. While trackers cannot be installed it says so and charges
// nothing; when they can (Program settings, trackers_available) the same form is the order request.
export function WaitlistForm({ tiers, prices, brand, installCents, available, city = '', id = 'waitlist', note }: { tiers: Tier[]; prices: Prices; brand: string; installCents: number | null; available: boolean; city?: string; id?: string; note: string }) {
  const { state, run, pending, errors: e, clear } = useForm(trackerWaitlistSchema, submitTrackerWaitlist);
  const [cars, setCars] = useState('1');
  const [more, setMore] = useState(false);
  const [want, setWant] = useState<'preorder' | 'waitlist'>('preorder');
  const [owner, setOwner] = useState(false);
  const p = `tw-${id}`;
  if (state?.ok) {
    const w = sentWords((state.data as { tier?: string } | undefined)?.tier, { prices, installCents, available }, money);
    return (
      <div className="sk sk-form sk-form__done" id={id} tabIndex={-1} ref={(el) => el?.focus()} data-testid="tracker-waitlist-sent" role="status">
        <span className="sk-form__tick"><Ico name="check" /></span>
        <h2>{w.title}</h2>
        <p data-testid="tracker-waitlist-tier"><b>{w.tier}</b>{w.install}</p>
        <p>{w.body}</p>
      </div>
    );
  }
  return (
    <form className="sk sk-form" id={id} onSubmit={run} noValidate aria-labelledby={`${p}-h`} data-testid="tracker-waitlist-form">
      <h2 id={`${p}-h`}>{available ? 'Order a tracker' : 'Pre-order or join the waitlist'}</h2>
      <p className="small" style={{ margin: 0 }} data-testid="tracker-waitlist-note">{note}</p>
      {state && !state.ok && state.code !== 'invalid' && <p className="alert alert--error" role="alert"><span>{state.message}</span></p>}
      {!available && (
        <fieldset className="sk-form__seg">
          <legend>What would you like?</legend>
          <label><input type="radio" name="want" value="preorder" checked={want === 'preorder'} onChange={() => setWant('preorder')} /><span>Pre-order for my cars</span></label>
          <label><input type="radio" name="want" value="waitlist" checked={want === 'waitlist'} onChange={() => setWant('waitlist')} /><span>Tell me when it ships</span></label>
        </fieldset>
      )}
      {available && <input type="hidden" name="want" value="preorder" />}
      <div className="sk-form__grid">
        <Field float id={`${p}-email`} label="Email" error={e.email}>
          <input className="input" placeholder=" " id={`${p}-email`} name="email" type="email" autoComplete="email" inputMode="email" aria-invalid={!!e.email || undefined} aria-describedby={describedBy(`${p}-email`, e.email)} onInput={() => clear('email')} />
        </Field>
        <Field float id={`${p}-cars`} label="How many cars" error={e.cars}>
          <input className="input" placeholder=" " id={`${p}-cars`} name="cars" type="text" inputMode="numeric" pattern="[0-9]*" maxLength={3} value={cars} aria-invalid={!!e.cars || undefined} aria-describedby={describedBy(`${p}-cars`, e.cars)}
            onChange={(ev) => { setCars(ev.target.value.replace(/\D/g, '')); clear('cars'); }} />
        </Field>
      </div>
      <label className="check" style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', minHeight: '2.75rem' }}>
        <input type="checkbox" name="owner" value="yes" checked={owner} onChange={(ev) => setOwner(ev.target.checked)} data-testid="tracker-waitlist-owner" />
        <span>My car is listed with {brand} (vehicle owner)</span>
      </label>
      <p className="sk-form__quote" data-testid="tracker-waitlist-quote" aria-live="polite">{quoteParts({ tiers, prices, brand, installCents, available, cars, owner, want }, money).map((x, i) => (x.bold ? <b key={i}>{x.text}</b> : <span key={i}>{x.text}</span>))}</p>
      {more ? (
        <div className="sk-form__grid">
          <Field float id={`${p}-name`} label="Your name" optional error={e.name}><input className="input" placeholder=" " id={`${p}-name`} name="name" autoComplete="name" /></Field>
          <Field float id={`${p}-phone`} label="Phone" optional error={e.phone}><input className="input" placeholder=" " id={`${p}-phone`} name="phone" type="tel" autoComplete="tel" inputMode="tel" aria-invalid={!!e.phone || undefined} aria-describedby={describedBy(`${p}-phone`, e.phone)} onInput={() => clear('phone')} /></Field>
          <Field float id={`${p}-vehicle`} label="Your car (year, make, model)" optional error={e.vehicle}><input className="input" placeholder=" " id={`${p}-vehicle`} name="vehicle" /></Field>
          <Field float id={`${p}-city`} label="Where the car is (city)" optional error={e.city}><input className="input" placeholder=" " id={`${p}-city`} name="city" defaultValue={city} autoComplete="address-level2" /></Field>
        </div>
      ) : (
        <>
          {city && <input type="hidden" name="city" value={city} />}
          <button type="button" className="link small" style={{ justifySelf: 'start', minHeight: '2.75rem' }} onClick={() => setMore(true)} data-testid="tracker-waitlist-more">Add your name, phone and car (optional)</button>
        </>
      )}
      <Turnstile action="tracker_waitlist" />
      <button className="btn btn--primary btn--lg" type="submit" disabled={pending} aria-busy={pending || undefined} data-testid="tracker-waitlist-go">{pending ? 'Sending' : available ? 'Send my order request' : want === 'preorder' ? 'Pre-order' : 'Join the waitlist'}</button>
    </form>
  );
}
