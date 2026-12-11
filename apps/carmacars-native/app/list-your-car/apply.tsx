import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { money } from '@/logic/format';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Busy, Button, Card, Chip, Failed, Field, H1, H2, Notice, Row, Screen, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { BOT_CHECK_FAILED, useBotCheck } from '@/ui/shell';
import { as, LinkText } from '@/ui/owner-cars';
import { APPLY, APPLY_PAGE, BRANDED_NOT_ELIGIBLE, blankVehicle, cleanVin, FORM_C_WARNING, FUELS, isFleet, LEASED_NOT_ADVISED, MODES, ownerErrors, PERMISSIONS, planErrors, PROVINCES, REGISTERED_TO, startErrors, STEPS, TIERS, vehicleErrors,
  type ApplyOwner, type ApplyState, type ApplyVehicle, type FleetTransfer } from '../../../../web/src/features/app-words/owner-apply.ts';
import { carName, COLOURS, detailLine, MAKES, vinMessage, vinState, yearChoices, type DecodedCar } from '../../../../web/src/features/vin/vin.ts';

// The owner application (/list-your-car/apply, web features/owner/ApplyWizard.tsx): the start (name, mobile, email and
// the car), about you, each vehicle, how each will work, then review and submit through the site's own server action
// (owner.applySubmit runs submitApplication). The rules and the words are the site's own (app-words/owner-apply.ts).
// Signed in, every change is saved to the account's draft as on the site; signed out, the answers stay on this screen.
interface Facts { install_fee_cents: number; trackers_available: boolean; payout_day_text?: string; grid: Array<{ min_vehicles: number; max_vehicles: number | null; insurance_fee_cents: number; tracker_fee_cents: number; revenue_share_bps: number }> }
interface Start { initial: ApplyState; facts: Facts; signedIn: boolean; ownerOnFile: boolean; fleetOnFile: boolean; fleetFacts: { regular_cents: number; troubled_cents: number } | null; resumed: number | null }
interface MethodOption { method: string; label: string; recommended: boolean; estimate_cents: number; estimate_with_lien_cents: number | null; plus_tax: boolean; government_forms: string[]; sign_back_on_permit: boolean }
interface Done { applicationNumber: string; vehicles: number; declined: number; checkEmail?: boolean; confirmEmail?: string; accountOnly?: boolean; fleet?: boolean }
type Errs = Record<string, string>;
const uid = () => Math.random().toString(36).slice(2, 10);
const vName = (v: ApplyVehicle) => [v.year, v.make, v.model].filter(Boolean).join(' ') || 'New vehicle';
const pct = (bps: number) => `${+(bps / 100).toFixed(2)}%`;

/** A choice of a few: chips in a row (the site's segmented radios). */
function Choice<T extends string>({ legend, value, options, onChange, err, testID }: { legend: string; value: T | ''; options: ReadonlyArray<readonly [T, string]>; onChange: (v: T) => void; err?: string; testID?: string }) {
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{legend}</Text>
      <Wrap>{options.map(([v, l]) => <Chip key={v} label={l} on={value === v} onPress={() => onChange(v)} testID={testID ? `${testID}-${v}` : undefined} />)}</Wrap>
      {err ? <Text style={[type.small, { color: color.red }]}>{err}</Text> : null}
    </View>
  );
}
/** A choice with a sentence each (the site's option cards). */
function Option({ title, body, on, onPress, testID }: { title: string; body?: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={onPress} testID={testID}
      style={{ borderWidth: 1.5, borderColor: on ? color.red : color.line, backgroundColor: on ? color.redSoft : color.white, borderRadius: radius.md, padding: space.md, marginBottom: space.sm }}>
      <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{title}</Text>
      {body ? <Small>{body}</Small> : null}
    </Pressable>
  );
}
const Legend = ({ children, err }: { children: ReactNode; err?: string }) => (
  <View style={{ marginBottom: space.xs }}><Text style={type.label}>{children}</Text>{err ? <Text style={[type.small, { color: color.red }]}>{err}</Text> : null}</View>
);

/** Year, make and model from lists (the site's YearMakeModel): the models of a make and year come from the server. */
function YearMakeModel({ value, onChange, errs }: { value: { year: string; make: string; model: string }; onChange: (v: { year: string; make: string; model: string }) => void; errs: { year?: string; make?: string; model?: string } }) {
  const { api } = useApp();
  const [models, setModels] = useState<string[] | null>(null);
  const years = yearChoices();
  useEffect(() => {
    setModels(null);
    const y = Number(value.year);
    if (!value.make || !(y >= 1980)) return;
    void api.call('owner.applyModels', { body: { make: value.make, year: y } }).then((r) => setModels(r.ok ? (r.data as string[]) : []));
  }, [api, value.make, value.year]);
  const makeMatches = value.make && !MAKES.includes(value.make) ? MAKES.filter((m) => m.toLowerCase().startsWith(value.make.toLowerCase())).slice(0, 8) : [];
  return (
    <View testID="apply-ymm">
      <Field label="Year" value={value.year} onChangeText={(t) => onChange({ ...value, year: t.replace(/\D/g, '').slice(0, 4) })} keyboardType="number-pad" error={errs.year} help={`${years[years.length - 1]} to ${years[0]}`} testID="apply-year" />
      <Field label="Make" value={value.make} onChangeText={(t) => onChange({ ...value, make: t, model: '' })} error={errs.make} autoCorrect={false} testID="apply-make" />
      {makeMatches.length ? <Wrap style={{ marginBottom: space.md }}>{makeMatches.map((m) => <Chip key={m} label={m} on={false} onPress={() => onChange({ ...value, make: m, model: '' })} />)}</Wrap> : null}
      <Field label="Model" value={value.model} onChangeText={(t) => onChange({ ...value, model: t })} error={errs.model} autoCorrect={false} testID="apply-model" />
      {models && models.length ? <Wrap style={{ marginBottom: space.md }}>{models.filter((m) => !value.model || m.toLowerCase().includes(value.model.toLowerCase())).slice(0, 12).map((m) => <Chip key={m} label={m} on={m === value.model} onPress={() => onChange({ ...value, model: m })} />)}</Wrap> : null}
    </View>
  );
}

