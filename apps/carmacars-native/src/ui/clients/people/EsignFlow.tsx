// Mirrors features/signing/EsignFlow.tsx: the signature that holds up (migration 0154), the same steps as on the website and
// through the website's own actions (server/actions/esign.ts, named people.esign*): 1. confirm it is you with a code (when
// Program settings ask for it, else optional); 2. say you read the documents; 3. initial each key term; 4. the consents;
// 5. the full name and the drawn signature. Each step is recorded by the server with its time, IP address and device (and
// the place, when the phone allows it). onReady gives the session once complete, else the first step still missing.
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Badge, Button, Check, Field, Notice, Row, Small } from '@/ui/kit';
import { SignaturePad } from '@/ui/inputs';
import { locate } from '@/native';
import { color, font, radius, space, type } from '@/theme';
import { Choice, usePeopleFn } from './bits';
import { DOC_CONSENTS, type Term } from '../../../../../../web/src/features/signing/terms.ts';
import { CONSENTS } from '../../../../../../web/src/features/agreement/extra.ts';
import { sameName } from '../../../../../../web/src/features/signing/names.ts';
import { clearsPad } from '../../../../../../web/src/features/signing/id-match.ts';
import type { EsignContext, EsignMissing, EsignReady, EsignView } from '../../../../../../web/src/features/signing/types.ts';

// the longest a step may take before the signer is told it did not save; the signature step has no limit (the ID check)
const STEP_WAIT_MS = 60_000;
type Answer = { ok: true; data: EsignView & { devCode?: string; path?: string } } | { ok: false; code?: string; message: string };

