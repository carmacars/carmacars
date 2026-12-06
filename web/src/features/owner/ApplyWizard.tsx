'use client';
import { PasswordInput } from '@/features/forms/PasswordInput';
import { InfoTip } from '@/components/InfoTip';
import Link from '@/components/Link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { money, pct } from '@/lib/format';
import { AddressInput } from '@/features/forms/AddressInput';
import { Turnstile, freshTurnstileToken } from '@/features/forms/Turnstile';
import { emailResumeLink, lookupVin, methodOptions, saveApplyDraft, submitApplication, type MethodOption, type SubmitResult } from '@/server/actions/apply';
import { ColourSwatches, YearMakeModel } from '@/features/vin/VinEntry';
import { PermitScan } from '@/features/vehicles/PermitScan';
import { carName, detailLine, vinMessage, vinState } from '@/features/vin/vin';
import { VinScan } from '@/features/vin/VinScan';
import { CaptureNote, SavedAsYouType, useCapture } from '@/features/capture/useCapture';
import { blankVehicle, cleanVin, isFleet, LEASED_NOT_ADVISED, ownerErrors, planErrors, REGISTERED_TO, startErrors, STEPS, TIERS, vehicleErrors, type ApplyOwner, type ApplyState, type ApplyVehicle, type FleetTransfer } from './apply-schema';
import { DateInput } from '@/components/DateInput';

import { WhyDisabled } from '@/components/WhyDisabled';
// The owner application (04-owner.md section 3, steps 1 to 3): about you once, then each vehicle,
// then how each one will work (management mode, onboarding method, the registry estimate the owner
// pays directly), then review and submit. Every change autosaves (form_drafts); a link by email
// continues on another device. Built for a phone first. Since 0344 it starts with the name, mobile and email and the car
// (the VIN, or the year, make and model): what is typed there is saved at once and becomes an owner lead to follow up.
export interface ProgramFacts {
  install_fee_cents: number; hst_bps: number; trackers_available: boolean;
  /** The payout day of Program settings in words (0051), for example "10th". */
  payout_day_text?: string;
  grid: Array<{ min_vehicles: number; max_vehicles: number | null; insurance_fee_cents: number; tracker_fee_cents: number; revenue_share_bps: number }>;
}

const FUELS = [['gasoline', 'Gasoline'], ['hybrid', 'Hybrid'], ['plug_in_hybrid', 'Plug-in hybrid'], ['electric', 'Electric'], ['diesel', 'Diesel']] as const;
const PROVINCES = ['ON', 'QC', 'BC', 'AB', 'MB', 'SK', 'NS', 'NB', 'NL', 'PE', 'YT', 'NT', 'NU'];
const MODES = [
  { v: 'managed', t: 'Managed', b: 'We do everything: pricing, renters, handovers, cleaning. You are paid on the {payout} of each month, less the Revenue Share.' },
  { v: 'self_managed', t: 'Self-Managed', b: 'You find and hand over to your own renters; they book and pay through CarmaCars. No Revenue Share.' },
  { v: 'turo_only', t: 'Turo-Only', b: 'We rent it on our Turo account. You keep your registration and your own insurance. No fees.' }
] as const;

type Errs = Record<string, string>;
const uid = () => Math.random().toString(36).slice(2, 10);
const vName = (v: ApplyVehicle) => [v.year, v.make, v.model].filter(Boolean).join(' ') || 'New vehicle';

function Field({ id, label, err, hint, optional, info, children }: { id: string; label: string; err?: string; hint?: string; optional?: boolean; info?: string; children: React.ReactNode }) {
  return (
    <div className={`field${err ? ' has-error' : ''}`}>
      {info ? <span className="label-line"><label className="label" htmlFor={id}>{label}{optional && <> <span className="opt">optional</span></>}</label><InfoTip k={info} topic={label} testId={`info-${id}`} /></span> : <label className="label" htmlFor={id}>{label}{optional && <> <span className="opt">optional</span></>}</label>}
      {children}
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
      <p className="error" role="alert" id={`${id}-err`}>{err ?? ''}</p>
    </div>
  );
}
const aria = (id: string, err?: string, hint?: string) => ({ id, 'aria-invalid': !!err || undefined, 'aria-describedby': [hint ? `${id}-hint` : '', `${id}-err`].filter(Boolean).join(' ') });

function Choice<T extends string>({ name, legend, value, options, onChange, err }: { name: string; legend: string; value: T | ''; options: ReadonlyArray<readonly [T, string]>; onChange: (v: T) => void; err?: string }) {
  return (
    <fieldset className={`field${err ? ' has-error' : ''}`} style={{ border: 0, padding: 0, margin: 0 }} aria-describedby={`${name}-err`}>
      <legend className="label">{legend}</legend>
      <div className="seg" style={{ gridAutoFlow: options.length > 3 ? 'row' : 'column' }}>
        {options.map(([v, l]) => <label key={v}><input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />{l}</label>)}
      </div>
      <p className="error" role="alert" id={`${name}-err`}>{err ?? ''}</p>
    </fieldset>
  );
}

/** 0710: the fleet supplier route's lease a month by tier (Program settings), shown beside the tier choice. */
export interface FleetFacts { regular_cents: number; troubled_cents: number }

