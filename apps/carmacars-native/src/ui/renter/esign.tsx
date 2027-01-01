import { Bullets } from '@/ui/bullets';
import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { useAct } from '@/app-state';
import type { AgreementBlock, ApiResult, EsignView } from '@/shared';
import { consentsLeft, initialsLeft, progress, stageOf, type SignStage } from '@/logic/esign';
import { locate } from '@/native';
import { color, font, space, type } from '@/theme';
import { Button, Card, Check, Field, H2, Notice, P, Small } from '@/ui/kit';
import { InitialBox, SignaturePad } from '@/ui/inputs';

// The steps of a signing session (migration 0154), one screen at a time: the one-time code, the document to read, the
// key terms to initial, the e-signing statements and the drawn signature. The agreement (sign.tsx) and a booking
// amendment (change.tsx) both use it, each with its own route; the screen draws the last step and signs.
export type EsignBody = { op: 'start' | 'send_code' | 'check_code' | 'step'; session?: string; channel?: 'sms' | 'email'; code?: string; step?: Record<string, unknown> };
export type EsignState = EsignView & { path?: string; devCode?: string };
export type EsignCall = (body: EsignBody) => Promise<ApiResult<EsignState> & { code?: string }>;

export function Block({ b }: { b: AgreementBlock }) {
  if (b.t === 'title') return <Text style={[type.h2, { marginBottom: space.sm }]}>{b.text}</Text>;
  if (b.t === 'h2' || b.t === 'h3') return <Text style={[type.h3, { marginTop: space.md, marginBottom: space.xs }]}>{b.text}</Text>;
  if (b.t === 'p') return <Text style={[type.body, { marginBottom: space.sm }]}>{b.text}</Text>;
  if (b.t === 'ul' || b.t === 'ol') return <Bullets items={b.items ?? []} ordered={b.t === 'ol'} style={{ marginBottom: space.sm }} />;
  if (b.t === 'table') return <View style={{ marginBottom: space.sm }}>{((b.rows ?? []) as string[][]).map((r, i) => <Text key={i} style={type.body}><Text style={{ fontFamily: font.semi }}>{r[0]}</Text>{r.length > 1 ? `: ${r.slice(1).join(' · ')}` : ''}</Text>)}</View>;
  return null;
}

