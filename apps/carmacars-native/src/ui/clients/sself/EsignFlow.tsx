import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { locate } from '@/native';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Badge, Button, Check, Field, Notice, Small, Wrap } from '@/ui/kit';
import { SignaturePad } from '@/ui/inputs';
import { small, useFn } from './parts';

// features/signing/EsignFlow: the signature that holds up (migration 0154), the same steps as on the website: 1. confirm it
// is you with a code (only when Program settings ask; otherwise optional), 2. say you read the documents, 3. initial each
// key term, 4. the consents, 5. the full name and the drawn signature. Each step is the website's own server action
// (esignStart, esignStep...), recorded with its time, address and device, and the place when the phone allows it.
// Used by PackageSignForm. sameName is features/signing/names.ts and DOC_CONSENTS features/signing/terms.ts, copied.

export type EsignDoc = { kind: 'packet' | 'request' | 'schedule_change' | 'govform'; ref: string; sha: string; title: string };
export type EsignContext = { kind: 'documents'; docs: EsignDoc[]; role: 'owner' | 'partner' | 'investor' | 'staff' } | { kind: 'cosigner'; token: string } | { kind: string; [k: string]: unknown };
export type Term = { code: string; title: string; text: string };
export type EsignReady = { session: string; method: 'drawn' | 'typed'; drawnPath?: string; typedName?: string };
export type EsignMissing = { text: string; target: string | null };
type EsignView = {
  id: string; signer_name: string; channels: Array<{ channel: 'sms' | 'email'; to: string }>; code_sent_to: string | null; verified: boolean; viewed: boolean;
  code_required: boolean; required_initials: string[]; required_consents: string[]; initials: string[]; consents: string[]; signature: 'drawn' | 'typed' | null;
  signed: boolean; ready: boolean; default_channel?: 'sms' | 'email' | null; email_held?: boolean;
  licence: { licence_front?: string | null; licence_back?: string | null; selfie?: string | null; verified?: boolean } | null;
};
type StepAnswer = EsignView & { devCode?: string; path?: string };