export function ApplyWizard({ initial, facts, signedIn, ownerOnFile, fleetOnFile = false, fleetFacts = null }: { initial: ApplyState; facts: ProgramFacts; signedIn: boolean; ownerOnFile: boolean;
  /** 0710: the owner on file is a fleet supplier: his next cars come in on the same route. */
  fleetOnFile?: boolean; fleetFacts?: FleetFacts | null }) {
  const [s, setS] = useState<ApplyState>(initial);
  const [errs, setErrs] = useState<Errs>({});
  const [saved, setSaved] = useState<{ at: string | null; state: 'idle' | 'saving' | 'saved' | 'error' }>({ at: null, state: 'idle' });
  const [options, setOptions] = useState<Record<string, MethodOption[]>>({});
  const [vinMsg, setVinMsg] = useState<Record<string, string>>({});
  const [password, setPassword] = useState('');
  const [resumeEmail, setResumeEmail] = useState(initial.owner.email);
  const [resumeMsg, setResumeMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<SubmitResult | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const [by, setBy] = useState<'vin' | 'ymm'>(initial.vehicles[0]?.vin || !(initial.vehicles[0]?.make) ? 'vin' : 'ymm');

  // autosave, 1.2 s after the last change
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (done) return;
    const t = setTimeout(async () => {
      setSaved((x) => ({ ...x, state: 'saving' }));
      const r = await saveApplyDraft(s).catch(() => null);
      setSaved(r && r.ok ? { at: r.data.savedAt, state: 'saved' } : { at: null, state: 'error' });
    }, 1200);
    return () => clearTimeout(t);
  }, [s, done]);

  const o = s.owner;
  const fleet = fleetOnFile || isFleet(o);
  // contact capture (0090): the name, email and phone are saved as each becomes valid; the server finds this draft by its cookie
  const cap = useCapture('owner_application');
  const setOwner = (p: Partial<ApplyOwner>) => setS((x) => ({ ...x, owner: { ...x.owner, ...p } }));
  const setVehicle = (i: number, p: Partial<ApplyVehicle>) => setS((x) => ({ ...x, vehicles: x.vehicles.map((v, k) => (k === i ? { ...v, ...p } : v)) }));
  const clearErr = (k: string) => setErrs((e) => (e[k] ? { ...e, [k]: '' } : e));
  const go = (step: number) => { setErrs({}); setProblem(null); setS((x) => ({ ...x, step })); requestAnimationFrame(() => { top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); top.current?.focus({ preventScroll: true }); }); };
  const focusFirstError = () => requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"], fieldset.has-error input')?.focus());

  const loadOptions = useCallback(async (v: ApplyVehicle) => {
    if (!v.held_by || !v.title_status || !v.management_mode) return;
    const key = `${v.held_by}:${v.title_status}:${v.management_mode}`;
    if (options[key]) return;
    const r = await methodOptions(v.held_by, v.title_status, v.management_mode);
    if (r.ok) setOptions((x) => ({ ...x, [key]: r.data }));
  }, [options]);
  useEffect(() => { if (s.step === 2) s.vehicles.forEach((v) => void loadOptions(v)); }, [s.step, s.vehicles, loadOptions]);
  const optsFor = (v: ApplyVehicle) => options[`${v.held_by}:${v.title_status}:${v.management_mode}`] ?? null;

  // ------------------------------------------------------------ step navigation
  const nextFromOwner = () => {
    const e = ownerErrors(o);
    setErrs(e);
    if (Object.keys(e).length) { focusFirstError(); return; }
    if (!s.vehicles.length) setS((x) => ({ ...x, vehicles: [blankVehicle(uid())], active: 0 }));
    go(1);
  };
  const vehicleErr = (i: number) => vehicleErrors(s.vehicles[i]!, o.owner_type, fleet);
  const saveVehicle = (i: number): boolean => {
    const e = vehicleErr(i);
    const prefixed = Object.fromEntries(Object.entries(e).map(([k, v]) => [`v${i}.${k}`, v]));
    setErrs(prefixed);
    if (Object.keys(e).length) { focusFirstError(); return false; }
    return true;
  };
  const addVehicle = () => { if (s.active >= 0 && !saveVehicle(s.active)) return; setS((x) => ({ ...x, later: false, vehicles: [...x.vehicles, blankVehicle(uid())], active: x.vehicles.length })); };
  // "I'll add my car later" (0087): no car and no plan now; the review creates the account and the owner portal asks for the first car
  const addLater = () => { setS((x) => ({ ...x, later: true, vehicles: [], active: -1 })); go(3); };
  const addCarNow = () => { setS((x) => ({ ...x, later: false, vehicles: x.vehicles.length ? x.vehicles : [blankVehicle(uid())], active: 0 })); go(1); };
  const nextFromVehicles = () => {
    if (s.active >= 0 && !saveVehicle(s.active)) return;
    const bad = s.vehicles.findIndex((_, i) => Object.keys(vehicleErr(i)).length);
    if (bad >= 0) { setS((x) => ({ ...x, active: bad })); saveVehicle(bad); return; }
    setS((x) => ({ ...x, active: -1, later: false }));
    go(fleet ? 3 : 2);
  };
  const nextFromPlan = () => {
    const e: Errs = {};
    s.vehicles.forEach((v, i) => { for (const [k, m] of Object.entries(planErrors(v))) e[`v${i}.${k}`] = m; });
    setErrs(e);
    if (Object.keys(e).length) { focusFirstError(); return; }
    go(3);
  };

  // the VIN looked up at the 17th character (0082): the details fill themselves, shown as one line with an Edit link
  const asked = useRef<Record<string, string>>({});
  const checkVin = async (i: number) => {
    const v = s.vehicles[i]!;
    const vin = cleanVin(v.vin);
    asked.current[v.key] = vin;
    setVinMsg((m) => ({ ...m, [v.key]: 'Looking up your VIN' }));
    const r = await lookupVin(vin);
    if (asked.current[v.key] !== vin) return;
    if (!r.ok) { setVinMsg((m) => ({ ...m, [v.key]: '' })); setErrs((e) => ({ ...e, [`v${i}.vin`]: r.message })); return; }
    clearErr(`v${i}.vin`);
    const d = r.data.decode;
    const warn = r.data.check_ok ? '' : ' This VIN does not add up: check it against the ownership permit.';
    if (d && d.make) {
      setVehicle(i, { vin, year: String(d.year ?? ''), make: d.make ?? '', model: d.model ?? '', trim: d.trim ?? '', fuel: d.fuel ?? '', decoded: true, editing: false, details: detailLine(d) });
      ['year', 'make', 'model'].forEach((k) => clearErr(`v${i}.${k}`));
      setVinMsg((m) => ({ ...m, [v.key]: `Found your car.${warn}` }));
    } else {
      setVehicle(i, { vin, decoded: false, details: '' });
      setVinMsg((m) => ({ ...m, [v.key]: `We could not look this VIN up. Choose the year, make and model below.${warn}` }));
    }
  };
  const activeVin = s.active >= 0 ? cleanVin(s.vehicles[s.active]?.vin ?? '') : '';
  useEffect(() => {
    const v = s.active >= 0 ? s.vehicles[s.active] : null;
    if (!v) return;
    const st = vinState(v.vin);
    if (st.kind !== 'ok' && st.kind !== 'check_digit') return;
    if (asked.current[v.key] === st.vin) return;
    // a draft opened again keeps what was found and edited; a new or changed VIN is looked up
    if (asked.current[v.key] === undefined && (v.decoded || v.make)) { asked.current[v.key] = st.vin; return; }
    void checkVin(s.active);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVin, s.active]);

  // the first step (0344): the car goes on the first vehicle; Continue checks the name, mobile, email and the car
  const v0 = s.vehicles[0];
  const setV0 = (p: Partial<ApplyVehicle>) => setS((x) => ({ ...x, vehicles: x.vehicles.length ? x.vehicles.map((v, k) => (k === 0 ? { ...v, ...p } : v)) : [{ ...blankVehicle(uid()), ...p }], active: x.vehicles.length ? x.active : 0 }));
  const begin = (later = false) => {
    const e = startErrors(o, v0, later ? 'later' : by);
    setErrs(e);
    if (Object.keys(e).length) { focusFirstError(); return; }
    cap.capture({ name: [o.first_name, o.last_name].map((x) => x.trim()).filter(Boolean).join(' '), email: o.email, phone: o.phone });
    setS((x) => ({ ...x, started: true, ...(by === 'vin' && v0 ? { vehicles: x.vehicles.map((v, k) => (k === 0 ? { ...v, vin: cleanVin(v.vin), decoded: false } : v)) } : {}) }));
    go(0);
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setProblem(null);
    if (!signedIn && password.length < 10) { setErrs({ password: 'Choose a password of at least 10 characters.' }); focusFirstError(); return; }
    setBusy(true);
    const form = e.currentTarget;
    let token = await freshTurnstileToken(form);
    if (!token) { setBusy(false); setProblem('Our security check did not load in this browser (a content blocker or a privacy setting such as iCloud Private Relay can block it). Turn it off for carmacars.ca or try another browser; your answers are kept.'); return; }
    let r = await submitApplication(s, password, token);
    // a token refused (expired or already used): one more try with a new one, without asking the owner to reload
    if (!r.ok && r.code === 'turnstile') { token = await freshTurnstileToken(form); if (token) r = await submitApplication(s, password, token); }
    setBusy(false);
    if (r.ok) { setDone(r.data); requestAnimationFrame(() => top.current?.focus()); return; }
    setProblem(r.message);
    if (r.fieldErrors) {
      setErrs(r.fieldErrors);
      const k = Object.keys(r.fieldErrors)[0] ?? '';
      const step = /^v\d+\.(management_mode|onboarding_method|finance_permission|new_corporation_name)$/.test(k) ? 2 : /^v\d+\./.test(k) ? 1 : k === 'password' ? 3 : 0;
      if (step !== 3) { setS((x) => ({ ...x, step, active: step === 1 ? Number(k.slice(1, k.indexOf('.'))) : x.active })); }
      focusFirstError();
    }
  };

  const sendLink = async () => {
    setResumeMsg(null);
    const r = await emailResumeLink(resumeEmail);
    setResumeMsg(r.ok ? `Sent to ${resumeEmail}. The link works once, for 24 hours.` : r.message);
  };

  // what CarmaCars itself bills before enrollment, on the standard grid (the signed schedule governs)
  const count = s.vehicles.length;
  const tier = facts.grid.find((g) => count >= g.min_vehicles && (g.max_vehicles === null || count <= g.max_vehicles)) ?? facts.grid[0];

  if (done) {
    return (
      <div className="pt-card pt-card--next" tabIndex={-1} ref={top} data-testid="apply-done" data-guide="apply-done">
        <p className="pt-kicker">{done.accountOnly ? 'Owner account' : 'Application'} {done.applicationNumber}</p>
        <h2 className="d2">{done.accountOnly ? 'Your owner account is open' : 'Application received'}</h2>
        {done.accountOnly ? <p data-testid="apply-account-only">Add your first car from your owner portal whenever you are ready. We will also be in touch to help.</p>
          : done.fleet ? <p data-testid="apply-fleet-done">{done.vehicles} car{done.vehicles === 1 ? '' : 's'} with our team, each at the tier you chose. Next, in your owner portal: upload each car&apos;s ownership (registration) copy under Cars; the ServiceOntario forms each car needs are already filled in for you under Documents. We check each car, then you sign your Fleet Supplier Lease Agreement in the portal. You pay CarmaCars nothing.</p>
          : <p>{done.vehicles - done.declined} vehicle{done.vehicles - done.declined === 1 ? '' : 's'} with our team. We reply within 1 business day with the terms for each one; then you sign your agreements and pay the upfront invoice in your owner portal.</p>}
        {done.declined > 0 && <p className="ow-warn">{done.declined} vehicle{done.declined === 1 ? ' was' : 's were'} not accepted: a rebuilt, salvage or irreparable brand is not eligible (Enrollment Agreement 3.1).</p>}
        {done.checkEmail
          ? <p className="pt-note" data-testid="apply-check-email">We already had your email from an earlier booking request, so your sign-in is set up on that record. Open the email we just sent and choose your password: your owner portal and your earlier requests are there. The link works for 24 hours.</p>
          : done.confirmEmail
            ? <div className="pt-note" data-testid="apply-confirm-email"><p><strong>One more step: confirm your email.</strong> We sent a link to {done.confirmEmail} with the subject &quot;Confirm your CarmaCars account&quot;. Open it within 24 hours: it confirms your email and opens your owner portal.</p><p className="small">No email after a few minutes? Check spam, or go to <Link className="link" href="/sign-in">Sign in</Link>, enter your email and password, and press &quot;Send a new confirmation link&quot;.</p></div>
            : <p><Link className="btn btn--primary" href={done.accountOnly ? '/owner?account=1' : '/owner?applied=1'}>Go to your owner portal</Link></p>}
      </div>
    );
  }

  const savedText = saved.state === 'saving' ? 'Saving' : saved.state === 'saved' && saved.at ? `Saved ${new Date(saved.at).toLocaleTimeString('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' })}` : saved.state === 'error' ? 'Not saved. Check your connection.' : 'Saved as you go';

  return (
    <div className="stack-lg">
      <div ref={top} tabIndex={-1} className="stack" style={{ outline: 'none' }}>
        <ol className="ow-progress" aria-label="Steps">
          {(['Start', ...STEPS] as string[]).map((t, i) => { const at = s.started ? s.step + 1 : 0; if (fleet && i === 3) return null; return <li key={t} className={i < at ? 'is-done' : i === at ? 'is-on' : ''} aria-current={i === at ? 'step' : undefined}><div>{i + 1}<span>. {t}</span></div></li>; })}
        </ol>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 className="d3" style={{ margin: 0 }}>{s.started ? STEPS[s.step] : 'Start with you and your car'}</h2>
          <p className={`ow-saved${saved.state === 'saved' ? ' is-saved' : ''}`} role="status" aria-live="polite" data-testid="autosave">{savedText}</p>
        </div>
      </div>

      {!s.started && (() => {
        return (
          <section className="pt-card stack" aria-labelledby="ap-start-h" data-testid="apply-start"
            onBlur={() => cap.capture({ name: [o.first_name, o.last_name].map((x) => x.trim()).filter(Boolean).join(' '), email: o.email, phone: o.phone })}>
            <p className="muted" id="ap-start-h">So we can save your progress and send your quote. We keep your details private.</p>
            {s.calc?.estimate_cents ? <p className="pt-note" data-testid="apply-calc">Your estimate: about {money(s.calc.estimate_cents)} a month{s.calc.make ? ` for your ${[s.calc.year, s.calc.make, s.calc.model].filter(Boolean).join(' ')}` : ''}. We confirm it with your terms.</p> : null}
            <div className="field-row">
              <Field id="ap-s-first" label="First name" err={errs.first_name}><input className="input" {...aria('ap-s-first', errs.first_name)} value={o.first_name} onChange={(e) => { setOwner({ first_name: e.target.value }); clearErr('first_name'); }} autoComplete="given-name" data-testid="apply-first" data-guide="apply-first" /></Field>
              <Field id="ap-s-last" label="Last name" err={errs.last_name}><input className="input" {...aria('ap-s-last', errs.last_name)} value={o.last_name} onChange={(e) => { setOwner({ last_name: e.target.value }); clearErr('last_name'); }} autoComplete="family-name" data-testid="apply-last" data-guide="apply-last" /></Field>
            </div>
            <div className="field-row">
              <Field id="ap-s-phone" label="Mobile" err={errs.phone}><input className="input" type="tel" inputMode="tel" {...aria('ap-s-phone', errs.phone)} value={o.phone} onChange={(e) => { setOwner({ phone: e.target.value }); clearErr('phone'); }} autoComplete="tel" data-testid="apply-phone" data-guide="apply-phone" /></Field>
              <Field id="ap-s-email" label="Email" err={errs.email}><input className="input" type="email" inputMode="email" {...aria('ap-s-email', errs.email)} value={o.email} onChange={(e) => { setOwner({ email: e.target.value }); setResumeEmail(e.target.value); clearErr('email'); }} autoComplete="email" readOnly={signedIn && !!o.email} data-testid="apply-email" data-guide="apply-email" /></Field>
            </div>
            <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="label">Your car</legend>
              <div className="seg" style={{ gridAutoFlow: 'column' }}>
                <label><input type="radio" name="ap-by" checked={by === 'vin'} onChange={() => { setBy('vin'); setErrs({}); }} data-testid="apply-by-vin" />I have the VIN</label>
                <label><input type="radio" name="ap-by" checked={by === 'ymm'} onChange={() => { setBy('ymm'); setErrs({}); }} data-testid="apply-by-ymm" />Year, make and model</label>
              </div>
              {by === 'vin' ? (
                <Field id="ap-s-vin" label="VIN" info="vin" err={errs.vin} hint="17 letters and digits, on the ownership permit and the driver's door frame.">
                  <input className="input vin-input" {...aria('ap-s-vin', errs.vin, 'hint')} value={v0?.vin ?? ''} onChange={(e) => { setV0({ vin: e.target.value.toUpperCase(), decoded: false }); clearErr('vin'); }} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={24} data-testid="apply-start-vin" />
                  <VinScan prefix="apply-start" compact onVin={(vin) => { setV0({ vin, decoded: false }); clearErr('vin'); }} />
                </Field>
              ) : (
                <YearMakeModel value={{ year: v0?.year ?? '', make: v0?.make ?? '', model: v0?.model ?? '' }} prefix="ap-s" errs={{ year: errs.year, make: errs.make, model: errs.model }}
                  onChange={(x) => { setV0({ year: x.year ?? '', make: x.make ?? '', model: x.model ?? '' }); ['year', 'make', 'model'].forEach(clearErr); }} />
              )}
            </fieldset>
            <CaptureNote reply={cap.reply} next="/list-your-car/apply" />
            <div className="ow-actions"><span /><span className="row"><button className="btn btn--quiet" type="button" onClick={() => begin(true)} data-testid="apply-start-later">Add my car later</button><button className="btn btn--primary btn--lg" type="button" onClick={() => begin()} data-testid="apply-start-next" data-guide="apply-start-next">Continue</button></span></div>
          </section>);
      })()}

      {s.started && s.step === 0 && (
        <section className="pt-card" aria-label="About you" onBlur={() => cap.capture({ name: [o.first_name, o.middle_name, o.last_name].map((x) => x.trim()).filter(Boolean).join(' '), email: o.email, phone: o.phone })}>
          {ownerOnFile && <p className="pt-note">You already have an owner account. These vehicles are added to it; details you change here update your record.</p>}
          {fleetOnFile ? <p className="pt-note" data-testid="apply-fleet-on-file">Fleet supplier: each car you add is leased to CarmaCars at the tier you choose.</p>
            : <Choice name="ow_type" legend="I am enrolling as" value={o.owner_type} options={[['individual', 'An individual'], ['corporation', 'A corporation']] as const} onChange={(v) => { setOwner({ owner_type: v, ...(v === 'individual' ? { route: '' } : {}) }); clearErr('owner_type'); }} err={errs.owner_type} />}
          {o.owner_type === 'corporation' && !fleetOnFile && !ownerOnFile && (
            <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }} data-testid="apply-route">
              <legend className="label">How your corporation works with CarmaCars</legend>
              <div className="stack">
                <label className="option"><input type="radio" name="ap-route" checked={o.route !== 'fleet_supplier'} onChange={() => setOwner({ route: '' })} data-testid="apply-route-standard" />
                  <span className="option__title">Enrol my cars</span><span className="option__body">We rent your cars; you are paid each month less the fees. You choose how each car is rented next.</span></label>
                <label className="option"><input type="radio" name="ap-route" checked={o.route === 'fleet_supplier'} onChange={() => setOwner({ route: 'fleet_supplier' })} data-testid="apply-route-fleet" />
                  <span className="option__title">Fleet supplier: lease your cars to CarmaCars</span><span className="option__body">A fixed lease a month for each car by its tier, paid on the 10th for the month before. You pay CarmaCars no fees. The cars stay registered to your corporation.</span></label>
              </div>
            </fieldset>
          )}
          <p className="small" data-testid="apply-you">{[o.first_name, o.last_name].filter(Boolean).join(' ')} · {o.phone} · {o.email} <button type="button" className="link" onClick={() => setS((x) => ({ ...x, started: false }))}>Change</button></p>
          {(errs.first_name || errs.last_name || errs.email || errs.phone) && <p className="error" role="alert">{errs.first_name || errs.last_name || errs.email || errs.phone}</p>}
          <Field id="ap-middle" label="Middle name" optional><input className="input" id="ap-middle" value={o.middle_name} onChange={(e) => setOwner({ middle_name: e.target.value })} autoComplete="additional-name" /></Field>
          {o.owner_type === 'corporation' && (
            <>
              <div className="field-row">
                <Field id="ap-corp" label={fleet ? 'Corporation legal name' : 'Corporation name'} err={errs.corporation_name}><input className="input" {...aria('ap-corp', errs.corporation_name)} value={o.corporation_name} onChange={(e) => { setOwner({ corporation_name: e.target.value }); clearErr('corporation_name'); }} autoComplete="organization" /></Field>
                <Field id="ap-corpno" label="Corporation number" err={errs.corporation_number}><input className="input" {...aria('ap-corpno', errs.corporation_number)} value={o.corporation_number} onChange={(e) => { setOwner({ corporation_number: e.target.value }); clearErr('corporation_number'); }} /></Field>
              </div>
              {fleet ? (
                <div className="field-row">
                  <Field id="ap-officer" label="Signing officer" err={errs.signing_officer_name} hint="The officer who signs the agreements for the corporation, in the owner portal."><input className="input" {...aria('ap-officer', errs.signing_officer_name, 'hint')} value={o.signing_officer_name || [o.first_name, o.last_name].filter(Boolean).join(' ')} onChange={(e) => { setOwner({ signing_officer_name: e.target.value }); clearErr('signing_officer_name'); }} autoComplete="name" data-testid="apply-officer" /></Field>
                  <Field id="ap-title" label="Signing officer's title" err={errs.signing_officer_title}><input className="input" {...aria('ap-title', errs.signing_officer_title)} value={o.signing_officer_title} onChange={(e) => { setOwner({ signing_officer_title: e.target.value }); clearErr('signing_officer_title'); }} placeholder="Director" autoComplete="organization-title" /></Field>
                </div>
              ) : <Field id="ap-title" label="Your title at the corporation" err={errs.signing_officer_title} hint="You sign for the corporation and confirm you have authority to bind it."><input className="input" {...aria('ap-title', errs.signing_officer_title, 'hint')} value={o.signing_officer_title} onChange={(e) => { setOwner({ signing_officer_title: e.target.value }); clearErr('signing_officer_title'); }} placeholder="Director" autoComplete="organization-title" /></Field>}
            </>
          )}
          <Field id="ap-addr" label={fleet ? 'Find the corporation\'s registered address' : 'Find your address'} hint="Start typing and choose it. Then check each line below.">
            <AddressInput id="ap-addr" name="address" value={{ label: o.address, placeId: '' }} describedBy="ap-addr-hint"
              onChange={(v) => setOwner({ address: v.label })}
              onParts={(p, label) => {
                // every line from the chosen place (0130): street, unit, city, province, postal code
                setOwner({ address: label, address_line1: p.street || o.address_line1, address_line2: p.unit || o.address_line2, city: p.city || o.city,
                  province: PROVINCES.includes(p.province) ? p.province : o.province, postal_code: p.postal_code || o.postal_code });
                clearErr('address_line1'); clearErr('city'); clearErr('postal_code');
              }} />
          </Field>
          <Field id="ap-line1" label="Street address" err={errs.address_line1}><input className="input" {...aria('ap-line1', errs.address_line1)} value={o.address_line1} onChange={(e) => { setOwner({ address_line1: e.target.value }); clearErr('address_line1'); }} autoComplete="address-line1" /></Field>
          <Field id="ap-line2" label="Apartment or unit" optional><input className="input" id="ap-line2" value={o.address_line2} onChange={(e) => setOwner({ address_line2: e.target.value })} autoComplete="address-line2" /></Field>
          <div className="field-row field-row--3">
            <Field id="ap-city" label="City" err={errs.city}><input className="input" {...aria('ap-city', errs.city)} value={o.city} onChange={(e) => { setOwner({ city: e.target.value }); clearErr('city'); }} autoComplete="address-level2" /></Field>
            <Field id="ap-prov" label="Province"><select className="select" id="ap-prov" value={o.province} onChange={(e) => setOwner({ province: e.target.value })} autoComplete="address-level1">{PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
            <Field id="ap-postal" label="Postal code" err={errs.postal_code}><input className="input" {...aria('ap-postal', errs.postal_code)} value={o.postal_code} onChange={(e) => { setOwner({ postal_code: e.target.value.toUpperCase() }); clearErr('postal_code'); }} autoComplete="postal-code" /></Field>
          </div>
          <CaptureNote reply={cap.reply} next="/list-your-car/apply" />
          <SavedAsYouType />
          {o.owner_type === 'individual' && (
            <div className="field-row">
              <Field id="ap-lic" label="Driver's licence number" err={errs.licence_number} hint="It goes on the registry forms. Never saved in a draft: enter it again if you come back later."><input className="input" {...aria('ap-lic', errs.licence_number, 'hint')} value={o.licence_number} onChange={(e) => { setOwner({ licence_number: e.target.value.toUpperCase() }); clearErr('licence_number'); }} placeholder="A1234-12345-12345" autoComplete="off" /></Field>
              <Field id="ap-dob" label="Date of birth" err={errs.date_of_birth}><DateInput className="input" type="date" {...aria('ap-dob', errs.date_of_birth)} value={o.date_of_birth} onChange={(e) => { setOwner({ date_of_birth: e.target.value }); clearErr('date_of_birth'); }} autoComplete="bday" /></Field>
            </div>
          )}
          <div className="field-row">
            <Field id="ap-hst" label="HST number" optional err={errs.hst_number} hint="With an HST number on file, HST is added to your payouts."><input className="input" {...aria('ap-hst', errs.hst_number, 'hint')} value={o.hst_number} onChange={(e) => { setOwner({ hst_number: e.target.value.toUpperCase() }); clearErr('hst_number'); }} placeholder="123456789RT0001" /></Field>
            <Field id="ap-ref" label="Who referred you" optional><input className="input" id="ap-ref" value={o.referred_by} onChange={(e) => setOwner({ referred_by: e.target.value })} /></Field>
          </div>
          <div className="ow-actions"><span /><button className="btn btn--primary btn--lg" type="button" onClick={nextFromOwner}>Continue to vehicles</button></div>
        </section>
      )}

      {s.started && s.step === 1 && (
        <section className="stack-lg" aria-label="Your vehicles">
          {s.vehicles.length > 1 || s.active < 0 ? (
            <ul className="ow-vlist">{s.vehicles.map((v, i) => (
              <li key={v.key} className={i === s.active ? 'is-on' : ''}>
                <span><b>{vName(v)}</b>{v.plate ? ` · ${v.plate.toUpperCase()}` : ''}</span>
                <span className="row">
                  {i !== s.active && <button type="button" className="btn btn--quiet btn--sm" onClick={() => { if (s.active >= 0 && !saveVehicle(s.active)) return; setS((x) => ({ ...x, active: i })); }}>Edit</button>}
                  <button type="button" className="btn btn--quiet btn--sm" onClick={() => setS((x) => ({ ...x, vehicles: x.vehicles.filter((_, k) => k !== i), active: x.active === i ? -1 : x.active > i ? x.active - 1 : x.active }))} aria-label={`Remove ${vName(v)}`}>Remove</button>
                </span>
              </li>))}</ul>
          ) : null}
          {s.active >= 0 && s.vehicles[s.active] && (() => {
            const i = s.active; const v = s.vehicles[i]!; const e = (k: string) => errs[`v${i}.${k}`]; const id = (k: string) => `ap-v${i}-${k}`;
            const set = (p: Partial<ApplyVehicle>, k?: string) => { setVehicle(i, p); if (k) clearErr(`v${i}.${k}`); };
            return (
              <div className="pt-card" data-testid="vehicle-editor">
                <h3 className="d4">Vehicle {i + 1}{v.make ? `: ${vName(v)}` : ''}</h3>
                {/* 0290: signed in, the permit photo fills the VIN, plate, colour, permit number and sticker expiry to check */}
                {signedIn && <PermitScan prefix="apply-permit" onRead={(r) => {
                  set({ ...(r.vin ? { vin: r.vin, decoded: false } : {}), ...(r.plate ? { plate: r.plate } : {}), ...(r.colour ? { colour: r.colour } : {}), ...(r.year && !r.vin ? { year: String(r.year) } : {}),
                    ...(r.permit_number ? { permit_number: r.permit_number } : {}), ...(r.sticker_expires_on ? { sticker_expires_on: r.sticker_expires_on } : {}) }, 'vin');
                  setVinMsg((m) => ({ ...m, [v.key]: '' }));
                }} note="Take a photo of the vehicle portion of your Ontario permit, flat and in good light: the VIN, plate and colour fill in for you to check. Bring the permit itself to the handover." />}
                <Field id={id('vin')} label="VIN" info="vin" err={e('vin')} hint={vinMsg[v.key] || vinMessage(vinState(v.vin)) || 'On the ownership permit and the driver\'s door frame. Your car\'s details come from it.'}>
                  <div className="ow-vin"><input className="input vin-input" {...aria(id('vin'), e('vin'), 'hint')} value={v.vin} onChange={(ev) => { set({ vin: ev.target.value.toUpperCase(), ...(cleanVin(ev.target.value) !== cleanVin(v.vin) ? { decoded: false } : {}) }, 'vin'); setVinMsg((m) => ({ ...m, [v.key]: '' })); }} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={24} data-testid="apply-vin" data-guide="apply-vin" /></div>
                  <VinScan prefix="apply" compact onVin={(vin) => set({ vin, decoded: false }, 'vin')} />
                </Field>
                {v.decoded && !v.editing ? (
                  <div className="vin-sum" data-testid="apply-vin-summary">
                    <p className="vin-sum__name"><b>{carName({ year: Number(v.year) || null, make: v.make, model: v.model, trim: v.trim })}</b> <button type="button" className="link" onClick={() => set({ editing: true })} data-testid="apply-vin-edit">Edit</button></p>
                    {v.details && <p className="small muted vin-sum__line">{v.details}</p>}
                  </div>
                ) : v.decoded ? (
                  <div className="stack" data-testid="apply-vin-edit-fields">
                    <div className="field-row field-row--3">
                      <Field id={id('year')} label="Year" err={e('year')}><input className="input" inputMode="numeric" {...aria(id('year'), e('year'))} value={v.year} onChange={(ev) => set({ year: ev.target.value.replace(/\D/g, '').slice(0, 4) }, 'year')} /></Field>
                      <Field id={id('make')} label="Make" err={e('make')}><input className="input" {...aria(id('make'), e('make'))} value={v.make} onChange={(ev) => set({ make: ev.target.value }, 'make')} /></Field>
                      <Field id={id('model')} label="Model" err={e('model')}><input className="input" {...aria(id('model'), e('model'))} value={v.model} onChange={(ev) => set({ model: ev.target.value }, 'model')} /></Field>
                    </div>
                    <div className="field-row field-row--3">
                      <Field id={id('trim')} label="Trim" optional><input className="input" id={id('trim')} value={v.trim} onChange={(ev) => set({ trim: ev.target.value })} /></Field>
                      <Field id={id('fuel')} label="Fuel" optional><select className="select" id={id('fuel')} value={v.fuel} onChange={(ev) => set({ fuel: ev.target.value })}><option value="">Choose</option>{FUELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                    </div>
                    <p className="small"><button type="button" className="link" onClick={() => set({ editing: false })}>Done</button></p>
                  </div>
                ) : (cleanVin(v.vin).length === 17 && vinMsg[v.key] !== 'Looking up your VIN' && (!!vinMsg[v.key] || !!v.make)) ? (
                  <YearMakeModel value={{ year: v.year, make: v.make, model: v.model }} onChange={(x) => { set({ year: x.year ?? '', make: x.make ?? '', model: x.model ?? '' }); ['year', 'make', 'model'].forEach((k) => clearErr(`v${i}.${k}`)); }}
                    prefix="apply" errs={{ year: e('year'), make: e('make'), model: e('model') }} />
                ) : (e('year') || e('make') || e('model')) ? <p className="error" role="alert">Enter the VIN: we fill in the year, make and model from it.</p> : null}
                {fleet ? (
                  <div className="stack" data-testid="apply-fleet-car">
                    <Field id={id('plate')} label="Plate" optional hint="Leave it empty if the car is not registered yet: you add it in your owner portal once it is." err={e('plate')}><input className="input" {...aria(id('plate'), e('plate'), 'hint')} value={v.plate} onChange={(ev) => set({ plate: ev.target.value.toUpperCase() }, 'plate')} autoCapitalize="characters" data-testid="apply-plate" /></Field>
                    <fieldset className={`field${e('lease_tier') ? ' has-error' : ''}`} style={{ border: 0, padding: 0, margin: 0 }} aria-describedby={`${id('tier')}-err`}>
                      <legend className="label">The car&apos;s tier</legend>
                      <div className="stack">{TIERS.map(([k, t, b]) => (
                        <label key={k} className="option"><input type="radio" name={id('tier')} checked={v.lease_tier === k} onChange={() => set({ lease_tier: k }, 'lease_tier')} data-testid={`apply-tier-${k}`} />
                          <span className="option__title">{t}{fleetFacts ? `, ${money(k === 'regular' ? fleetFacts.regular_cents : fleetFacts.troubled_cents)} a month` : ''}</span><span className="option__body">{b}</span></label>))}</div>
                      <p className="hint">Set now and locked: it does not change after you add the car. We check each car before it goes on the lease.</p>
                      <p className="error" role="alert" id={`${id('tier')}-err`}>{e('lease_tier') ?? ''}</p>
                    </fieldset>
                    {(() => {
                      const t: FleetTransfer = v.fleet_transfer ?? { registered_to: '', name: '', address: '', date: '' };
                      const setT = (x: Partial<FleetTransfer>, k: string) => set({ fleet_transfer: { ...t, ...x } }, k);
                      return (
                        <fieldset className={`field${e('registered_to') ? ' has-error' : ''}`} style={{ border: 0, padding: 0, margin: 0 }} data-testid="apply-registered-to">
                          <legend className="label">Who is the car registered to now?</legend>
                          <div className="stack">{REGISTERED_TO.map(([k, l, b]) => (
                            <label key={k} className="option"><input type="radio" name={id('reg')} checked={t.registered_to === k} onChange={() => setT({ registered_to: k }, 'registered_to')} data-testid={`apply-reg-${k}`} />
                              <span className="option__title">{l}</span><span className="option__body">{b}</span></label>))}</div>
                          <p className="error" role="alert">{e('registered_to') ?? ''}</p>
                          {(t.registered_to === 'officer' || t.registered_to === 'seller') && (
                            <div className="stack">
                              <div className="field-row">
                                <Field id={id('tname')} label={t.registered_to === 'seller' ? 'Seller\'s name, as on the ownership' : 'Name on the ownership now'} err={e('transfer_name')}><input className="input" {...aria(id('tname'), e('transfer_name'))} value={t.name} onChange={(ev) => setT({ name: ev.target.value }, 'transfer_name')} data-testid="apply-transfer-name" /></Field>
                                <Field id={id('tdate')} label={t.registered_to === 'seller' ? 'Sale date' : 'Transfer date'} err={e('transfer_date')}><DateInput className="input" type="date" {...aria(id('tdate'), e('transfer_date'))} value={t.date} onChange={(ev) => setT({ date: ev.target.value }, 'transfer_date')} data-testid="apply-transfer-date" /></Field>
                              </div>
                              <Field id={id('taddr')} label="Address on the ownership" err={e('transfer_address')}><input className="input" {...aria(id('taddr'), e('transfer_address'))} value={t.address} onChange={(ev) => setT({ address: ev.target.value }, 'transfer_address')} data-testid="apply-transfer-address" /></Field>
                            </div>
                          )}
                        </fieldset>
                      );
                    })()}
                    <p className="small muted">Ownership (registration) copy: upload it for this car in your owner portal, under Cars, once you submit. The ServiceOntario forms this car needs are filled in for you at once, in Documents.</p>
                  </div>
                ) : (<>
                <ColourSwatches value={v.colour} onChange={(c) => set({ colour: c }, 'colour')} prefix="apply" err={e('colour')} />
                <div className="field-row field-row--3">
                  <Field id={id('plate')} label="Plate" optional hint="Leave it empty if the car is not registered yet." err={e('plate')}><input className="input" {...aria(id('plate'), e('plate'), 'hint')} value={v.plate} onChange={(ev) => set({ plate: ev.target.value.toUpperCase() }, 'plate')} autoCapitalize="characters" /></Field>
                  <Field id={id('odo')} label="Odometer (km)" err={e('odometer_km')}><input className="input" inputMode="numeric" {...aria(id('odo'), e('odometer_km'))} value={v.odometer_km} onChange={(ev) => set({ odometer_km: ev.target.value.replace(/[^\d]/g, '') }, 'odometer_km')} /></Field>
                  <Field id={id('ins')} label="Current insurer" err={e('current_insurer')}><input className="input" {...aria(id('ins'), e('current_insurer'))} value={v.current_insurer} onChange={(ev) => set({ current_insurer: ev.target.value }, 'current_insurer')} /></Field>
                </div>
                <div className="field-row field-row--3">
                  <Field id={id('oil')} label="Next oil change due (km)" hint="On the oil change sticker on the windshield." err={e('next_oil_change_km')}><input className="input" inputMode="numeric" {...aria(id('oil'), e('next_oil_change_km'), 'hint')} value={v.next_oil_change_km ?? ''} onChange={(ev) => set({ next_oil_change_km: ev.target.value.replace(/[^\d]/g, '') }, 'next_oil_change_km')} data-testid="apply-next-oil" /></Field>
                </div>
                <Choice name={id('held')} legend="The ownership permit is in the name of" value={v.held_by} options={[['individual', 'Me personally'], ['corporation', 'My corporation']] as const} onChange={(x) => set({ held_by: x, onboarding_method: '' }, 'held_by')} err={e('held_by')} />
                <Choice name={id('title')} legend="The vehicle is" value={v.title_status} options={[['owned_outright', 'Owned outright'], ['financed', 'Financed'], ['leased', 'Leased']] as const} onChange={(x) => set({ title_status: x, onboarding_method: '', owners_lien: '' }, 'title_status')} err={e('title_status')} />
                {v.title_status && v.title_status !== 'owned_outright' && (
                  <div className="field-row">
                    <Field id={id('lender')} label={v.title_status === 'leased' ? 'Lease company' : 'Lender'} err={e('finance_party_name')}><input className="input" {...aria(id('lender'), e('finance_party_name'))} value={v.finance_party_name} onChange={(ev) => set({ finance_party_name: ev.target.value }, 'finance_party_name')} /></Field>
                    <Field id={id('acct')} label="Loan or lease account" optional><input className="input" id={id('acct')} value={v.finance_party_account} onChange={(ev) => set({ finance_party_account: ev.target.value })} /></Field>
                  </div>
                )}
                {v.title_status === 'leased' && <div className="ow-warn" role="note" data-testid="apply-leased-warning"><b>Leased car</b><span>{LEASED_NOT_ADVISED}</span></div>}
                <Choice name={id('brand')} legend="Has it ever been branded rebuilt, salvage or irreparable?" value={v.branded} options={[['no', 'No'], ['yes', 'Yes']] as const} onChange={(x) => set({ branded: x }, 'branded')} err={e('branded')} />
                {v.branded === 'yes' && <p className="ow-warn">A vehicle with a rebuilt, salvage or irreparable brand is not eligible (Enrollment Agreement 3.1). You can still submit your other vehicles.</p>}
                <Choice name={id('damage')} legend="Any open recall, or structural, flood or fire damage?" value={v.damage} options={[['no', 'No'], ['yes', 'Yes']] as const} onChange={(x) => set({ damage: x }, 'damage')} err={e('damage')} />
                {v.damage === 'yes' && <Field id={id('dmg')} label="What was it?" err={e('damage_details')}><textarea className="textarea" {...aria(id('dmg'), e('damage_details'))} value={v.damage_details} onChange={(ev) => set({ damage_details: ev.target.value }, 'damage_details')} /></Field>}
                </>)}
              </div>
            );
          })()}
          <div className="ow-actions">
            <button className="btn btn--ghost" type="button" onClick={() => go(0)}>Back</button>
            <button className="btn btn--ghost" type="button" onClick={addVehicle}>Add another vehicle</button>
            <><button className="btn btn--primary btn--lg" type="button" onClick={nextFromVehicles} disabled={!s.vehicles.length} aria-describedby="why-applywizard-477">Continue</button><WhyDisabled id="why-applywizard-477" why={((!s.vehicles.length)) ? 'Add the vehicles first' : null} /></>
          </div>
          {!ownerOnFile && (
            <p className="small" data-testid="apply-later-row">No car to add right now? <button type="button" className="btn btn--quiet btn--sm" onClick={addLater} data-testid="apply-later">I&apos;ll add my car later</button>
              <span className="muted"> Your owner account opens now; add your first car from your owner portal when you are ready.</span></p>
          )}
        </section>
      )}

      {s.started && s.step === 2 && (
        <section className="stack-lg" aria-label="How it will work">
          {s.vehicles.map((v, i) => {
            const e = (k: string) => errs[`v${i}.${k}`]; const set = (p: Partial<ApplyVehicle>, k?: string) => { setVehicle(i, p); if (k) clearErr(`v${i}.${k}`); };
            const opts = optsFor(v);
            const chosen = opts?.find((x) => x.method === v.onboarding_method) ?? null;
            const estimate = chosen ? (v.owners_lien === 'elect' && chosen.estimate_with_lien_cents ? chosen.estimate_with_lien_cents : chosen.estimate_cents) : null;
            return (
              <div key={v.key} className="pt-card" data-testid="plan-vehicle">
                <h3 className="d4">{vName(v)}</h3>
                <fieldset className={`field${e('management_mode') ? ' has-error' : ''}`} style={{ border: 0, padding: 0, margin: 0 }}>
                  <legend className="label">How do you want it rented?</legend>
                  <div className="ow-compare">{MODES.map((m) => (
                    <label key={m.v} className="option"><input type="radio" name={`ap-mode-${i}`} value={m.v} checked={v.management_mode === m.v} onChange={() => set({ management_mode: m.v, onboarding_method: m.v === 'turo_only' ? 'none' : '' }, 'management_mode')} />
                      <span className="option__title">{m.t}</span><span className="option__body">{m.b.replace('{payout}', facts.payout_day_text ?? 'payout day')}</span></label>))}</div>
                  <p className="error" role="alert">{e('management_mode') ?? ''}</p>
                </fieldset>
                {v.management_mode !== 'turo_only' && (
                  <fieldset className={`field${e('onboarding_method') ? ' has-error' : ''}`} style={{ border: 0, padding: 0, margin: 0 }}>
                    <legend className="label">How the registration works</legend>
                    {!opts ? <div className="skeleton sk-line" aria-hidden="true" /> : opts.length === 0 ? <p className="small">No method is open for this combination. Call us and we will look at it with you.</p> : (
                      <div className="stack">{opts.map((m) => (
                        <label key={m.method} className="option"><input type="radio" name={`ap-method-${i}`} value={m.method} checked={v.onboarding_method === m.method} onChange={() => set({ onboarding_method: m.method }, 'onboarding_method')} />
                          <span className="option__title">{m.label}{m.recommended ? ' (recommended)' : ''}</span>
                          <span className="option__body">About {money(m.estimate_cents)}{m.plus_tax ? ' plus any tax' : ''}, paid by you to the registry and inspection station. {m.government_forms.length ? `Forms: ${m.government_forms.join(', ')}.` : m.sign_back_on_permit ? 'You sign the back of the ownership permit.' : ''}</span></label>))}</div>
                    )}
                    <p className="error" role="alert">{e('onboarding_method') ?? ''}</p>
                  </fieldset>
                )}
                {chosen?.estimate_with_lien_cents && <Choice name={`ap-lien-${i}`} legend="Register an Owner's Lien on the vehicle (optional, about $10)?" value={v.owners_lien} options={[['elect', 'Yes, register it'], ['decline', 'No']] as const} onChange={(x) => set({ owners_lien: x })} />}
                {v.onboarding_method === 'lease_new_owner_corporation' && <Field id={`ap-newcorp-${i}`} label="Proposed name of your new corporation" err={e('new_corporation_name')} hint='Or type "numbered".'><input className="input" {...aria(`ap-newcorp-${i}`, e('new_corporation_name'), 'hint')} value={v.new_corporation_name} onChange={(ev) => set({ new_corporation_name: ev.target.value }, 'new_corporation_name')} /></Field>}
                {v.title_status && v.title_status !== 'owned_outright' && (
                  <fieldset className={`field${e('finance_permission') ? ' has-error' : ''}`} style={{ border: 0, padding: 0, margin: 0 }}>
                    <legend className="label">Permission from your {v.title_status === 'leased' ? 'lease company' : 'lender'}</legend>
                    <div className="stack">
                      {([['attached', 'I have it in writing', 'Send it to us with your ownership permit.'], ['not_obtained', 'I do not have it yet', 'We help you ask for it before the registry visit.'], ['proceed', 'I will proceed without it', 'Read the warning below first.']] as const).map(([k, t, b]) => (
                        <label key={k} className="option"><input type="radio" name={`ap-perm-${i}`} checked={v.finance_permission === k} onChange={() => set({ finance_permission: k }, 'finance_permission')} /><span className="option__title">{t}</span><span className="option__body">{b}</span></label>))}
                    </div>
                    <p className="error" role="alert">{e('finance_permission') ?? ''}</p>
                    {v.finance_permission === 'proceed' && <div className="ow-warn" role="note"><b>Form C warning</b><span>Moving the registration of a financed or leased vehicle without written permission may breach your loan or lease. Your lender may demand the full balance or repossess the vehicle, and its insurance terms may be affected. You bear every consequence. You sign Form C, on paper with a witness, to confirm this before anything changes at the registry.</span></div>}
                  </fieldset>
                )}
                {(v.management_mode === 'turo_only' || chosen) && (
                  <div className="ow-estimate" data-testid="estimate">
                    <b>What it costs to start</b>
                    {v.management_mode === 'turo_only' ? <p>Turo-Only: no registry change, no Fees and no upfront invoice.</p> : <>
                      <dl className="pt-dl pt-dl--money">
                        <div><dt>Registry, inspection and appraisal estimate (you pay them directly)</dt><dd>{money(estimate)}{chosen?.plus_tax ? ' + tax' : ''}</dd></div>
                        {tier && v.management_mode && <div><dt>CarmaCars upfront: first and last month&apos;s Insurance Fee, before HST</dt><dd>{money(2 * tier.insurance_fee_cents)}</dd></div>}
                        {facts.trackers_available && tier && <div><dt>Tracker Install Fee, its own invoice, before HST</dt><dd>{money(facts.install_fee_cents)}</dd></div>}
                      </dl>
                      {!facts.trackers_available && <p className="small">A {money(facts.install_fee_cents)} Tracker Install Fee applies when trackers become available. We bill it then, on its own invoice.</p>}
                      <p className="small"><b>You pay registry fees, the safety inspection and the appraisal directly to ServiceOntario, the inspection station and the appraiser. CarmaCars does not collect them. Amounts are estimates and may vary.</b> Any tax is calculated on the appraised value at the registry counter. Safety repairs are extra.</p>
                    </>}
                  </div>
                )}
              </div>
            );
          })}
          {tier && <p className="small muted">Standard terms for {count} vehicle{count === 1 ? '' : 's'}: {money(tier.insurance_fee_cents)} Insurance Fee a month per vehicle (no HST on insurance){facts.trackers_available ? ` and ${money(tier.tracker_fee_cents)} Tracker Fee a month, plus HST` : ''}; {pct(tier.revenue_share_bps)} Revenue Share on Managed vehicles. We confirm each vehicle&apos;s terms in its Vehicle Schedule.</p>}
          <div className="ow-actions">
            <button className="btn btn--ghost" type="button" onClick={() => go(1)}>Back</button>
            <button className="btn btn--primary btn--lg" type="button" onClick={nextFromPlan}>Review</button>
          </div>
        </section>
      )}

      {s.started && s.step === 3 && (
        <form className="stack-lg" noValidate onSubmit={submit} aria-label="Review and submit">
          <section className="pt-card" aria-label="You">
            <div className="pt-card__head"><h3 className="d4">{[o.first_name, o.middle_name, o.last_name].filter(Boolean).join(' ')}</h3><button type="button" className="btn btn--quiet btn--sm" onClick={() => go(0)}>Edit</button></div>
            <p className="small">{o.owner_type === 'corporation' ? `For ${o.corporation_name} (no. ${o.corporation_number}), ${fleet ? `fleet supplier, signed by ${o.signing_officer_name || [o.first_name, o.last_name].filter(Boolean).join(' ')}, ` : ''}as ${o.signing_officer_title}. ` : ''}{[o.address_line1, o.address_line2, o.city, o.province, o.postal_code].filter(Boolean).join(', ')}. {o.email}, {o.phone}.</p>
            {o.owner_type === 'individual' && !o.licence_number && <p className="ow-warn">Enter your driver&apos;s licence number again in step 1 (it is never kept in a saved draft).</p>}
          </section>
          {s.later && !s.vehicles.length && (
            <section className="pt-card" aria-label="Your car" data-testid="apply-review-later">
              <div className="pt-card__head"><h3 className="d4">No car yet</h3><button type="button" className="btn btn--quiet btn--sm" onClick={addCarNow}>Add a car now</button></div>
              <p className="small">Your owner account opens with this step. Add your first car from your owner portal whenever you are ready: we set its terms then.</p>
            </section>
          )}
          {s.vehicles.map((v, i) => (
            <section key={v.key} className="pt-card" aria-label={vName(v)}>
              <div className="pt-card__head"><h3 className="d4">{vName(v)}</h3><button type="button" className="btn btn--quiet btn--sm" onClick={() => { setS((x) => ({ ...x, active: i })); go(1); }}>Edit</button></div>
              {fleet ? <p className="small" data-testid="apply-review-fleet">{cleanVin(v.vin)} · {v.plate.toUpperCase()} · {v.lease_tier === 'troubled' ? 'Troubled' : 'Regular'}{fleetFacts ? `, ${money(v.lease_tier === 'troubled' ? fleetFacts.troubled_cents : fleetFacts.regular_cents)} a month` : ''} · {v.fleet_transfer?.registered_to === 'corporation' ? 'registered to your corporation' : v.fleet_transfer?.registered_to === 'seller' ? `bought from ${v.fleet_transfer.name}` : `moving in from ${v.fleet_transfer?.name ?? ''}`}</p>
                : <p className="small">{cleanVin(v.vin)} · {v.plate.toUpperCase()} · {v.colour} · {Number(v.odometer_km || 0).toLocaleString('en-CA')} km · next oil change at {Number(v.next_oil_change_km || 0).toLocaleString('en-CA')} km · {MODES.find((m) => m.v === v.management_mode)?.t}{v.onboarding_method && v.onboarding_method !== 'none' ? ` · ${optsFor(v)?.find((m) => m.method === v.onboarding_method)?.label ?? v.onboarding_method.replace(/_/g, ' ')}` : ''}</p>}
            </section>
          ))}
          {!signedIn && (
            <section className="pt-card" aria-label="Your owner account">
              <h3 className="d4">Your owner account</h3>
              <p className="small">You sign in with {o.email} to follow each vehicle, sign your agreements and pay your invoices.</p>
              <Field id="ap-pw" label="Choose a password" err={errs.password} hint="At least 10 characters."><PasswordInput className="input" {...aria('ap-pw', errs.password, 'hint')} value={password} onChange={(e) => { setPassword(e.target.value); clearErr('password'); }} autoComplete="new-password" /></Field>
              <p className="small muted">Already have an account? <Link href={`/sign-in?next=${encodeURIComponent('/list-your-car/apply')}`}>Sign in</Link> and your answers are kept.</p>
            </section>
          )}
          <p className="small muted">{fleet ? 'By submitting you confirm the answers are true. You pay CarmaCars nothing, now or later. We check each car, then you sign your Fleet Supplier Lease Agreement in your owner portal.' : 'By submitting you confirm the answers are true. Nothing is charged now. We set the terms for each vehicle, then you sign and pay the upfront invoice in your owner portal.'}</p>
          <Turnstile action="owner_application" />
          {problem && <p className="alert alert--error" role="alert"><span>{problem}</span></p>}
          <div className="ow-actions">
            <button className="btn btn--ghost" type="button" onClick={() => go(s.later && !s.vehicles.length ? 1 : fleet ? 1 : 2)}>Back</button>
            <button className="btn btn--primary btn--lg" type="submit" disabled={busy}>{busy ? 'Sending' : s.later && !s.vehicles.length ? 'Open my owner account' : 'Submit application'}</button>
          </div>
        </form>
      )}

      <details className="pt-card">
        <summary className="link">Continue on another device</summary>
        <div className="stack">
          <p className="small">We email you a link that opens these answers on your phone or computer. It works once, for 24 hours.</p>
          <div className="ow-vin">
            <input className="input" type="email" aria-label="Email for the link" value={resumeEmail} onChange={(e) => setResumeEmail(e.target.value)} autoComplete="email" />
            <button type="button" className="btn btn--ghost" onClick={() => void sendLink()}>Email me a link</button>
          </div>
          {resumeMsg && <p className="small" role="status">{resumeMsg}</p>}
        </div>
      </details>
    </div>
  );
}