/** Runs the session: starts it, records where it is signed when the phone allows it, and draws every step before the last. */
export function EsignSteps({ call, legal, blocks, terms, consentText, readLabel, readTitle, pdf, onState }: {
  call: EsignCall; legal: string; blocks: AgreementBlock[]; terms: Array<{ code: string; title: string; text: string }>; consentText: Record<string, string>;
  readTitle: string; readLabel: string; pdf?: () => void; onState: (s: { view: EsignState; stage: SignStage; path: string | null }) => void;
}) {
  const { busy, error, act } = useAct();
  const [view, setView] = useState<EsignState | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [drawn, setDrawn] = useState<string | null>(null);
  // the initials drawn once: one tap puts them on each next term
  const [mine, setMine] = useState<string | null>(null);
  // REQ-186 (5420): the full name in its own field; the signature itself is always drawn
  const [fullName, setFullName] = useState('');
  const [padKey, setPadKey] = useState(0);
  // the drawing made before the app was closed
  const [kept, setKept] = useState<string | null>(null);
  const run = async (name: string, body: EsignBody) => {
    const r = await act(name, () => call(body) as never) as unknown as ApiResult<EsignState> & { code?: string };
    if (r.ok) { setView(r.data); if (r.data.path) setPath(r.data.path); }
    // coming back (at the start, or once the code is confirmed): the name and the drawing
    if (r.ok && r.data.kept) { if (r.data.kept.full_name) setFullName(r.data.kept.full_name); if (r.data.path) setKept(r.data.kept.signature_png); }
    return r;
  };
  useEffect(() => {
    void run('start', { op: 'start' }).then((r) => {
      if (r.ok) void locate().then((fix) => { if (fix) void call({ op: 'step', session: r.data.id, step: { kind: 'geolocation', lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy } }); });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // a signing picked up again later has its drawn signature on the server but not on this screen: it is drawn again
  const stage: SignStage | null = view ? (stageOf(view) === 'ready' && view.signature === 'drawn' && !path ? 'signature' : stageOf(view)) : null;
  useEffect(() => { if (view && stage) onState({ view, stage, path }); }, [view, stage, path]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!view) return error ? <Notice tone="bad">{error}</Notice> : <Small>Starting the signing</Small>;
  const step = (name: string, s: Record<string, unknown>) => run(name, { op: 'step', session: view.id, step: s });
  const prog = progress(view);
  const who = legal || view.signer_name;
  return (
    <View>
      <Small>Step {Math.min(prog.done + 1, prog.total)} of {prog.total} · signing as {who}</Small>
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: prog.total, now: prog.done }} style={{ height: 6, borderRadius: 3, backgroundColor: color.line, marginVertical: space.sm }}>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: color.red, width: `${Math.round((prog.done / prog.total) * 100)}%` }} />
      </View>
      {error ? <Notice tone="bad">{error}</Notice> : null}

      {stage === 'code' ? (<>
        <H2>Confirm it is you</H2>
        {view.code_sent_to ? (<>
          <P>We sent a 6-digit code to {view.code_sent_to}.</P>
          {view.devCode ? <Notice>Test code: {view.devCode}</Notice> : null}
          <Field label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" maxLength={7} />
          <Button label="Continue" onPress={() => void run('check', { op: 'check_code', session: view.id, code })} busy={busy === 'check'} disabled={code.replace(/\D/g, '').length !== 6} />
        </>) : <P>We send a one-time code before you sign.</P>}
        {view.channels.map((c) => <Button key={c.channel} label={`${view.code_sent_to ? 'Send a new code' : 'Send the code'} by ${c.channel === 'sms' ? 'text' : 'email'} to ${c.to}`} variant="outline"
          onPress={() => void run(`send-${c.channel}`, { op: 'send_code', session: view.id, channel: c.channel })} busy={busy === `send-${c.channel}`} />)}
      </>) : null}

      {stage === 'read' ? (<>
        <H2>{readTitle}</H2>
        <Card style={{ backgroundColor: color.field }}>{blocks.map((b, i) => <Block key={i} b={b} />)}</Card>
        {pdf ? <Button label="Download PDF" variant="outline" onPress={pdf} testID="agreement-pdf" /> : null}
        <Button label={readLabel} onPress={() => void step('viewed', { kind: 'viewed' })} busy={busy === 'viewed'} testID="viewed" />
      </>) : null}

      {stage === 'initials' ? (<>
        <H2>Initial the key terms</H2>
        {initialsLeft(view).slice(0, 1).map((c) => {
          const t = terms.find((x) => x.code === c);
          return (
            <Card key={c}>
              <Text style={type.h3}>{t?.title ?? c.replace(/_/g, ' ')}</Text>
              {t?.text ? <Text style={[type.body, { marginVertical: space.sm }]}>{t.text}</Text> : null}
              <InitialBox title={t?.title ?? c.replace(/_/g, ' ')} mine={mine} busy={busy === `initial-${c}`} testID={`initial-${c}`}
                onSave={(png) => void step(`initial-${c}`, { kind: 'initial', code: c, png }).then((r) => { if (r.ok) setMine(png); })} />
              <Small>{initialsLeft(view).length - 1} more after this one.</Small>
            </Card>
          );
        })}
      </>) : null}

      {stage === 'consents' ? (<>
        <H2>Signing electronically</H2>
        {view.required_consents.map((c) => (
          <Check key={c} label={consentText[c] ?? c} on={view.consents.includes(c)} onChange={(v) => { if (v && !view.consents.includes(c)) void step(`consent-${c}`, { kind: 'consent', code: c }); }} testID={`consent-${c}`} />
        ))}
        <Small>{consentsLeft(view).length} left to tick.</Small>
      </>) : null}

      {stage === 'signature' ? (<>
        <H2>Your signature</H2>
        <Field label="Your full name, as on your ID" value={fullName} onChangeText={setFullName} autoCapitalize="words" autoComplete="name" testID="full-name" />
        <SignaturePad key={padKey} label={`Sign as ${who}`} onSigned={setDrawn} />
        <Button label="Use this signature" onPress={() => void step('signature', { kind: 'signature', png: drawn, fullName: fullName.trim() }).then((r) => {
          // the drawing looked different from the ID: an empty box to draw again
          if (!r.ok && r.code === 'redraw') { setDrawn(null); setPadKey((k) => k + 1); }
        })} busy={busy === 'signature'} disabled={!drawn || fullName.trim().length < 3} testID="use-signature" />
        <Small>Your drawn signature is compared with the signature on your ID.</Small>
      </>) : null}
      {kept && path && stage === 'ready' ? (<View testID="kept-signature">
        <Small>Your signature is saved.</Small>
        <Image source={{ uri: kept }} style={{ height: 96, backgroundColor: color.field, marginBottom: space.sm }} resizeMode="contain" accessibilityLabel="The signature you drew" />
        <Button label="Draw it again" variant="outline" onPress={() => { setKept(null); setPath(null); }} />
      </View>) : null}
      {stage === 'done' ? <Notice tone="ok" title="Signed">Your signature is recorded.</Notice> : null}
    </View>
  );
}
