import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { forgetLoaded, useAct, useApp } from '@/app-state';
import type { EsignView } from '@/shared';
import { initialsLeft, initialsOf, progress, stageOf } from '@/logic/esign';
import { FILE_PATHS, SIGN } from '@/logic/investor';
import { locate } from '@/native';
import { color, space, type } from '@/theme';
import { Appear, Button, Card, Check, Field, H2, Notice, P, Small } from '@/ui/kit';
import { InitialBox, SignaturePad } from '@/ui/inputs';
import { useFile } from '@/ui/investor';

// Signing an investor's documents on the phone (features/signing/PackageSignForm.tsx and EsignFlow.tsx): the site's own
// signing session for documents (role investor), the same steps as the renter's agreement (app/trip/[number]/sign.tsx),
// then one signature for every open document, with the legal advice choice of an Investment Agreement.
export interface SignDoc { id: string; doc_type: string; title: string; signer_name: string; document_id: string; agreement_number: string | null }
export interface SignWords { terms: Array<{ code: string; title: string; text: string }>; consents: Record<string, string> }
type Body = { ids: string[]; op: 'start' | 'saved' | 'send_code' | 'check_code' | 'step' | 'use_saved'; session: string | undefined; channel: 'sms' | 'email' | undefined; code: string | undefined; step: Record<string, unknown> | undefined; part: undefined };