function Swatches({ value, onChange, err }: { value: string; onChange: (c: string) => void; err?: string }) {
  return (
    <View style={{ marginBottom: space.md }} testID="apply-colour">
      <Legend err={err}>Colour</Legend>
      <Wrap>{COLOURS.map((c) => (
        <Pressable key={c.name} accessibilityRole="radio" accessibilityLabel={c.name} accessibilityState={{ checked: value === c.name }} onPress={() => onChange(c.name)} style={{ alignItems: 'center', width: 58 }}>
          <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.hex, borderWidth: value === c.name ? 3 : 1, borderColor: value === c.name ? color.red : color.line }} />
          <Text style={[type.small, { fontSize: 11 }]}>{c.name}</Text>
        </Pressable>))}
      </Wrap>
    </View>
  );
}

export default function Apply() {
  const { api } = useApp();
  const q = useLocalSearchParams<Record<string, string>>();
  const query = Object.fromEntries(['year', 'make', 'model', 'vin', 'est', 'route', 'invite'].filter((k) => q[k]).map((k) => [k, String(q[k])]));
  const start = useLoad<Start>(`owner.applyStart:${JSON.stringify(query)}`, () => as<Start>(api.call('owner.applyStart', { query })));
  const head = <Stack.Screen options={{ title: APPLY_PAGE.title }} />;
  if (start.loading) return <>{head}<Busy label="Loading the application" rows={4} /></>;
  if (!start.data) return <>{head}<Failed message={start.error ?? 'The application could not be loaded.'} onRetry={start.reload} /></>;
  return <Wizard key={start.data.signedIn ? 'in' : 'out'} start={start.data} expired={!!q.expired} />;
}