const DOC_CONSENTS: Record<string, string> = {
  esign: 'I agree to sign these documents electronically. My electronic signature and initials are as binding as my handwritten ones (Ontario Electronic Commerce Act, 2000).',
  erecords: 'I agree to receive these documents, their signed copies and the records about them electronically, by email and in my portal, and I can download and keep them.'
};
const tokens = (n: string | null | undefined) => (n ?? '').replace(/['`‘’]/g, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const covers = (x: string[], y: string[]) => {
  if (x.length < 2 || y.length < 2) return false;
  const first = x[0]!; const last = x[x.length - 1]!;
  return (y.includes(first) || (first.length === 1 && y.some((t) => t.startsWith(first)))) && y.includes(last);
};
const sameName = (a: string, b: string) => { const ta = tokens(a); const tb = tokens(b); if (!ta.length || !tb.length) return false; return ta.join('') === tb.join('') || covers(ta, tb) || covers(tb, ta); };
const STEP_WAIT_MS = 60_000;

export function EsignFlow({ ctx, terms, onReady, docsLabel = 'the agreement above' }: { ctx: EsignContext; terms: Term[]; onReady: (r: EsignReady | null, missing?: EsignMissing) => void; docsLabel?: string }) {
  const fn = useFn();
  const [v, setV] = useState<EsignView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [channel, setChannel] = useState<'sms' | 'email'>('sms');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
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
  const [sigFailed, setSigFailed] = useState<string | null>(null);
  const sigSeq = useRef(0);
  const [padKey, setPadKey] = useState(0);
  const [saved, setSaved] = useState<{ saved_signature: boolean; saved_initials: boolean; initials: string | null } | null>(null);
  const [usedSaved, setUsedSaved] = useState(false);
  useEffect(() => {
    if (!sigBusy) return;
    const t = setInterval(() => setSigWait((s) => s + 1), 1000);
    return () => { clearInterval(t); setSigWait(0); };
  }, [sigBusy]);

  useEffect(() => {
    let live = true;
    void fn<EsignView>('esignStart', { ctx }).then((r) => {
      if (!live) return;
      if (r.ok) {
        setV(r.data); setChannel(r.data.default_channel ?? r.data.channels[0]?.channel ?? 'email');
        void fn<{ saved_signature: boolean; saved_initials: boolean; initials: string | null }>('esignSaved', { ctx, session: r.data.id }).then((s) => { if (live && s.ok) setSaved(s.data); }).catch(() => undefined);
      } else setErr(r.message);
    }).catch(() => { if (live) setErr('That step did not save: the connection dropped or the site is slow. Try again.'); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const codeOk = !!v && (v.verified || !v.code_required);
  // the place, once identity is confirmed (or the code is not asked for), if the phone allows it
  useEffect(() => {
    if (!v || !codeOk || geoAsked.current) return;
    geoAsked.current = true;
    void locate().then((f) => { if (f) void fn('esignStep', { ctx, session: v.id, step: { kind: 'geolocation', lat: f.lat, lng: f.lng, accuracy: f.accuracy } }).catch(() => undefined); }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codeOk]);

  // one step at a time, in the order given
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const run = (name: string, p: Record<string, unknown>, waitMs: number | null = STEP_WAIT_MS, seen?: (r: { ok: boolean; code?: string }) => void) => {
    const q = queue.current.then(async () => {
      setBusy(true); setErr(null);
      try {
        const call = fn<StepAnswer>(name, { ctx, session: v?.id, ...p });
        const r = waitMs === null ? await call : await Promise.race([call, new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), waitMs))]);
        seen?.(r as { ok: boolean; code?: string });
        if (r.ok) { setV(r.data); if (r.data.devCode) setDevCode(r.data.devCode); return r.data; }
        setErr(r.message); return null;
      } catch { setErr('That step did not save: the connection dropped or the site is slow. Try again.'); return null; } finally { setBusy(false); }
    });
    queue.current = q.catch(() => undefined);
    return q;
  };
  const saveName = () => {
    const n = fullName.trim();
    if (!v || n.length < 3 || n === nameSaved) return;
    void run('esignStep', { step: { kind: 'full_name', fullName: n } }).then((d) => { if (d) setNameSaved(n); });
  };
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, sigPath, sigBusy, nameSaved, fullName, sigFailed, busy]);
  // the name saves as it is typed (a short pause)
  useEffect(() => {
    const n = fullName.trim();
    if (!v || n.length < 3 || n === nameSaved) return;
    const t = setTimeout(saveName, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullName]);
  if (!v) return <Text accessibilityLiveRegion="polite" style={type.small} testID="esign-loading">{err ?? 'Preparing your signature…'}</Text>;

  const saveSignature = (png: string, seq: number) => {
    let redraw = false;
    setSigBusy(true); setSigFailed(null);
    void run('esignStep', { step: { kind: 'signature', png, fullName: nameSaved || fullName.trim() || undefined } }, null, (r) => { redraw = !r.ok && r.code === 'redraw'; }).then((d) => {
      if (seq !== sigSeq.current) return;
      if (redraw) setPadKey((k) => k + 1);
      const pth = d?.path ?? null;
      setSigPath(pth); setSigBusy(false); setSigFailed(!pth && !redraw ? png : null);
      if (pth) setMySig(png); else if (redraw) setMySig(null);
    });
  };
  // the pad gives the drawing once the finger lifts; an empty box leaves a saved signature in place
  const drew = (png: string | null) => {
    if (!png && usedSaved) return;
    const seq = ++sigSeq.current;
    setUsedSaved(false); setSigFailed(null);
    if (!png) { setSigPath(null); setSigBusy(false); return; }
    saveSignature(png, seq);
  };
  const useSavedSignature = () => {
    const seq = ++sigSeq.current;
    setSigBusy(true); setSigFailed(null);
    void run('esignUseSaved', { part: 'signature' }).then((d) => {
      if (seq !== sigSeq.current) return;
      const pth = d?.path ?? null;
      setSigPath(pth); setUsedSaved(!!pth); setSigBusy(false);
    });
  };
  const nameDiffers = fullName.trim().length > 2 && !sameName(fullName, v.signer_name);
  const want = terms.filter((t) => v.required_initials.includes(t.code));
  const initialsDone = want.every((t) => v.initials.includes(t.code));
  const consentsDone = v.required_consents.every((c) => v.consents.includes(c));
  const askCode = v.code_required || v.verified || showCode;
  const n0 = askCode ? 1 : 0;
  const saveInitials = (c: string, png: string) => run('esignStep', { step: { kind: 'initial', code: c, png } })
    .then((d) => { if (d) { setDrafts((x) => ({ ...x, [c]: null })); setMyInitials(png); } });
  const clearInitials = (c: string) => run('esignStep', { step: { kind: 'initial_clear', code: c } })
    .then((d) => { if (d) { setDrafts((x) => ({ ...x, [c]: null })); setSigPath(null); } });
  const Head = ({ children, right }: { children: string; right?: React.ReactNode }) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, marginBottom: space.sm }}>
      <Text accessibilityRole="header" style={[type.h3, { flexShrink: 1 }]}>{children}</Text>{right}
    </View>);
  const step = { borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.md, marginTop: space.md };

  return (
    <View testID="esign-flow">
      {!askCode ? <Button label="Verify by code (optional)" variant="outline" style={small} onPress={() => setShowCode(true)} testID="esign-code-open" /> : null}
      {askCode ? <View style={step}>
        <Head right={v.verified ? <Badge label="Confirmed" /> : undefined}>{`1. Confirm it is you${v.code_required ? '' : ' (optional)'}`}</Head>
        {!v.verified ? <>
          <Small style={{ marginBottom: space.sm }}>We send a 6-digit code to {v.signer_name.split(' ')[0]}'s phone or email on file. It shows the signature is yours.</Small>
          {v.channels.length === 0 ? <Notice tone="bad">{`No mobile number or email is on file for ${v.signer_name}. Ask CarmaCars to add one.`}</Notice> : <>
            <View accessibilityRole="radiogroup" accessibilityLabel="Where to send the code">
              {v.channels.map((c) => (
                <Pressable key={c.channel} accessibilityRole="radio" accessibilityState={{ checked: channel === c.channel }} onPress={() => setChannel(c.channel)} testID={`esign-channel-${c.channel}`}
                  style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                  <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: channel === c.channel ? color.red : color.muted, alignItems: 'center', justifyContent: 'center' }}>
                    {channel === c.channel ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color.red }} /> : null}</View>
                  <Text style={[type.body, { flex: 1 }]}>{c.channel === 'sms' ? 'Text' : 'Email'} to {c.to}{c.channel === 'email' && v.email_held ? ' (our emails are delayed right now)' : ''}</Text>
                </Pressable>))}
            </View>
            {!v.channels.some((c) => c.channel === 'sms') ? <Small>No mobile number on file: the code goes by email.</Small> : null}
            <Button label={v.code_sent_to ? 'Send a new code' : 'Send the code'} variant="outline" style={small} disabled={busy} onPress={() => void run('esignSendCode', { channel })} testID="esign-send" />
            {v.code_sent_to ? <>
              <Field label={`Code sent to ${v.code_sent_to}`} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, ''))} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" maxLength={6} testID="esign-code" />
              <Button label="Confirm" style={small} disabled={busy || code.length !== 6} onPress={() => void run('esignCheckCode', { code })} testID="esign-confirm" hint={code.length !== 6 ? 'Enter the 6-digit code first' : undefined} />
            </> : null}
            {devCode ? <Small>Test code (local only): {devCode}</Small> : null}
          </>}
        </> : null}
      </View> : null}
      {v.licence ? <Small style={{ marginTop: space.sm }}>Licence on file: {[v.licence.licence_front && 'front', v.licence.licence_back && 'back', v.licence.selfie && 'selfie'].filter(Boolean).join(', ') || 'none yet'}{v.licence.verified ? ', verified' : ''}.</Small> : null}

      {codeOk ? <View style={step}>
        <Head>{`${n0 + 1}. Read`}</Head>
        <Check label={`I have read ${docsLabel}.`} on={v.viewed} onChange={() => { if (!v.viewed && !busy) void run('esignStep', { step: { kind: 'viewed' } }); }} testID="esign-viewed" />
      </View> : null}

      {codeOk && v.viewed && want.length > 0 ? <View style={step}>
        <Head right={<Small>{v.initials.filter((c) => want.some((t) => t.code === c)).length} of {want.length}</Small>}>{`${n0 + 2}. Initial the key terms`}</Head>
        {saved?.saved_initials && !initialsDone ? <View style={{ marginBottom: space.md }}>
          <Button label={`Initial all with your saved initials${saved.initials ? ` (${saved.initials})` : ''}`} style={small} disabled={busy} onPress={() => void run('esignUseSaved', { part: 'initials' })} testID="esign-saved-initials" />
          <Small>Read each term below first. Or initial each one yourself.</Small></View> : null}
        {want.map((t) => <View key={t.code} testID={`esign-term-${t.code}`} style={{ marginBottom: space.md }}>
          <Text style={[type.small, { color: color.body, marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>{t.title}.</Text> {t.text}</Text>
          {v.initials.includes(t.code)
            ? <Wrap style={{ alignItems: 'center' }}><Text style={[type.body, { color: color.ok }]}>✓ Initialled</Text>
                <Button label="Clear" variant="ghost" style={small} disabled={busy} onPress={() => void clearInitials(t.code)} hint={`Clear your initials for ${t.title} and initial again`} testID={`esign-clear-initials-${t.code}`} /></Wrap>
            : myInitials && !drawOwn[t.code]
              ? <View>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Initial ${t.title} with the same initials`} disabled={busy} onPress={() => void saveInitials(t.code, myInitials)} testID={`esign-reuse-initials-${t.code}`}
                    style={{ borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.ink, borderRadius: radius.md, padding: space.sm, alignItems: 'center', backgroundColor: color.white }}>
                    <Image source={{ uri: myInitials }} style={{ height: 72, width: '100%' }} resizeMode="contain" accessibilityIgnoresInvertColors />
                    <Small>Tap to initial here</Small></Pressable>
                  <Button label="Draw different initials" variant="outline" style={small} onPress={() => setDrawOwn((x) => ({ ...x, [t.code]: true }))} testID={`esign-draw-initials-${t.code}`} /></View>
              : <View>
                  <SignaturePad label={`Initials box for ${t.title}: draw your initials`} height={96} onSigned={(png) => setDrafts((x) => ({ ...x, [t.code]: png }))} />
                  <Button label="Save initials" variant="outline" style={small} disabled={busy || !drafts[t.code]} onPress={() => { const png = drafts[t.code]; if (png) void saveInitials(t.code, png); }}
                    hint={!drafts[t.code] ? 'Type your initials first' : undefined} testID={`esign-save-initials-${t.code}`} /></View>}
        </View>)}
      </View> : null}

      {codeOk && v.viewed && initialsDone ? <View style={step}>
        <Head>{`${n0 + (want.length > 0 ? 3 : 2)}. Consent`}</Head>
        {v.required_consents.map((c) => <Check key={c} label={DOC_CONSENTS[c] ?? c} on={v.consents.includes(c)} testID={`esign-consent-${c}`}
          onChange={() => { if (!v.consents.includes(c) && !busy) void run('esignStep', { step: { kind: 'consent', code: c } }); }} />)}
      </View> : null}

      {codeOk && v.viewed && initialsDone && consentsDone ? <View style={step}>
        <Head>{`${n0 + (want.length > 0 ? 4 : 3)}. Sign`}</Head>
        <Field label="Your full name, as on your ID" value={fullName} onChangeText={setFullName} onBlur={saveName} autoComplete="name" autoCapitalize="words" textContentType="name" testID="esign-full-name" />
        {nameSaved ? <Small style={{ marginTop: -space.sm, marginBottom: space.sm }}>Name saved.</Small> : null}
        {saved?.saved_signature ? <View style={{ marginBottom: space.sm }}>
          <Button label={usedSaved ? 'Your saved signature is in' : 'Sign with your saved signature'} variant={usedSaved ? 'ghost' : 'primary'} style={small} disabled={busy || usedSaved} onPress={useSavedSignature} testID="esign-saved-signature" />
          <Small>{usedSaved ? 'Press the button below to finish. To change it, draw a new one in the box.' : 'The one you used last time. Or draw a new one below.'}</Small></View> : null}
        {mySig && !sigPath && !sigBusy && !sigFailed ? <Button label="Tap to sign with the signature you drew" style={small} disabled={busy} onPress={() => saveSignature(mySig, ++sigSeq.current)} testID="esign-reuse-signature" /> : null}
        <SignaturePad key={padKey} label="Your signature" onSigned={drew} />
        {sigBusy ? <Notice>{`Checking your signature against the signature on your ID${sigWait >= 5 ? ` (${Math.floor(sigWait / 60)}:${String(sigWait % 60).padStart(2, '0')})` : ''}. This can take a few minutes. Keep this page open: the button below works once the check is done.`}</Notice> : null}
        {sigFailed && !sigBusy ? <Button label="Save my signature again" style={small} onPress={() => saveSignature(sigFailed, ++sigSeq.current)} testID="esign-sig-retry" /> : null}
        {nameDiffers ? <Small>This is not quite the name on your booking ({v.signer_name}). You can still sign: we check it and may ask you to confirm.</Small> : null}
      </View> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Text style={[type.small, { marginTop: space.md }]}>Your electronic signature and initials are binding. We record the time, IP address and device of each step, and the place (from your device if you allow it, otherwise from your internet address), in a certificate attached to your signed copy. Your drawn signature is compared with the signature on your ID.</Text>
    </View>
  );
}