export function SignForm({ docs, words, onDone }: { docs: SignDoc[]; words: SignWords; onDone: () => void }) {
  const { api } = useApp();
  const file = useFile();
  const ids = docs.map((d) => d.id);
  const opened = useRef(Date.now());
  const [view, setView] = useState<EsignView | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const { busy, error, act, setError } = useAct();
  const [code, setCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [drawn, setDrawn] = useState<string | null>(null);
  const [mine, setMine] = useState<string | null>(null);
  const [padKey, setPadKey] = useState(0);
  const [advice, setAdvice] = useState<'' | 'obtained' | 'declined'>('');
  const [adviser, setAdviser] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const investment = docs.some((d) => d.doc_type === 'investment_agreement');
  const signer = docs[0]?.signer_name ?? '';

  const esign = async (name: string, b: Omit<Body, 'ids' | 'part'>) => {
    const r = await act(name, () => api.call('investor.esign', { body: { ...b, ids, part: undefined } as never }));
    if (r.ok) { const v = r.data as EsignView; setView(v); if (v.path) setPath(v.path); }
    return r;
  };
  const step = (name: string, s: Record<string, unknown>) => esign(name, { op: 'step', session: view!.id, step: s, channel: undefined, code: undefined });
  useEffect(() => {
    void esign('start', { op: 'start', session: undefined, channel: undefined, code: undefined, step: undefined }).then((r) => {
      if (r.ok) void locate().then((fix) => { if (fix) void api.call('investor.esign', { body: { ids, op: 'step', session: (r.data as EsignView).id, step: { kind: 'geolocation', lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy }, channel: undefined, code: undefined, part: undefined } as never }); });
    });
  }, [ids.join(':')]); // eslint-disable-line react-hooks/exhaustive-deps

  if (done) return <Appear><Notice tone="ok" title={SIGN.signed}>{done}</Notice></Appear>;
  if (!view) return error ? <Notice tone="bad">{error}</Notice> : <Small>{SIGN.preparing}</Small>;
  const stage = stageOf(view) === 'ready' && view.signature === 'drawn' && !path ? 'signature' : stageOf(view);
  const prog = progress(view);

  const finish = async () => {
    if (investment && !advice) { setError(SIGN.adviceMissing); return; }
    const r = await act('sign', () => api.call('investor.sign', { body: { ids, session: view.id, drawnPath: path ?? undefined, typedName: undefined, initials: initialsOf(signer),
      legalAdvice: investment ? (advice as 'obtained' | 'declined') : undefined, adviser: investment && advice === 'obtained' ? adviser.trim() || undefined : undefined,
      secondsToSign: Math.min(86_400, Math.round((Date.now() - opened.current) / 1000)) } as never }));
    if (!r.ok) return;
    forgetLoaded('investor.');
    setDone((r.data as { message?: string } | null)?.message ?? SIGN.done);
    onDone();
  };

  return (
    <View testID="portal-sign-form">
      {docs.length > 1 ? <Small testID="package-docs">{SIGN.oneForAll(docs.length, docs.map((d) => d.title).join(', '))}</Small> : null}
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: prog.total, now: prog.done }} style={{ height: 6, borderRadius: 3, backgroundColor: color.line, marginVertical: space.sm }}>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: color.red, width: `${Math.round((prog.done / prog.total) * 100)}%` }} />
      </View>
      {error ? <Notice tone="bad">{error}</Notice> : null}

      {stage === 'code' ? <Appear>
        <H2>{SIGN.confirmTitle(false)}</H2>
        <P>{view.channels.length ? SIGN.codeLead(signer.split(/\s+/)[0] ?? signer) : SIGN.noChannel(signer)}</P>
        {view.code_sent_to ? <>
          <Small>{SIGN.codeSentTo(view.code_sent_to)}</Small>
          {view.devCode ? <Notice>{SIGN.testCode(view.devCode)}</Notice> : null}
          <Field label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" maxLength={7} testID="esign-code" />
          <Button label={SIGN.confirm} onPress={() => void esign('check', { op: 'check_code', session: view.id, code, channel: undefined, step: undefined })} busy={busy === 'check'} disabled={code.replace(/\D/g, '').length !== 6} />
        </> : null}
        {view.channels.map((c) => <Button key={c.channel} variant="outline" label={`${view.code_sent_to ? SIGN.newCode : SIGN.sendCode}: ${SIGN.channel(c.channel === 'sms', c.to)}`}
          onPress={() => void esign(`send-${c.channel}`, { op: 'send_code', session: view.id, channel: c.channel, code: undefined, step: undefined })} busy={busy === `send-${c.channel}`} />)}
      </Appear> : null}

      {stage === 'read' ? <Appear>
        <H2>{SIGN.readTitle}</H2>
        {docs.map((d) => <Button key={d.id} variant="outline" label={`${SIGN.openPdf}: ${d.title}`} onPress={() => void file.open(FILE_PATHS.signDoc(d.document_id))} busy={file.busy === FILE_PATHS.signDoc(d.document_id)} testID="sign-read" />)}
        {file.error ? <Notice tone="bad">{file.error}</Notice> : null}
        <Check label={SIGN.haveRead(SIGN.docsLabel(docs.length))} on={view.viewed} onChange={(v) => { if (v) void step('viewed', { kind: 'viewed' }); }} testID="esign-viewed" />
      </Appear> : null}

      {stage === 'initials' ? <Appear>
        <H2>{SIGN.initialsTitle}</H2>
        <Small>{SIGN.initialsOf(view.required_initials.length - initialsLeft(view).length, view.required_initials.length)}</Small>
        {initialsLeft(view).slice(0, 1).map((c) => {
          const t = words.terms.find((x) => x.code === c);
          return (
            <Card key={c}>
              <Text style={type.h3}>{t?.title ?? c.replace(/_/g, ' ')}</Text>
              {t?.text ? <Text style={[type.body, { marginVertical: space.sm }]}>{t.text}</Text> : null}
              <InitialBox title={t?.title ?? c.replace(/_/g, ' ')} mine={mine} busy={busy === `initial-${c}`} testID={`initial-${c}`}
                onSave={(png) => void step(`initial-${c}`, { kind: 'initial', code: c, png }).then((r) => { if (r.ok) setMine(png); })} />
            </Card>
          );
        })}
      </Appear> : null}

      {stage === 'consents' ? <Appear>
        <H2>{SIGN.consentTitle}</H2>
        {view.required_consents.map((c) => <Check key={c} label={words.consents[c] ?? c} on={view.consents.includes(c)} onChange={(v) => { if (v && !view.consents.includes(c)) void step(`consent-${c}`, { kind: 'consent', code: c }); }} testID={`esign-consent-${c}`} />)}
      </Appear> : null}

      {stage === 'signature' ? <Appear>
        <H2>{SIGN.signTitle}</H2>
        <Field label={SIGN.fullName} value={fullName} onChangeText={setFullName} autoCapitalize="words" autoComplete="name" testID="full-name" />
        <SignaturePad key={padKey} label={SIGN.sigBox} onSigned={setDrawn} />
        <Button label={SIGN.signTitle} onPress={() => void step('signature', { kind: 'signature', png: drawn, fullName: fullName.trim() }).then((r) => {
          if (!r.ok && (r as { code?: string }).code === 'redraw') { setDrawn(null); setPadKey((k) => k + 1); }
        })} busy={busy === 'signature'} disabled={!drawn || fullName.trim().length < 3} testID="use-signature" />
      </Appear> : null}

      {stage === 'ready' ? <Appear>
        {investment ? <>
          <H2>{SIGN.adviceLegend}</H2>
          <Check label={SIGN.adviceObtained} on={advice === 'obtained'} onChange={() => setAdvice('obtained')} error={error === SIGN.adviceMissing ? error : null} testID="package-advice-obtained" />
          <Check label={SIGN.adviceDeclined} on={advice === 'declined'} onChange={() => setAdvice('declined')} testID="package-advice-declined" />
          {advice === 'obtained' ? <Field label={SIGN.adviser} value={adviser} onChangeText={setAdviser} autoCapitalize="words" /> : null}
        </> : null}
        <Small testID="package-consent">{SIGN.consent(docs.length)}</Small>
        <Button label={busy === 'sign' ? SIGN.signing : docs.length > 1 ? SIGN.signAll(docs.length) : SIGN.sign} onPress={() => void finish()} busy={busy === 'sign'} testID="package-sign" style={{ marginTop: space.md }} />
      </Appear> : null}
      {stage !== 'ready' && stage !== 'done' ? <Small style={{ marginTop: space.sm }}>{SIGN.stepsLeft}</Small> : null}
      <Small style={{ marginTop: space.sm }}>{SIGN.footer}</Small>
    </View>
  );
}

/** The summary of the details a document is filled in from (SignSummary): check them before signing. */
export function SignSummary({ rows, next }: { rows: Array<{ label: string; value: string }>; next: string }) {
  if (!rows.length) return null;
  return (
    <Card testID="sign-summary">
      {rows.map((r, i) => <View key={i} style={{ paddingVertical: 4 }}><Small>{r.label}</Small><Text style={[type.body, { color: color.ink }]}>{r.value}</Text></View>)}
      <Small style={{ marginTop: space.sm, color: color.ink }}>{next}</Small>
    </Card>
  );
}