function Wizard({ start, expired }: { start: Start; expired: boolean }) {
  const { api } = useApp();
  const router = useRouter();
  const bot = useBotCheck();
  const { facts, signedIn, ownerOnFile, fleetOnFile, fleetFacts } = start;
  const [s, setS] = useState<ApplyState>(start.initial);
  const [errs, setErrs] = useState<Errs>({});
  const [saved, setSaved] = useState<{ at: string | null; state: 'idle' | 'saving' | 'saved' | 'error' }>({ at: null, state: 'idle' });
  const [options, setOptions] = useState<Record<string, MethodOption[]>>({});
  const [vinMsg, setVinMsg] = useState<Record<string, string>>({});
  const [password, setPassword] = useState('');
  const [resumeEmail, setResumeEmail] = useState(start.initial.owner.email);
  const [resumeMsg, setResumeMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [by, setBy] = useState<'vin' | 'ymm'>(start.initial.vehicles[0]?.vin || !start.initial.vehicles[0]?.make ? 'vin' : 'ymm');
  const first = useRef(true);
  const asked = useRef<Record<string, string>>({});

  // signed in: autosave to the account's draft, 1.2 s after the last change (the site's own saveApplyDraft)
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (done || !signedIn) return;
    const t = setTimeout(() => {
      setSaved((x) => ({ ...x, state: 'saving' }));
      void api.call('owner.applySave', { body: { state: s as never } }).then((r) => setSaved(r.ok ? { at: (r.data as { savedAt: string }).savedAt, state: 'saved' } : { at: null, state: 'error' }));
    }, 1200);
    return () => clearTimeout(t);
  }, [s, done, signedIn, api]);

  const o = s.owner;
  const fleet = fleetOnFile || isFleet(o);
  const setOwner = (p: Partial<ApplyOwner>) => setS((x) => ({ ...x, owner: { ...x.owner, ...p } }));
  const setVehicle = (i: number, p: Partial<ApplyVehicle>) => setS((x) => ({ ...x, vehicles: x.vehicles.map((v, k) => (k === i ? { ...v, ...p } : v)) }));
  const clearErr = (k: string) => setErrs((e) => (e[k] ? { ...e, [k]: '' } : e));
  const go = (step: number) => { setErrs({}); setProblem(null); setS((x) => ({ ...x, step })); };
  const firstErr = Object.values(errs).find(Boolean) ?? null;

  // the registration methods open for each car's combination (the site's methodOptions)
  useEffect(() => {
    if (s.step !== 2) return;
    s.vehicles.forEach((v) => {
      if (!v.held_by || !v.title_status || !v.management_mode) return;
      const key = `${v.held_by}:${v.title_status}:${v.management_mode}`;
      if (options[key]) return;
      void api.call('owner.applyMethods', { body: { held_by: v.held_by, title_status: v.title_status, mode: v.management_mode } }).then((r) => { if (r.ok) setOptions((x) => ({ ...x, [key]: r.data as MethodOption[] })); });
    });
  }, [s.step, s.vehicles, options, api]);
  const optsFor = (v: ApplyVehicle) => options[`${v.held_by}:${v.title_status}:${v.management_mode}`] ?? null;

  const nextFromOwner = () => {
    const e = ownerErrors(o);
    setErrs(e);
    if (Object.keys(e).length) return;
    if (!s.vehicles.length) setS((x) => ({ ...x, vehicles: [blankVehicle(uid())], active: 0 }));
    go(1);
  };
  const vehicleErr = (i: number) => vehicleErrors(s.vehicles[i]!, o.owner_type, fleet);
  const saveVehicle = (i: number): boolean => {
    const e = vehicleErr(i);
    setErrs(Object.fromEntries(Object.entries(e).map(([k, v]) => [`v${i}.${k}`, v])));
    return !Object.keys(e).length;
  };
  const addVehicle = () => { if (s.active >= 0 && !saveVehicle(s.active)) return; setS((x) => ({ ...x, later: false, vehicles: [...x.vehicles, blankVehicle(uid())], active: x.vehicles.length })); };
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
    if (!Object.keys(e).length) go(3);
  };

  // the VIN looked up at the 17th character: the details fill themselves (the site's lookupVin)
  const checkVin = async (i: number) => {
    const v = s.vehicles[i]!;
    const vin = cleanVin(v.vin);
    asked.current[v.key] = vin;
    setVinMsg((m) => ({ ...m, [v.key]: APPLY.lookingUp }));
    const r = await api.call('owner.applyVin', { body: { vin } });
    if (asked.current[v.key] !== vin) return;
    if (!r.ok) { setVinMsg((m) => ({ ...m, [v.key]: '' })); setErrs((e) => ({ ...e, [`v${i}.vin`]: r.message })); return; }
    clearErr(`v${i}.vin`);
    const res = r.data as { decode: (DecodedCar & { fuel: string | null }) | null; check_ok: boolean };
    const d = res.decode;
    const warn = res.check_ok ? '' : APPLY.checkDigit;
    if (d && d.make) {
      setVehicle(i, { vin, year: String(d.year ?? ''), make: d.make ?? '', model: d.model ?? '', trim: d.trim ?? '', fuel: d.fuel ?? '', decoded: true, editing: false, details: detailLine(d) });
      ['year', 'make', 'model'].forEach((k) => clearErr(`v${i}.${k}`));
      setVinMsg((m) => ({ ...m, [v.key]: `${APPLY.found}${warn}` }));
    } else {
      setVehicle(i, { vin, decoded: false, details: '' });
      setVinMsg((m) => ({ ...m, [v.key]: `${APPLY.notFound}${warn}` }));
    }
  };
  const activeVin = s.active >= 0 ? cleanVin(s.vehicles[s.active]?.vin ?? '') : '';
  useEffect(() => {
    if (s.step !== 1) return;
    const v = s.active >= 0 ? s.vehicles[s.active] : null;
    if (!v) return;
    const st = vinState(v.vin);
    if (st.kind !== 'ok' && st.kind !== 'check_digit') return;
    if (asked.current[v.key] === st.vin) return;
    if (asked.current[v.key] === undefined && (v.decoded || v.make)) { asked.current[v.key] = st.vin; return; }
    void checkVin(s.active);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVin, s.active, s.step]);

  const v0 = s.vehicles[0];
  const setV0 = (p: Partial<ApplyVehicle>) => setS((x) => ({ ...x, vehicles: x.vehicles.length ? x.vehicles.map((v, k) => (k === 0 ? { ...v, ...p } : v)) : [{ ...blankVehicle(uid()), ...p }], active: x.vehicles.length ? x.active : 0 }));
  const begin = (later = false) => {
    const e = startErrors(o, v0, later ? 'later' : by);
    setErrs(e);
    if (Object.keys(e).length) return;
    setS((x) => ({ ...x, started: true, ...(by === 'vin' && v0 ? { vehicles: x.vehicles.map((v, k) => (k === 0 ? { ...v, vin: cleanVin(v.vin), decoded: false } : v)) } : {}) }));
    go(0);
  };

  const submit = async () => {
    setProblem(null);
    if (!signedIn && password.length < 10) { setErrs({ password: 'Choose a password of at least 10 characters.' }); return; }
    setBusy(true);
    const send = async () => {
      const token = await bot.ask();
      if (token === null) return null;
      return api.call('owner.applySubmit', { body: { state: s as never, password, turnstile: token || undefined } });
    };
    let r = await send();
    // a token refused (expired or already used): one more try with a new one, as the site does
    if (r && !r.ok && r.code === 'turnstile') r = await send();
    setBusy(false);
    if (!r) { setProblem(BOT_CHECK_FAILED); return; }
    if (r.ok) { setDone(r.data as Done); return; }
    setProblem(r.message);
    if (r.fieldErrors) {
      setErrs(r.fieldErrors);
      const k = Object.keys(r.fieldErrors)[0] ?? '';
      const step = /^v\d+\.(management_mode|onboarding_method|finance_permission|new_corporation_name)$/.test(k) ? 2 : /^v\d+\./.test(k) ? 1 : k === 'password' ? 3 : 0;
      if (step !== 3) setS((x) => ({ ...x, step, active: step === 1 ? Number(k.slice(1, k.indexOf('.'))) : x.active }));
    }
  };
  const sendLink = async () => {
    setResumeMsg(null);
    const r = await api.call('owner.applyLink', { body: { email: resumeEmail } });
    setResumeMsg(r.ok ? APPLY.resumeSent(resumeEmail) : r.message);
  };

  const count = s.vehicles.length;
  const tier = facts.grid.find((g) => count >= g.min_vehicles && (g.max_vehicles === null || count <= g.max_vehicles)) ?? facts.grid[0];

  if (done) {
    return (
      <Screen testID="apply-done">
        <Stack.Screen options={{ title: APPLY_PAGE.title }} />
        <Appear>
          <Text style={[type.eyebrow, { color: color.red }]}>{done.accountOnly ? 'Owner account' : 'Application'} {done.applicationNumber}</Text>
          <H1>{done.accountOnly ? APPLY.doneAccount : APPLY.doneApp}</H1>
          <Text style={type.body}>{done.accountOnly ? APPLY.doneAccountBody : done.fleet ? APPLY.doneFleet(done.vehicles) : APPLY.doneBody(done.vehicles - done.declined)}</Text>
          {done.declined > 0 ? <Notice tone="warn">{APPLY.declined(done.declined)}</Notice> : null}
          {done.checkEmail ? <Notice testID="apply-check-email">{APPLY.checkEmail}</Notice>
            : done.confirmEmail ? <Notice title="One more step">{APPLY.confirmEmail(done.confirmEmail)}</Notice>
            : signedIn ? <Button label={APPLY.goPortal} onPress={() => router.replace(`/owner?${done.accountOnly ? 'account' : 'applied'}=1` as never)} style={{ marginTop: space.lg }} testID="apply-go-portal" />
            : <Button label="Sign in" onPress={() => router.replace('/sign-in' as never)} style={{ marginTop: space.lg }} testID="apply-sign-in" />}
        </Appear>
      </Screen>
    );
  }

  const savedText = !signedIn ? null : saved.state === 'saving' ? APPLY.saving : saved.state === 'saved' && saved.at ? `Saved ${new Date(saved.at).toLocaleTimeString('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' })}` : saved.state === 'error' ? APPLY.notSaved : APPLY.savedAsYouGo;
  const at = s.started ? s.step + 1 : 0;
  const stepNames = ['Start', ...STEPS] as string[];
  const errLine = firstErr ? <Notice tone="bad">{firstErr}</Notice> : null;

  return (
    <Screen testID="apply">
      <Stack.Screen options={{ title: APPLY_PAGE.title }} />
      <H1>{APPLY_PAGE.title}</H1>
      <Small style={{ marginBottom: space.sm }}>{APPLY_PAGE.lead}</Small>
      {start.resumed !== null ? <Notice testID="resumed">{APPLY_PAGE.resumed(start.resumed)}</Notice> : null}
      {expired ? <Notice tone="bad">{APPLY_PAGE.expired}</Notice> : null}

      <Row style={{ marginVertical: space.md, gap: 4 }} >
        {stepNames.map((t, i) => (fleet && i === 3 ? null : (
          <View key={t} accessibilityLabel={`${i + 1}. ${t}`} accessibilityState={{ selected: i === at }} style={{ flex: 1 }}>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: i < at ? color.black : i === at ? color.red : color.line }} />
            {i === at ? <Text style={[type.small, { color: color.ink, fontFamily: font.semi }]}>{i + 1}. {t}</Text> : null}
          </View>)))}
      </Row>
      <Row style={{ justifyContent: 'space-between' }}>
        <H2 style={{ marginTop: 0, flex: 1 }}>{s.started ? STEPS[s.step] : APPLY.startTitle}</H2>
        {savedText ? <Small testID="autosave">{savedText}</Small> : null}
      </Row>

      {!s.started ? (
        <Card testID="apply-start">
          <Small style={{ marginBottom: space.sm }}>{APPLY.startLead}</Small>
          {s.calc?.estimate_cents ? <Notice testID="apply-calc">{APPLY.calc(money(s.calc.estimate_cents), s.calc.make ? [s.calc.year, s.calc.make, s.calc.model].filter(Boolean).join(' ') : '')}</Notice> : null}
          <Field label="First name" value={o.first_name} onChangeText={(t) => { setOwner({ first_name: t }); clearErr('first_name'); }} error={errs.first_name} autoComplete="given-name" testID="apply-first" />
          <Field label="Last name" value={o.last_name} onChangeText={(t) => { setOwner({ last_name: t }); clearErr('last_name'); }} error={errs.last_name} autoComplete="family-name" testID="apply-last" />
          <Field label="Mobile" value={o.phone} onChangeText={(t) => { setOwner({ phone: t }); clearErr('phone'); }} error={errs.phone} keyboardType="phone-pad" autoComplete="tel" testID="apply-phone" />
          <Field label="Email" value={o.email} onChangeText={(t) => { setOwner({ email: t }); setResumeEmail(t); clearErr('email'); }} error={errs.email} keyboardType="email-address" autoCapitalize="none" autoComplete="email" editable={!(signedIn && !!start.initial.owner.email)} testID="apply-email" />
          <Choice legend="Your car" value={by} options={[['vin', 'I have the VIN'], ['ymm', 'Year, make and model']] as const} onChange={(x) => { setBy(x); setErrs({}); }} testID="apply-by" />
          {by === 'vin' ? (
            <Field label="VIN" value={v0?.vin ?? ''} onChangeText={(t) => { setV0({ vin: t.toUpperCase(), decoded: false }); clearErr('vin'); }} error={errs.vin} help={vinMessage(vinState(v0?.vin ?? '')) ?? APPLY.vinStartHint} autoCapitalize="characters" autoCorrect={false} maxLength={24} testID="apply-start-vin" />
          ) : (
            <YearMakeModel value={{ year: v0?.year ?? '', make: v0?.make ?? '', model: v0?.model ?? '' }} errs={{ year: errs.year, make: errs.make, model: errs.model }}
              onChange={(x) => { setV0({ year: x.year, make: x.make, model: x.model }); ['year', 'make', 'model'].forEach(clearErr); }} />
          )}
          {errLine}
          <Button label="Continue" onPress={() => begin()} testID="apply-start-next" />
          <Button label="Add my car later" variant="ghost" onPress={() => begin(true)} testID="apply-start-later" />
        </Card>
      ) : null}

      {s.started && s.step === 0 ? (
        <Card testID="apply-you-step">
          {ownerOnFile ? <Notice>{APPLY.ownerOnFile}</Notice> : null}
          {fleetOnFile ? <Notice testID="apply-fleet-on-file">{APPLY.fleetOnFile}</Notice>
            : <Choice legend="I am enrolling as" value={o.owner_type} options={[['individual', 'An individual'], ['corporation', 'A corporation']] as const} onChange={(v) => { setOwner({ owner_type: v, ...(v === 'individual' ? { route: '' } : {}) }); clearErr('owner_type'); }} err={errs.owner_type} testID="apply-type" />}
          {o.owner_type === 'corporation' && !fleetOnFile && !ownerOnFile ? (
            <View testID="apply-route">
              <Legend>{APPLY.routeLegend}</Legend>
              <Option title={APPLY.routeStandard[0]!} body={APPLY.routeStandard[1]} on={o.route !== 'fleet_supplier'} onPress={() => setOwner({ route: '' })} testID="apply-route-standard" />
              <Option title={APPLY.routeFleet[0]!} body={APPLY.routeFleet[1]} on={o.route === 'fleet_supplier'} onPress={() => setOwner({ route: 'fleet_supplier' })} testID="apply-route-fleet" />
            </View>
          ) : null}
          <Row style={{ flexWrap: 'wrap', marginBottom: space.sm }}>
            <Small testID="apply-you">{[o.first_name, o.last_name].filter(Boolean).join(' ')} · {o.phone} · {o.email}</Small>
            <LinkText label="Change" onPress={() => setS((x) => ({ ...x, started: false }))} />
          </Row>
          <Field label="Middle name (optional)" value={o.middle_name} onChangeText={(t) => setOwner({ middle_name: t })} autoComplete="additional-name" />
          {o.owner_type === 'corporation' ? (
            <>
              <Field label={fleet ? 'Corporation legal name' : 'Corporation name'} value={o.corporation_name} onChangeText={(t) => { setOwner({ corporation_name: t }); clearErr('corporation_name'); }} error={errs.corporation_name} autoComplete="organization" />
              <Field label="Corporation number" value={o.corporation_number} onChangeText={(t) => { setOwner({ corporation_number: t }); clearErr('corporation_number'); }} error={errs.corporation_number} />
              {fleet ? (
                <>
                  <Field label="Signing officer" help="The officer who signs the agreements for the corporation, in the owner portal." value={o.signing_officer_name || [o.first_name, o.last_name].filter(Boolean).join(' ')} onChangeText={(t) => { setOwner({ signing_officer_name: t }); clearErr('signing_officer_name'); }} error={errs.signing_officer_name} testID="apply-officer" />
                  <Field label="Signing officer's title" value={o.signing_officer_title} onChangeText={(t) => { setOwner({ signing_officer_title: t }); clearErr('signing_officer_title'); }} error={errs.signing_officer_title} placeholder="Director" />
                </>
              ) : <Field label="Your title at the corporation" help="You sign for the corporation and confirm you have authority to bind it." value={o.signing_officer_title} onChangeText={(t) => { setOwner({ signing_officer_title: t }); clearErr('signing_officer_title'); }} error={errs.signing_officer_title} placeholder="Director" />}
            </>
          ) : null}
          <Field label={fleet ? 'Street address of the corporation\'s registered address' : 'Street address'} value={o.address_line1} onChangeText={(t) => { setOwner({ address_line1: t }); clearErr('address_line1'); }} error={errs.address_line1} autoComplete="street-address" />
          <Field label="Apartment or unit (optional)" value={o.address_line2} onChangeText={(t) => setOwner({ address_line2: t })} />
          <Field label="City" value={o.city} onChangeText={(t) => { setOwner({ city: t }); clearErr('city'); }} error={errs.city} />
          <Legend>Province</Legend>
          <Wrap style={{ marginBottom: space.md }}>{PROVINCES.map((p) => <Chip key={p} label={p} on={o.province === p} onPress={() => setOwner({ province: p })} />)}</Wrap>
          <Field label="Postal code" value={o.postal_code} onChangeText={(t) => { setOwner({ postal_code: t.toUpperCase() }); clearErr('postal_code'); }} error={errs.postal_code} autoCapitalize="characters" autoComplete="postal-code" />
          {o.owner_type === 'individual' ? (
            <>
              <Field label="Driver's licence number" help="It goes on the registry forms. Never saved in a draft: enter it again if you come back later." value={o.licence_number} onChangeText={(t) => { setOwner({ licence_number: t.toUpperCase() }); clearErr('licence_number'); }} error={errs.licence_number} placeholder="A1234-12345-12345" autoCapitalize="characters" autoCorrect={false} />
              <WhenField label="Date of birth" mode="date" value={o.date_of_birth} min="1930-01-01" onChange={(d) => { setOwner({ date_of_birth: d }); clearErr('date_of_birth'); }} error={errs.date_of_birth} testID="apply-dob" />
            </>
          ) : null}
          <Field label="HST number (optional)" help="With an HST number on file, HST is added to your payouts." value={o.hst_number} onChangeText={(t) => { setOwner({ hst_number: t.toUpperCase() }); clearErr('hst_number'); }} error={errs.hst_number} placeholder="123456789RT0001" autoCapitalize="characters" />
          <Field label="Who referred you (optional)" value={o.referred_by} onChangeText={(t) => setOwner({ referred_by: t })} />
          {errLine}
          <Button label="Continue to vehicles" onPress={nextFromOwner} testID="apply-owner-next" />
        </Card>
      ) : null}

      {s.started && s.step === 1 ? (
        <View testID="apply-vehicles">
          {s.vehicles.length > 1 || s.active < 0 ? s.vehicles.map((v, i) => (
            <Card key={v.key} style={i === s.active ? { borderColor: color.red, borderWidth: 1.5 } : undefined}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={[type.body, { flex: 1, color: color.ink, fontFamily: font.semi }]}>{vName(v)}{v.plate ? ` · ${v.plate.toUpperCase()}` : ''}</Text>
                {i !== s.active ? <LinkText label="Edit" onPress={() => { if (s.active >= 0 && !saveVehicle(s.active)) return; setS((x) => ({ ...x, active: i })); }} /> : null}
                <LinkText label="Remove" onPress={() => setS((x) => ({ ...x, vehicles: x.vehicles.filter((_, k) => k !== i), active: x.active === i ? -1 : x.active > i ? x.active - 1 : x.active }))} />
              </Row>
            </Card>
          )) : null}
          {s.active >= 0 && s.vehicles[s.active] ? (() => {
            const i = s.active; const v = s.vehicles[i]!; const e = (k: string) => errs[`v${i}.${k}`];
            const set = (p: Partial<ApplyVehicle>, k?: string) => { setVehicle(i, p); if (k) clearErr(`v${i}.${k}`); };
            const t: FleetTransfer = v.fleet_transfer ?? { registered_to: '', name: '', address: '', date: '' };
            const setT = (x: Partial<FleetTransfer>, k: string) => set({ fleet_transfer: { ...t, ...x } }, k);
            return (
              <Card testID="vehicle-editor">
                <Text style={type.h3}>Vehicle {i + 1}{v.make ? `: ${vName(v)}` : ''}</Text>
                <Field label="VIN" value={v.vin} onChangeText={(x) => { set({ vin: x.toUpperCase(), ...(cleanVin(x) !== cleanVin(v.vin) ? { decoded: false } : {}) }, 'vin'); setVinMsg((m) => ({ ...m, [v.key]: '' })); }} error={e('vin')}
                  help={vinMsg[v.key] || vinMessage(vinState(v.vin)) || APPLY.vinHint} autoCapitalize="characters" autoCorrect={false} maxLength={24} testID="apply-vin" />
                {v.decoded && !v.editing ? (
                  <View style={{ marginBottom: space.md }} testID="apply-vin-summary">
                    <Row><Text style={[type.body, { color: color.ink, fontFamily: font.semi, flex: 1 }]}>{carName({ year: Number(v.year) || null, make: v.make, model: v.model, trim: v.trim })}</Text><LinkText label="Edit" onPress={() => set({ editing: true })} testID="apply-vin-edit" /></Row>
                    {v.details ? <Small>{v.details}</Small> : null}
                  </View>
                ) : v.decoded ? (
                  <View testID="apply-vin-edit-fields">
                    <Field label="Year" value={v.year} onChangeText={(x) => set({ year: x.replace(/\D/g, '').slice(0, 4) }, 'year')} error={e('year')} keyboardType="number-pad" />
                    <Field label="Make" value={v.make} onChangeText={(x) => set({ make: x }, 'make')} error={e('make')} />
                    <Field label="Model" value={v.model} onChangeText={(x) => set({ model: x }, 'model')} error={e('model')} />
                    <Field label="Trim (optional)" value={v.trim} onChangeText={(x) => set({ trim: x })} />
                    <Choice legend="Fuel (optional)" value={v.fuel as (typeof FUELS)[number][0] | ''} options={FUELS} onChange={(x) => set({ fuel: x })} />
                    <LinkText label="Done" onPress={() => set({ editing: false })} />
                  </View>
                ) : cleanVin(v.vin).length === 17 && vinMsg[v.key] !== APPLY.lookingUp && (!!vinMsg[v.key] || !!v.make) ? (
                  <YearMakeModel value={{ year: v.year, make: v.make, model: v.model }} errs={{ year: e('year'), make: e('make'), model: e('model') }}
                    onChange={(x) => { set({ year: x.year, make: x.make, model: x.model }); ['year', 'make', 'model'].forEach((k) => clearErr(`v${i}.${k}`)); }} />
                ) : e('year') || e('make') || e('model') ? <Notice tone="bad">{APPLY.enterVin}</Notice> : null}
                {fleet ? (
                  <View testID="apply-fleet-car">
                    <Field label="Plate (optional)" help="Leave it empty if the car is not registered yet: you add it in your owner portal once it is." value={v.plate} onChangeText={(x) => set({ plate: x.toUpperCase() }, 'plate')} error={e('plate')} autoCapitalize="characters" testID="apply-plate" />
                    <Legend err={e('lease_tier')}>The car's tier</Legend>
                    {TIERS.map(([k, tt, b]) => <Option key={k} title={`${tt}${fleetFacts ? `, ${money(k === 'regular' ? fleetFacts.regular_cents : fleetFacts.troubled_cents)} a month` : ''}`} body={b} on={v.lease_tier === k} onPress={() => set({ lease_tier: k }, 'lease_tier')} testID={`apply-tier-${k}`} />)}
                    <Small style={{ marginBottom: space.md }}>{APPLY.tierHint}</Small>
                    <Legend err={e('registered_to')}>Who is the car registered to now?</Legend>
                    {REGISTERED_TO.map(([k, l, b]) => <Option key={k} title={l} body={b} on={t.registered_to === k} onPress={() => setT({ registered_to: k }, 'registered_to')} testID={`apply-reg-${k}`} />)}
                    {t.registered_to === 'officer' || t.registered_to === 'seller' ? (
                      <>
                        <Field label={t.registered_to === 'seller' ? 'Seller\'s name, as on the ownership' : 'Name on the ownership now'} value={t.name} onChangeText={(x) => setT({ name: x }, 'transfer_name')} error={e('transfer_name')} testID="apply-transfer-name" />
                        <WhenField label={t.registered_to === 'seller' ? 'Sale date' : 'Transfer date'} mode="date" value={t.date} min="1990-01-01" onChange={(x) => setT({ date: x }, 'transfer_date')} error={e('transfer_date')} testID="apply-transfer-date" />
                        <Field label="Address on the ownership" value={t.address} onChangeText={(x) => setT({ address: x }, 'transfer_address')} error={e('transfer_address')} testID="apply-transfer-address" />
                      </>
                    ) : null}
                    <Small>{APPLY.fleetCarNote}</Small>
                  </View>
                ) : (
                  <View>
                    <Swatches value={v.colour} onChange={(c) => set({ colour: c }, 'colour')} err={e('colour')} />
                    <Field label="Plate (optional)" help="Leave it empty if the car is not registered yet." value={v.plate} onChangeText={(x) => set({ plate: x.toUpperCase() }, 'plate')} error={e('plate')} autoCapitalize="characters" />
                    <Field label="Odometer (km)" value={v.odometer_km} onChangeText={(x) => set({ odometer_km: x.replace(/[^\d]/g, '') }, 'odometer_km')} error={e('odometer_km')} keyboardType="number-pad" />
                    <Field label="Current insurer" value={v.current_insurer} onChangeText={(x) => set({ current_insurer: x }, 'current_insurer')} error={e('current_insurer')} />
                    <Field label="Next oil change due (km)" help="On the oil change sticker on the windshield." value={v.next_oil_change_km ?? ''} onChangeText={(x) => set({ next_oil_change_km: x.replace(/[^\d]/g, '') }, 'next_oil_change_km')} error={e('next_oil_change_km')} keyboardType="number-pad" testID="apply-next-oil" />
                    <Choice legend="The ownership permit is in the name of" value={v.held_by} options={[['individual', 'Me personally'], ['corporation', 'My corporation']] as const} onChange={(x) => set({ held_by: x, onboarding_method: '' }, 'held_by')} err={e('held_by')} />
                    <Choice legend="The vehicle is" value={v.title_status} options={[['owned_outright', 'Owned outright'], ['financed', 'Financed'], ['leased', 'Leased']] as const} onChange={(x) => set({ title_status: x, onboarding_method: '', owners_lien: '' }, 'title_status')} err={e('title_status')} />
                    {v.title_status && v.title_status !== 'owned_outright' ? (
                      <>
                        <Field label={v.title_status === 'leased' ? 'Lease company' : 'Lender'} value={v.finance_party_name} onChangeText={(x) => set({ finance_party_name: x }, 'finance_party_name')} error={e('finance_party_name')} />
                        <Field label="Loan or lease account (optional)" value={v.finance_party_account} onChangeText={(x) => set({ finance_party_account: x })} />
                      </>
                    ) : null}
                    {v.title_status === 'leased' ? <Notice tone="warn" title="Leased car">{LEASED_NOT_ADVISED}</Notice> : null}
                    <Choice legend="Has it ever been branded rebuilt, salvage or irreparable?" value={v.branded} options={[['no', 'No'], ['yes', 'Yes']] as const} onChange={(x) => set({ branded: x }, 'branded')} err={e('branded')} />
                    {v.branded === 'yes' ? <Notice tone="warn">{BRANDED_NOT_ELIGIBLE}</Notice> : null}
                    <Choice legend="Any open recall, or structural, flood or fire damage?" value={v.damage} options={[['no', 'No'], ['yes', 'Yes']] as const} onChange={(x) => set({ damage: x }, 'damage')} err={e('damage')} />
                    {v.damage === 'yes' ? <Field label="What was it?" value={v.damage_details} onChangeText={(x) => set({ damage_details: x }, 'damage_details')} error={e('damage_details')} multiline /> : null}
                  </View>
                )}
              </Card>
            );
          })() : null}
          {errLine}
          <Button label="Continue" onPress={nextFromVehicles} disabled={!s.vehicles.length} hint={!s.vehicles.length ? 'Add the vehicles first' : undefined} testID="apply-vehicles-next" />
          <Button label="Add another vehicle" variant="outline" onPress={addVehicle} testID="apply-add-vehicle" />
          <Button label="Back" variant="ghost" onPress={() => go(0)} />
          {!ownerOnFile ? (
            <View testID="apply-later-row" style={{ marginTop: space.sm }}>
              <Small>{APPLY.later[0]}</Small>
              <LinkText label={APPLY.later[1]!} onPress={addLater} testID="apply-later" />
              <Small>{APPLY.later[2]!.trim()}</Small>
            </View>
          ) : null}
        </View>
      ) : null}

      {s.started && s.step === 2 ? (
        <View testID="apply-plan">
          {s.vehicles.map((v, i) => {
            const e = (k: string) => errs[`v${i}.${k}`]; const set = (p: Partial<ApplyVehicle>, k?: string) => { setVehicle(i, p); if (k) clearErr(`v${i}.${k}`); };
            const opts = optsFor(v);
            const chosen = opts?.find((x) => x.method === v.onboarding_method) ?? null;
            const estimate = chosen ? (v.owners_lien === 'elect' && chosen.estimate_with_lien_cents ? chosen.estimate_with_lien_cents : chosen.estimate_cents) : null;
            return (
              <Card key={v.key} testID="plan-vehicle">
                <Text style={type.h3}>{vName(v)}</Text>
                <Legend err={e('management_mode')}>How do you want it rented?</Legend>
                {MODES.map((m) => <Option key={m.v} title={m.t} body={m.b.replace('{payout}', facts.payout_day_text ?? 'payout day')} on={v.management_mode === m.v} onPress={() => set({ management_mode: m.v, onboarding_method: m.v === 'turo_only' ? 'none' : '' }, 'management_mode')} testID={`apply-mode-${m.v}`} />)}
                {v.management_mode !== 'turo_only' ? (
                  <View>
                    <Legend err={e('onboarding_method')}>How the registration works</Legend>
                    {!opts ? <Busy rows={1} label="Loading the methods" /> : !opts.length ? <Small>{APPLY.noMethod}</Small> : opts.map((m) => (
                      <Option key={m.method} title={`${m.label}${m.recommended ? ' (recommended)' : ''}`} on={v.onboarding_method === m.method} onPress={() => set({ onboarding_method: m.method }, 'onboarding_method')}
                        body={`About ${money(m.estimate_cents)}${m.plus_tax ? ' plus any tax' : ''}, paid by you to the registry and inspection station. ${m.government_forms.length ? `Forms: ${m.government_forms.join(', ')}.` : m.sign_back_on_permit ? 'You sign the back of the ownership permit.' : ''}`} />))}
                  </View>
                ) : null}
                {chosen?.estimate_with_lien_cents ? <Choice legend="Register an Owner's Lien on the vehicle (optional, about $10)?" value={v.owners_lien} options={[['elect', 'Yes, register it'], ['decline', 'No']] as const} onChange={(x) => set({ owners_lien: x })} /> : null}
                {v.onboarding_method === 'lease_new_owner_corporation' ? <Field label="Proposed name of your new corporation" help='Or type "numbered".' value={v.new_corporation_name} onChangeText={(x) => set({ new_corporation_name: x }, 'new_corporation_name')} error={e('new_corporation_name')} /> : null}
                {v.title_status && v.title_status !== 'owned_outright' ? (
                  <View>
                    <Legend err={e('finance_permission')}>Permission from your {v.title_status === 'leased' ? 'lease company' : 'lender'}</Legend>
                    {PERMISSIONS.map(([k, tt, b]) => <Option key={k} title={tt} body={b} on={v.finance_permission === k} onPress={() => set({ finance_permission: k }, 'finance_permission')} />)}
                    {v.finance_permission === 'proceed' ? <Notice tone="warn" title="Form C warning">{FORM_C_WARNING}</Notice> : null}
                  </View>
                ) : null}
                {v.management_mode === 'turo_only' || chosen ? (
                  <View style={{ marginTop: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.field }} testID="estimate">
                    <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{APPLY.costTitle}</Text>
                    {v.management_mode === 'turo_only' ? <Small>{APPLY.turoCost}</Small> : (
                      <>
                        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><Small style={{ flex: 1 }}>Registry, inspection and appraisal estimate (you pay them directly)</Small><Text style={type.body}>{money(estimate)}{chosen?.plus_tax ? ' + tax' : ''}</Text></Row>
                        {tier && v.management_mode ? <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><Small style={{ flex: 1 }}>CarmaCars upfront: first and last month's Insurance Fee, before HST</Small><Text style={type.body}>{money(2 * tier.insurance_fee_cents)}</Text></Row> : null}
                        {facts.trackers_available && tier ? <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><Small style={{ flex: 1 }}>Tracker Install Fee, its own invoice, before HST</Small><Text style={type.body}>{money(facts.install_fee_cents)}</Text></Row> : null}
                        {!facts.trackers_available ? <Small>A {money(facts.install_fee_cents)} Tracker Install Fee applies when trackers become available. We bill it then, on its own invoice.</Small> : null}
                        <Small>{APPLY.payDirect}{APPLY.payDirectMore}</Small>
                      </>
                    )}
                  </View>
                ) : null}
              </Card>
            );
          })}
          {tier ? <Small style={{ marginBottom: space.md }}>Standard terms for {count} vehicle{count === 1 ? '' : 's'}: {money(tier.insurance_fee_cents)} Insurance Fee a month per vehicle (no HST on insurance){facts.trackers_available ? ` and ${money(tier.tracker_fee_cents)} Tracker Fee a month, plus HST` : ''}; {pct(tier.revenue_share_bps)} Revenue Share on Managed vehicles. We confirm each vehicle's terms in its Vehicle Schedule.</Small> : null}
          {errLine}
          <Button label="Review" onPress={nextFromPlan} testID="apply-plan-next" />
          <Button label="Back" variant="ghost" onPress={() => go(1)} />
        </View>
      ) : null}

      {s.started && s.step === 3 ? (
        <View testID="apply-review">
          <Card>
            <Row style={{ justifyContent: 'space-between' }}><Text style={[type.h3, { flex: 1 }]}>{[o.first_name, o.middle_name, o.last_name].filter(Boolean).join(' ')}</Text><LinkText label="Edit" onPress={() => go(0)} /></Row>
            <Small>{o.owner_type === 'corporation' ? `For ${o.corporation_name} (no. ${o.corporation_number}), ${fleet ? `fleet supplier, signed by ${o.signing_officer_name || [o.first_name, o.last_name].filter(Boolean).join(' ')}, ` : ''}as ${o.signing_officer_title}. ` : ''}{[o.address_line1, o.address_line2, o.city, o.province, o.postal_code].filter(Boolean).join(', ')}. {o.email}, {o.phone}.</Small>
            {o.owner_type === 'individual' && !o.licence_number ? <Notice tone="warn">{APPLY.licenceAgain}</Notice> : null}
          </Card>
          {s.later && !s.vehicles.length ? (
            <Card testID="apply-review-later">
              <Row style={{ justifyContent: 'space-between' }}><Text style={[type.h3, { flex: 1 }]}>{APPLY.noCarTitle}</Text><LinkText label="Add a car now" onPress={addCarNow} /></Row>
              <Small>{APPLY.noCarBody}</Small>
            </Card>
          ) : null}
          {s.vehicles.map((v, i) => (
            <Card key={v.key}>
              <Row style={{ justifyContent: 'space-between' }}><Text style={[type.h3, { flex: 1 }]}>{vName(v)}</Text><LinkText label="Edit" onPress={() => { setS((x) => ({ ...x, active: i })); go(1); }} /></Row>
              {fleet ? <Small testID="apply-review-fleet">{cleanVin(v.vin)} · {v.plate.toUpperCase()} · {v.lease_tier === 'troubled' ? 'Troubled' : 'Regular'}{fleetFacts ? `, ${money(v.lease_tier === 'troubled' ? fleetFacts.troubled_cents : fleetFacts.regular_cents)} a month` : ''} · {v.fleet_transfer?.registered_to === 'corporation' ? 'registered to your corporation' : v.fleet_transfer?.registered_to === 'seller' ? `bought from ${v.fleet_transfer.name}` : `moving in from ${v.fleet_transfer?.name ?? ''}`}</Small>
                : <Small>{cleanVin(v.vin)} · {v.plate.toUpperCase()} · {v.colour} · {Number(v.odometer_km || 0).toLocaleString('en-CA')} km · next oil change at {Number(v.next_oil_change_km || 0).toLocaleString('en-CA')} km · {MODES.find((m) => m.v === v.management_mode)?.t}{v.onboarding_method && v.onboarding_method !== 'none' ? ` · ${optsFor(v)?.find((m) => m.method === v.onboarding_method)?.label ?? v.onboarding_method.replace(/_/g, ' ')}` : ''}</Small>}
            </Card>
          ))}
          {!signedIn ? (
            <Card>
              <Text style={type.h3}>{APPLY.accountTitle}</Text>
              <Small style={{ marginBottom: space.sm }}>{APPLY.accountBody(o.email)}</Small>
              <Field label="Choose a password" help="At least 10 characters." value={password} onChangeText={(t) => { setPassword(t); clearErr('password'); }} error={errs.password} secureTextEntry autoComplete="new-password" textContentType="newPassword" testID="apply-password" />
              <Row style={{ flexWrap: 'wrap' }}><Small>Already have an account?</Small><LinkText label="Sign in" onPress={() => router.push('/sign-in' as never)} /></Row>
            </Card>
          ) : null}
          <Small style={{ marginBottom: space.sm }}>{fleet ? APPLY.confirmFleet : APPLY.confirm}</Small>
          {problem ? <Notice tone="bad">{problem}</Notice> : null}
          <Button label={busy ? 'Sending' : s.later && !s.vehicles.length ? 'Open my owner account' : 'Submit application'} busy={busy} onPress={() => void submit()} testID="apply-submit" />
          <Button label="Back" variant="ghost" onPress={() => go(s.later && !s.vehicles.length ? 1 : fleet ? 1 : 2)} />
        </View>
      ) : null}

      {signedIn ? (
        <Card testID="apply-resume">
          <Text style={type.h3}>{APPLY.resumeTitle}</Text>
          <Small style={{ marginBottom: space.sm }}>{APPLY.resumeBody}</Small>
          <Field label="Email for the link" value={resumeEmail} onChangeText={setResumeEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
          <Button label="Email me a link" variant="outline" onPress={() => void sendLink()} />
          {resumeMsg ? <Small>{resumeMsg}</Small> : null}
        </Card>
      ) : null}
      {bot.sheet}
    </Screen>
  );
}