export function EsignFlow({ ctx, terms, onReady, docsLabel = 'the agreement above' }: { ctx: EsignContext; terms: Term[]; onReady: (r: EsignReady | null, missing?: EsignMissing) => void; docsLabel?: string }) {
  const fn = usePeopleFn();
  const consentText: Record<string, string> = ctx.kind === 'documents' || ctx.kind === 'cosigner' ? DOC_CONSENTS : CONSENTS;
  const [v, setV] = useState<EsignView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [channel, setChannel] = useState<'sms' | 'email'>('sms');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [nameSaved, setNameSaved] = useState('');
  const [sigPath, setSigPath] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string | null>>({});
  const [myInitials, setMyInitials] = useState<string | null>(null);
  const [drawOwn, setDrawOwn] = useState<Record<string, boolean>>({});
  const [mySig, setMySig] = useState<string | null>(null);
  const geoAsked = useRef(false);
  const [sigBusy, setSigBusy] = useState(false);
  const [sigWait, setSigWait] = useState(0);
  useEffect(() => {
    if (!sigBusy) return;
    const t = setInterval(() => setSigWait((s) => s + 1), 1000);
    return () => { clearInterval(t); setSigWait(0); };
  }, [sigBusy]);
  const [sigFailed, setSigFailed] = useState<string | null>(null);
  const sigTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sigSeq = useRef(0);
  const [padKey, setPadKey] = useState(0);
  const [saved, setSaved] = useState<{ saved_signature: boolean; saved_initials: boolean; initials: string | null } | null>(null);
  const [usedSaved, setUsedSaved] = useState(false);
  const call = (name: string, p: Record<string, unknown> = {}) => fn(name, { ctx, ...p }) as Promise<Answer>;

  useEffect(() => {
    let live = true;
    void call('esignStart').then((r) => {
      if (!live) return;
      if (r.ok) {
        setV(r.data); setChannel(r.data.default_channel ?? r.data.channels[0]?.channel ?? 'email');
        void fn<{ saved_signature: boolean; saved_initials: boolean; initials: string | null }>('esignSaved', { ctx, session: r.data.id }).then((s) => { if (live && s.ok) setSaved(s.data); });
      } else setErr(r.message);
    });
    return () => { live = false; if (sigTimer.current) clearTimeout(sigTimer.current); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // the place, once identity is confirmed (or the code is not asked for), if the phone allows it (never in the way)
  const codeOk = !!v && (v.verified || !v.code_required);
  useEffect(() => {
    if (!v || !codeOk || geoAsked.current) return;
    geoAsked.current = true;
    void locate().then((p) => { if (p) void call('esignStep', { session: v.id, step: { kind: 'geolocation', lat: p.lat, lng: p.lng, accuracy: p.accuracy } }); });
  }, [codeOk]); // eslint-disable-line react-hooks/exhaustive-deps

  // one step at a time, in the order given: each answer is the session after that step
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const canFix = ctx.kind === 'renter' || ctx.kind === 'amendment' || ctx.kind === 'in_person';
  const run = (f: () => Promise<Answer>, waitMs: number | null = STEP_WAIT_MS) => {
    const p = queue.current.then(async () => {
      setBusy(true); setErr(null);
      try {
        const r = waitMs === null ? await f() : await Promise.race([f(), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), waitMs))]);
        if (r.ok) { setV(r.data); if (r.data.devCode) setDevCode(r.data.devCode); return r.data; }
        setErr(r.message); return null;
      } catch { setErr('That step did not save: the connection dropped or the site is slow. Try again.'); return null; } finally { setBusy(false); }
    });
    queue.current = p.catch(() => undefined);
    return p;
  };
  function saveName() {
    const n = fullName.trim();
    if (!v || n.length < 3 || n === nameSaved) return;
    void run(() => call('esignStep', { session: v.id, step: { kind: 'full_name', fullName: n } })).then((d) => { if (d) setNameSaved(n); });
  }
  function firstMissing(): EsignMissing {
    if (!v) return { text: 'The signing steps are still loading. Wait a moment, or reload the page.', target: null };
    const want = terms.filter((t) => v.required_initials.includes(t.code));
    const done = want.filter((t) => v.initials.includes(t.code)).length;
    if (!(v.verified || !v.code_required)) return { text: 'Confirm it is you: send the code and type it in, then press Confirm.', target: 'es-1' };
    if (!v.viewed) return { text: `Tick "I have read ${docsLabel}".`, target: 'es-2' };
    if (done < want.length) return { text: `Initial the key terms: ${done} of ${want.length} saved. Draw your initials in each box, then press Save initials under it.`, target: 'es-3' };
    if (!v.required_consents.every((c) => v.consents.includes(c))) return { text: 'Tick each consent box.', target: 'es-4' };
    if (fullName.trim().length < 3) return { text: 'Type your full name, as on your ID, above the signature box.', target: 'es-full-name' };
    if (!nameSaved) return busy ? { text: 'Your name is still saving. Wait a moment, then press the button again.', target: 'es-full-name' }
      : { text: 'Your name did not save. Tap the name box, then tap outside it to save it again.', target: 'es-full-name' };
    if (sigFailed) return { text: 'Your signature did not save. Press "Save my signature again".', target: 'es-sig-retry' };
    if (sigBusy) return { text: 'Your signature is still being checked against your ID. Keep this page open and press the button again once the check is done.', target: 'es-sig' };
    if (!sigPath) return { text: 'Draw your signature in the box.', target: 'es-sig' };
    return { text: 'A step did not save. Reload the page: the steps you finished stay saved.', target: null };
  }
  useEffect(() => {
    if (v?.ready && sigPath && !sigBusy && nameSaved) onReady({ session: v.id, method: 'drawn', drawnPath: sigPath, typedName: nameSaved });
    else onReady(null, firstMissing());
  }, [v, sigPath, sigBusy, nameSaved, fullName, sigFailed, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  // the name saves as it is typed (a short pause), not only when the field is left
  useEffect(() => {
    const n = fullName.trim();
    if (!v || n.length < 3 || n === nameSaved) return;
    const t = setTimeout(saveName, 700);
    return () => clearTimeout(t);
  }, [fullName]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return <View testID="esign-loading"><Small>{err ?? 'Preparing your signature…'}</Small></View>;
  const session = v.id;
  // the drawing: stored 600 ms after the last stroke; only the newest drawing's answer is kept
  const drew = (png: string | null) => {
    if (!png && usedSaved) return;
    if (sigTimer.current) clearTimeout(sigTimer.current);
    const seq = ++sigSeq.current;
    setUsedSaved(false); setSigFailed(null);
    if (!png) { setSigPath(null); setSigBusy(false); return; }
    setSigBusy(true);
    sigTimer.current = setTimeout(() => saveSignature(png, seq), 600);
  };
  const saveSignature = (png: string, seq: number) => {
    let redraw = false;
    setSigBusy(true); setSigFailed(null);
    void run(() => call('esignStep', { session, step: { kind: 'signature', png, fullName: nameSaved || fullName.trim() || undefined } }).then((r) => { redraw = clearsPad(r); return r; }), null).then((d) => {
      if (seq !== sigSeq.current) return;
      if (redraw) setPadKey((k) => k + 1);
      const p = (d as { path?: string } | null)?.path ?? null;
      setSigPath(p); setSigBusy(false); setSigFailed(!p && !redraw ? png : null);
      if (p) setMySig(png); else if (redraw) setMySig(null);
    });
  };
  const useSavedSignature = () => {
    if (sigTimer.current) clearTimeout(sigTimer.current);
    const seq = ++sigSeq.current;
    setSigBusy(true); setSigFailed(null);
    void run(() => call('esignUseSaved', { session, part: 'signature' })).then((d) => {
      if (seq !== sigSeq.current) return;
      const p = (d as { path?: string } | null)?.path ?? null;
      setSigPath(p); setUsedSaved(!!p); setSigBusy(false);
    });
  };
  const nameDiffers = fullName.trim().length > 2 && !sameName(fullName, v.signer_name);
  const want = terms.filter((t) => v.required_initials.includes(t.code));
  const initialsDone = want.every((t) => v.initials.includes(t.code));
  const consentsDone = v.required_consents.every((c) => v.consents.includes(c));
  const askCode = v.code_required || v.verified || showCode;
  const n0 = askCode ? 1 : 0;
  const saveInitials = (c: string, step: { png?: string }) => run(() => call('esignStep', { session, step: { kind: 'initial', code: c, ...step } }))
    .then((d) => { if (d) { setDrafts((x) => ({ ...x, [c]: null })); if (step.png) setMyInitials(step.png); } });
  const clearInitials = (c: string) => run(() => call('esignStep', { session, step: { kind: 'initial_clear', code: c } }))
    .then((d) => { if (d) { setDrafts((x) => ({ ...x, [c]: null })); setSigPath(null); } });
  const head = (t: string, done?: boolean) => <Row style={{ justifyContent: 'space-between', marginTop: space.md }}><Text style={type.h3}>{t}</Text>{done ? <Badge label="Confirmed" tone="ok" /> : null}</Row>;
  return (
    <View testID="esign-flow">
      {!askCode ? <View testID="esign-code-optional"><Button label="Verify by code (optional)" variant="outline" onPress={() => setShowCode(true)} testID="esign-code-open" /></View> : null}
      {askCode ? (
        <View testID="es-1">
          {head(`1. Confirm it is you${v.code_required ? '' : ' (optional)'}`, v.verified)}
          {!v.verified ? (<>
            <Small style={{ marginVertical: space.xs }}>We send a 6-digit code to {v.signer_name.split(' ')[0]}'s phone or email on file. It shows the signature is yours.</Small>
            {v.channels.length === 0 && !canFix ? <Notice tone="bad">{`No mobile number or email is on file for ${v.signer_name}. Ask CarmaCars to add one.`}</Notice> : (<>
              <Choice value={channel} onChange={setChannel} testID="esign-channel" options={v.channels.map((c) => ({ v: c.channel, l: `${c.channel === 'sms' ? 'Text' : 'Email'} to ${c.to}${c.channel === 'email' && v.email_held ? ' (our emails are delayed right now)' : ''}` }))} />
              {!v.channels.some((c) => c.channel === 'sms') ? <View testID="esign-no-mobile"><Small>No mobile number on file: the code goes by email.</Small></View> : null}
              <Button label={v.code_sent_to ? 'Send a new code' : 'Send the code'} variant="outline" disabled={busy} onPress={() => void run(() => call('esignSendCode', { session, channel }))} testID="esign-send" />
              {v.code_sent_to ? (<>
                <Field label={`Code sent to ${v.code_sent_to}`} value={code} onChangeText={(x) => setCode(x.replace(/\D/g, ''))} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6} testID="esign-code" />
                <Button label="Confirm" disabled={busy || code.length !== 6} hint={code.length !== 6 ? 'Enter the 6-digit code first' : undefined} onPress={() => void run(() => call('esignCheckCode', { session, code }))} testID="esign-confirm" />
              </>) : null}
              {devCode ? <View testID="esign-dev-code"><Small>Test code (local only): {devCode}</Small></View> : null}
              {canFix ? (!fixing ? <Button label={v.channels.some((c) => c.channel === 'sms') ? 'Wrong phone number? Change it' : 'Add a mobile number'} variant="outline" onPress={() => setFixing(true)} testID="esign-fix-phone" />
                : <View>
                  <Field label="The right mobile number" value={newPhone} onChangeText={setNewPhone} keyboardType="phone-pad" autoComplete="tel" testID="esign-new-phone" />
                  <Row style={{ flexWrap: 'wrap' }}>
                    <Button label="Save the number" variant="outline" disabled={busy || newPhone.replace(/\D/g, '').length < 10} hint={newPhone.replace(/\D/g, '').length < 10 ? 'Enter a 10-digit mobile number first' : undefined}
                      onPress={() => void run(() => call('esignSetMobile', { session, phone: newPhone })).then((d) => { if (d) { setFixing(false); setNewPhone(''); setCode(''); setChannel('sms'); } })} testID="esign-save-phone" />
                    <Button label="Cancel" variant="outline" onPress={() => setFixing(false)} />
                  </Row>
                </View>) : null}
            </>)}
          </>) : null}
        </View>) : null}
      {v.licence ? <View testID="esign-licence"><Small>Licence on file: {[v.licence.licence_front && 'front', v.licence.licence_back && 'back', v.licence.selfie && 'selfie'].filter(Boolean).join(', ') || 'none yet'}{v.licence.verified ? ', verified' : ''}.</Small></View> : null}

      {codeOk ? (
        <View testID="es-2">
          {head(`${n0 + 1}. Read`)}
          <Check label={`I have read ${docsLabel}.`} on={v.viewed} onChange={() => { if (!v.viewed && !busy) void run(() => call('esignStep', { session, step: { kind: 'viewed' } })); }} testID="esign-viewed" />
        </View>) : null}

      {codeOk && v.viewed && want.length > 0 ? (
        <View testID="es-3">
          <Row style={{ justifyContent: 'space-between', marginTop: space.md }}><Text style={type.h3}>{n0 + 2}. Initial the key terms</Text><Small>{v.initials.filter((c) => want.some((t) => t.code === c)).length} of {want.length}</Small></Row>
          {saved?.saved_initials && !initialsDone ? (
            <View>
              <Button label={`Initial all with your saved initials${saved.initials ? ` (${saved.initials})` : ''}`} disabled={busy} onPress={() => void run(() => call('esignUseSaved', { session, part: 'initials' }))} testID="esign-saved-initials" />
              <Small>Read each term below first. Or initial each one yourself.</Small>
            </View>) : null}
          {want.map((t) => (
            <View key={t.code} testID={`esign-term-${t.code}`} style={{ marginTop: space.sm }}>
              <Text style={type.small}><Text style={{ fontFamily: font.semi }}>{t.title}.</Text> {t.text}</Text>
              {v.initials.includes(t.code) ? (
                <Row><Text style={[type.small, { color: color.ok }]}>✓ Initialled</Text>
                  <Button label="Clear" variant="ghost" disabled={busy} onPress={() => void clearInitials(t.code)} testID={`esign-clear-initials-${t.code}`} /></Row>)
                : myInitials && !drawOwn[t.code] ? (
                  <View>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Initial ${t.title} with the same initials`} disabled={busy} onPress={() => void saveInitials(t.code, { png: myInitials })} testID={`esign-reuse-initials-${t.code}`}
                      style={{ borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.ink, borderRadius: radius.md, padding: space.sm, alignItems: 'center' }}>
                      <Image source={{ uri: myInitials }} style={{ height: 72, width: '100%' }} resizeMode="contain" /><Small>Tap to initial here</Small>
                    </Pressable>
                    <Button label="Draw different initials" variant="outline" onPress={() => setDrawOwn((x) => ({ ...x, [t.code]: true }))} testID={`esign-draw-initials-${t.code}`} />
                  </View>)
                : (
                  <View>
                    <SignaturePad label={`Initials box for ${t.title}: draw your initials`} height={90} onSigned={(png) => setDrafts((x) => ({ ...x, [t.code]: png }))} />
                    <Button label="Save initials" variant="outline" disabled={busy || !drafts[t.code]} hint={!drafts[t.code] ? 'Type your initials first' : undefined}
                      onPress={() => { const png = drafts[t.code]; if (png) void saveInitials(t.code, { png }); }} testID={`esign-save-initials-${t.code}`} />
                  </View>)}
            </View>))}
        </View>) : null}

      {codeOk && v.viewed && initialsDone ? (
        <View testID="es-4">
          {head(`${n0 + (want.length > 0 ? 3 : 2)}. Consent`)}
          {v.required_consents.map((c) => <Check key={c} label={consentText[c] ?? c} on={v.consents.includes(c)} testID={`esign-consent-${c}`}
            onChange={() => { if (!v.consents.includes(c) && !busy) void run(() => call('esignStep', { session, step: { kind: 'consent', code: c } })); }} />)}
        </View>) : null}

      {codeOk && v.viewed && initialsDone && consentsDone ? (
        <View testID="es-5">
          {head(`${n0 + (want.length > 0 ? 4 : 3)}. Sign`)}
          <Field label="Your full name, as on your ID" value={fullName} onChangeText={setFullName} onBlur={saveName} autoComplete="name" autoCapitalize="words" testID="esign-full-name" />
          {nameSaved ? <View testID="esign-name-saved"><Small>Name saved.</Small></View> : null}
          {saved?.saved_signature ? (
            <View>
              <Button label={usedSaved ? 'Your saved signature is in' : 'Sign with your saved signature'} variant={usedSaved ? 'ghost' : 'primary'} disabled={busy || usedSaved} hint={usedSaved ? 'Your saved signature is already used' : undefined} onPress={useSavedSignature} testID="esign-saved-signature" />
              <Small>{usedSaved ? 'Press the button below to finish. To change it, draw a new one in the box.' : 'The one you used last time. Or draw a new one below.'}</Small>
            </View>) : null}
          {mySig && !sigPath && !sigBusy && !sigFailed ? <Button label="Tap to sign with the signature you drew" disabled={busy} onPress={() => saveSignature(mySig, ++sigSeq.current)} testID="esign-reuse-signature" /> : null}
          <View testID="es-sig"><SignaturePad key={padKey} label="Your signature" onSigned={drew} /></View>
          {sigBusy ? <View testID="esign-sig-saving"><Notice>{`Checking your signature against the signature on your ID${sigWait >= 5 ? ` (${Math.floor(sigWait / 60)}:${String(sigWait % 60).padStart(2, '0')})` : ''}. This can take a few minutes. Keep this page open: the button below works once the check is done.`}</Notice></View> : null}
          {sigFailed && !sigBusy ? <Button label="Save my signature again" onPress={() => saveSignature(sigFailed, ++sigSeq.current)} testID="esign-sig-retry" /> : null}
          {nameDiffers ? <View testID="esign-name-differs"><Small>This is not quite the name on your booking ({v.signer_name}). You can still sign: we check it and may ask you to confirm.</Small></View> : null}
        </View>) : null}
      {err ? <View testID="esign-error"><Notice tone="bad">{err}</Notice></View> : null}
      <Small style={{ marginTop: space.sm }}>Your electronic signature and initials are binding. We record the time, IP address and device of each step, and the place (from your device if you allow it, otherwise from your internet address), in a certificate attached to your signed copy. Your drawn signature is compared with the signature on your ID.</Small>
    </View>
  );
}
