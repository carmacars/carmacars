import { keep } from '@/logic/keep';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useRouter } from 'expo-router';
import { forgetLoaded, useApp, useLoad } from '@/app-state';
import { locate, openSite } from '@/native';
import { color, font, radius, space, type, TITLE } from '@/theme';
import { Appear, Badge, Busy, Button, Card, Check, Chip, Failed, Field, Notice, Row, Screen, Small, Wrap } from '@/ui/kit';
import { SignaturePad } from '@/ui/inputs';
import { breakable } from '@/ui/account/parts';
import { COMMON, ESIGN, initialsOf, PREPARE, PROGRESS, ownerStepsHint, WITNESS_FORM, witnessErrors, type ProgressItem, type SummaryRow } from '../../../../web/src/features/app-words/owner-docs.ts';

// The owner's documents and their signing (REQ-844 slice 4): the website's agreement view, progress list, key values,
// document preparation and signing steps (src/features/signing on the site), drawn natively. The words are the site's own
// (web/src/features/app-words/owner-docs.ts); the server decides every step, as on the site.
export * from '../../../../web/src/features/app-words/owner-docs.ts';

type R<T> = { ok: true; data: T; next?: string } | { ok: false; code: string; message: string; fieldErrors?: Record<string, string> };
/** A read or a step of this area's routes (their answers are typed here, by the screen that reads them). */
export function useOwnerApi() {
  const { api } = useApp();
  return <T,>(id: string, o?: { params?: Record<string, string>; body?: unknown }) => (api.call as unknown as (id: string, o?: unknown) => Promise<R<T>>)(id, o);
}

// ---------------------------------------------------------------- the agreement on screen (the site's AgreementView)
export type DocBlock =
  | { t: 'title' | 'h2' | 'h3' | 'p'; text: string }
  | { t: 'ul' | 'ol'; items: string[] }
  | { t: 'table'; head: string[]; rows: string[][]; kv?: boolean }
  | { t: 'signatures'; rows: Array<{ party: string; name: string; signature: string; when: string }> }
  | { t: 'initials'; rows: Array<{ code: string; title: string; text: string; when?: string | null }> };

/** "**bold**" and two spaces (one part per line), as the site writes a value. */
function Inline({ s, style }: { s: string; style?: object }) {
  const parts = s.split(/ {2,}/);
  return (
    <Text style={style}>
      {parts.map((p, i) => (
        <Fragment key={i}>{i > 0 ? '\n' : ''}{p.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((x, k) => (x.startsWith('**') ? <Text key={k} style={{ fontFamily: font.semi, color: color.ink }}>{x.slice(2, -2)}</Text> : x))}</Fragment>
      ))}
    </Text>
  );
}
export function AgreementBlocks({ blocks, testID }: { blocks: DocBlock[]; testID?: string }) {
  return (
    <View testID={testID}>
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'title': return <Text key={i} accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>{b.text}</Text>;
          case 'h2': return <Text key={i} accessibilityRole="header" style={[type.h3, { marginTop: space.lg, marginBottom: space.xs }]}>{b.text}</Text>;
          case 'h3': return <Inline key={i} s={b.text} style={[type.body, { fontFamily: font.semi, color: color.ink, marginTop: space.sm, marginBottom: 2 }]} />;
          case 'p': return <Inline key={i} s={b.text} style={[type.body, { marginBottom: space.sm }]} />;
          case 'ul': case 'ol': return <View key={i} style={{ marginBottom: space.sm }}>{b.items.map((it, k) => <Row key={k} style={{ alignItems: 'flex-start' }}><Text style={[type.body, { width: 22 }]}>{b.t === 'ol' ? `${k + 1}.` : '•'}</Text><View style={{ flex: 1 }}><Inline s={it} style={type.body} /></View></Row>)}</View>;
          case 'table': return (
            <View key={i} style={{ marginBottom: space.sm }} accessibilityLabel={b.head.join(' and ')}>
              {b.rows.map((r, k) => (
                <View key={k} style={s.tRow}>
                  <Inline s={r[0] ?? ''} style={[type.body, { fontFamily: font.semi, color: color.ink }]} />
                  {r.slice(1).map((cell, j) => <View key={j}>{!b.kv && b.head[j + 1] ? <Text style={type.small}>{b.head[j + 1]}</Text> : null}<Inline s={cell} style={type.body} /></View>)}
                </View>
              ))}
            </View>);
          case 'signatures': return <View key={i} style={{ marginBottom: space.sm }}>{b.rows.map((r, k) => <View key={k} style={s.tRow}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{r.party}</Text><Text style={type.body}>{r.name}</Text><Text style={type.body}>{r.signature}</Text><Text style={type.small}>{r.when}</Text></View>)}</View>;
          case 'initials': return <View key={i} style={{ marginBottom: space.sm }}>{b.rows.map((r) => <Text key={r.code} style={[type.body, { marginBottom: space.xs }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>{r.title}.</Text> {r.text}{r.when ? ` Initialled ${r.when}.` : ''}</Text>)}</View>;
          default: return null;
        }
      })}
    </View>
  );
}

/** A section that opens on a tap (the site's details and summary). */
export function Fold({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={s.fold} testID={testID}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((x) => !x)} style={s.foldHead}>
        <Text style={[type.h3, { flex: 1, fontSize: 16 }]}>{title}</Text>
        <Text style={{ fontSize: 22, color: color.red }} accessibilityElementsHidden>{open ? '−' : '+'}</Text>
      </Pressable>
      {open ? <Appear style={{ paddingBottom: space.md }}>{children}</Appear> : null}
    </View>
  );
}

/** The small red line above a page title (the site's pt-kicker). */
export const Kicker = ({ children }: { children: ReactNode }) => <Text style={[type.eyebrow, { color: color.red, marginBottom: space.xs }]}>{children}</Text>;
/** "Signed" and nothing else to do (the site's ow-status--paid). */
export function DoneBox({ title, body, children, testID }: { title: string; body: string; children?: ReactNode; testID?: string }) {
  return <Appear><View style={s.done} testID={testID}><Text style={[type.h2, { color: color.ok }]}>{title}</Text><Text style={[type.body, { marginTop: space.xs }]}>{body}</Text>{children}</View></Appear>;
}
/** A screen whose read failed: the server's sentence and Try again; a page that is not there says so. */
export function LoadFailed({ error, code, onRetry }: { error: string | null; code: string | null; onRetry: () => void }) {
  const router = useRouter();
  // REQ-1116: a page this account does not hold (a partner page for an owner) offers the way home, not Try again (the site sends them home)
  if (code === 'not_partner' || code === 'forbidden' || code === 'no_access') return <Screen><Notice tone="bad">{error ?? COMMON.notFound}</Notice><Button label="Go to my home" variant="outline" onPress={() => router.replace('/')} /></Screen>;
  return code === 'not_found' ? <Screen><Notice tone="bad">{COMMON.notFound}</Notice><Button label="Go to my home" variant="outline" onPress={() => router.replace('/')} /></Screen> : <Failed message={error ?? COMMON.notFound} onRetry={onRetry} />;
}
/** Opens a signed copy: the same 5-minute link as the site's /owner/documents/[id]. */
export function useOpenDoc() {
  const call = useOwnerApi();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = async (id: string) => {
    setBusy(id); setError(null);
    const r = await call<{ url: string }>('owner.docFile', { params: { id } });
    setBusy(null);
    if (r.ok) await openSite(r.data.url); else setError(r.message);
  };
  return { open, busy, error };
}

// ---------------------------------------------------------------- progress and the key values (the site's Progress.tsx)
export function SignProgress({ items, title = PROGRESS.title }: { items: ProgressItem[]; title?: string }) {
  const { open } = useApp();
  // REQ-1323: the dot follows the first line when the phone's text is larger
  const grow = (Math.min(useWindowDimensions().fontScale, 1.5) - 1) * type.body.lineHeight / 2;
  if (!items.length) return null;
  const done = items.filter((i) => i.done).length;
  return (
    <Card testID="sign-progress">
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><Text style={type.h3}>{title}</Text><Badge label={PROGRESS.count(done, items.length)} tone={done === items.length ? 'muted' : 'red'} /></Row>
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: items.length, now: done }} style={s.bar}><View style={[s.barFill, { width: `${Math.round((done / items.length) * 100)}%` }]} /></View>
      {items.map((i, n) => (
        <Appear key={i.key} delay={Math.min(n, 6) * 40}>
          <Row style={{ alignItems: 'flex-start', marginBottom: space.sm }}>
            <View style={[s.dot, { marginTop: 5 + grow, backgroundColor: i.done ? color.ok : color.white, borderColor: i.done ? color.ok : color.red }]} />
            <Text style={[type.body, { flex: 1 }]}>
              <Text style={{ fontFamily: font.semi, color: color.ink }}>{i.label}</Text>{i.note ? `: ${i.note}` : ''}
              {!i.done && i.href && !i.here && !i.href.startsWith('#') ? <Text> · <Text accessibilityRole="link" style={s.link} onPress={() => open(i.href!)}>{PROGRESS.open}</Text></Text> : null}
              {!i.done && i.here ? PROGRESS.here : ''}
            </Text>
          </Row>
        </Appear>
      ))}
    </Card>
  );
}
export function SignSummary({ rows, title = PROGRESS.summaryTitle, next }: { rows: SummaryRow[]; title?: string; /** what to do once checked */ next?: string }) {
  const { open } = useApp();
  if (!rows.length) return null;
  return (
    <Card testID="sign-summary-values">
      <Text style={[type.h3, { marginBottom: space.sm }]}>{title}</Text>
      {rows.map((r, n) => (
        <View key={`${r.label}-${n}`} style={{ paddingVertical: space.xs, borderTopWidth: n ? StyleSheet.hairlineWidth : 0, borderTopColor: color.line }}>
          <Text style={type.label}>{r.label}</Text>
          <Text style={type.body}>{keep(breakable(r.value || PROGRESS.notGiven))}</Text>
          {r.fix ? <Text accessibilityRole="link" style={[s.link, { paddingVertical: 12, minHeight: 44, alignSelf: 'flex-start' }]} onPress={() => open(r.fix!)} testID="sign-fix">{PROGRESS.fix}</Text> : null}
        </View>
      ))}
      {next ? <Small style={{ marginTop: space.sm, color: color.ink }}>{next}</Small> : null}
    </Card>
  );
}

// ---------------------------------------------------------------- preparing the documents (the site's PrepareDocs)
/** Each document made ready for signature, one request per document (one retry after two seconds), then the screen reloads. */
export function Prepare({ targets, titles, onDone }: { targets: unknown[]; titles: string[]; onDone: () => void }) {
  const call = useOwnerApi();
  const [done, setDone] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const cycles = useRef(0);
  useEffect(() => {
    let live = true;
    void (async () => {
      setError(null);
      for (let i = 0; i < targets.length; i++) {
        let last = ''; let good = false;
        for (let attempt = 0; attempt < 2 && !good && live; attempt++) {
          if (attempt) await new Promise((r) => setTimeout(r, 2000));
          const r = await call('owner.prepare', { body: { target: targets[i] } });
          if (r.ok) good = true; else { last = r.code === 'offline' ? PREPARE.dropped : r.message; if (r.code === 'auth' || r.code === 'not_owner') break; }
        }
        if (!live) return;
        if (!good) { setError(last || PREPARE.failed); return; }
        setDone(i + 1);
      }
      cycles.current++;
      if (cycles.current > 3) { setError(PREPARE.loop); return; }
      if (live) onDone();
    })();
    return () => { live = false; };
  }, [run]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View testID="prepare-docs">
      {error ? (
        <Notice tone="bad" title={PREPARE.errorTitle}>
          <Text style={[type.body, { color: color.red }]}>{error} {PREPARE.errorRest}</Text>
          <Button label={PREPARE.retry} onPress={() => { cycles.current = 0; setRun((n) => n + 1); }} testID="prepare-docs-retry" style={{ marginTop: space.sm }} />
        </Notice>
      ) : <Small style={{ marginBottom: space.sm }}>{PREPARE.working(done, targets.length)}</Small>}
      {titles.map((t, i) => <Small key={t + i}>• {t}{i < done ? PREPARE.ready : ''}</Small>)}
    </View>
  );
}

// ---------------------------------------------------------------- the signing steps (the site's EsignFlow, context "documents")
export interface EsignDoc { kind: 'packet' | 'request' | 'schedule_change' | 'govform' | 'partner_booking'; ref: string; sha: string; title: string }
export interface Term { code: string; title: string; text: string }
/** What a page's signing offers (the server builds it from the site's own lists). */
export interface SignBox { docs: EsignDoc[]; role: 'owner' | 'partner'; signer: string; docsLabel: string; consent: string; button: string; terms: Term[]; consents: Record<string, string>;
  plain: Array<{ code: string; title?: string; text: string }>; statements: string[] }
export interface EsignReady { session: string; method: 'drawn'; drawnPath: string; typedName: string }
interface View0 { id: string; signer_name: string; channels: Array<{ channel: 'sms' | 'email'; to: string }>; code_sent_to: string | null; verified: boolean; viewed: boolean; code_required: boolean;
  required_initials: string[]; required_consents: string[]; initials: string[]; consents: string[]; signature: 'drawn' | 'typed' | null; ready: boolean; default_channel?: 'sms' | 'email' | null; email_held?: boolean; devCode?: string; path?: string }
const STEP_WAIT_MS = 60_000;

export function EsignSteps({ box, onReady }: { box: SignBox; onReady: (r: EsignReady | null, missing: string) => void }) {
  const call = useOwnerApi();
  const [v, setV] = useState<View0 | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [channel, setChannel] = useState<'sms' | 'email'>('sms');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [fullName, setFullName] = useState('');
  const [nameSaved, setNameSaved] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string | null>>({});
  const [myInitials, setMyInitials] = useState<string | null>(null);
  const [drawOwn, setDrawOwn] = useState<Record<string, boolean>>({});
  const [mySig, setMySig] = useState<string | null>(null);
  const [sigPath, setSigPath] = useState<string | null>(null);
  const [sigBusy, setSigBusy] = useState(false);
  const [sigFailed, setSigFailed] = useState<string | null>(null);
  const [padKey, setPadKey] = useState(0);
  const sigTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sigSeq = useRef(0);
  const geoAsked = useRef(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const send = (op: 'start' | 'send_code' | 'check_code' | 'step', o: { session?: string; channel?: 'sms' | 'email'; code?: string; step?: Record<string, unknown> } = {}) =>
    call<View0>('owner.esign', { body: { op, docs: box.docs, role: box.role, session: o.session, channel: o.channel, code: o.code, step: o.step } });

  useEffect(() => {
    let live = true;
    void send('start').then((r) => { if (!live) return; if (r.ok) { setV(r.data); setChannel(r.data.default_channel ?? r.data.channels[0]?.channel ?? 'email'); } else setErr(r.message); });
    return () => { live = false; if (sigTimer.current) clearTimeout(sigTimer.current); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const codeOk = !!v && (v.verified || !v.code_required);
  // the place, once identity is confirmed (or not asked for), when the phone allows it
  useEffect(() => {
    if (!v || !codeOk || geoAsked.current) return;
    geoAsked.current = true;
    void locate().then((fix) => { if (fix) void send('step', { session: v.id, step: { kind: 'geolocation', lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy } }); });
  }, [codeOk]); // eslint-disable-line react-hooks/exhaustive-deps

  // one step at a time, in order; a step that takes over a minute ends with an error the signer can act on
  const run = (f: () => Promise<R<View0>>, waitMs: number | null = STEP_WAIT_MS): Promise<{ data: View0 | null; code?: string }> => {
    const p = queue.current.then(async () => {
      setBusy(true); setErr(null);
      try {
        const r = waitMs === null ? await f() : await Promise.race([f(), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), waitMs))]);
        if (r.ok) { setV(r.data); if (r.data.devCode) setDevCode(r.data.devCode); return { data: r.data }; }
        setErr(r.message); return { data: null, code: r.code };
      } catch { setErr(ESIGN.stepFailed); return { data: null }; } finally { setBusy(false); }
    });
    queue.current = p.catch(() => undefined);
    return p;
  };
  const want = v ? box.terms.filter((t) => v.required_initials.includes(t.code)) : [];
  function missing(): string {
    if (!v) return ESIGN.missLoading;
    const done = want.filter((t) => v.initials.includes(t.code)).length;
    if (!codeOk) return ESIGN.missCode;
    if (!v.viewed) return ESIGN.missRead(box.docsLabel);
    if (done < want.length) return ESIGN.missInitials(done, want.length);
    if (!v.required_consents.every((c) => v.consents.includes(c))) return ESIGN.missConsents;
    if (fullName.trim().length < 3) return ESIGN.missName;
    if (!nameSaved) return busy ? ESIGN.missNameSaving : ESIGN.missNameFailed;
    if (sigFailed) return ESIGN.missSigFailed;
    if (sigBusy) return ESIGN.missSigBusy;
    if (!sigPath) return ESIGN.missSig;
    return ESIGN.missOther;
  }
  useEffect(() => {
    if (v?.ready && sigPath && !sigBusy && nameSaved) onReady({ session: v.id, method: 'drawn', drawnPath: sigPath, typedName: nameSaved }, '');
    else onReady(null, missing());
  }, [v, sigPath, sigBusy, nameSaved, fullName, sigFailed, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  // the name saves as it is typed, after a short pause
  useEffect(() => {
    const n = fullName.trim();
    if (!v || n.length < 3 || n === nameSaved) return;
    const t = setTimeout(() => { void run(() => send('step', { session: v.id, step: { kind: 'full_name', fullName: n } })).then((d) => { if (d.data) setNameSaved(n); }); }, 700);
    return () => clearTimeout(t);
  }, [fullName]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!v) return <Small>{err ?? ESIGN.preparing}</Small>;
  const saveSignature = (png: string, seq: number) => {
    setSigBusy(true); setSigFailed(null);
    void run(() => send('step', { session: v.id, step: { kind: 'signature', png, fullName: nameSaved || fullName.trim() || undefined } }), null).then((d) => {
      if (seq !== sigSeq.current) return;
      const redraw = d.code === 'redraw';
      if (redraw) setPadKey((k) => k + 1);
      const p = d.data?.path ?? null;
      setSigPath(p); setSigBusy(false); setSigFailed(!p && !redraw ? png : null);
      if (p) setMySig(png); else if (redraw) setMySig(null);
    });
  };
  const drew = (png: string | null) => {
    if (sigTimer.current) clearTimeout(sigTimer.current);
    const seq = ++sigSeq.current;
    setSigFailed(null);
    if (!png) { setSigPath(null); setSigBusy(false); return; }
    setSigBusy(true);
    sigTimer.current = setTimeout(() => saveSignature(png, seq), 600);
  };
  const saveInitials = (c: string, png: string) => run(() => send('step', { session: v.id, step: { kind: 'initial', code: c, png } })).then((d) => { if (d.data) { setDrafts((x) => ({ ...x, [c]: null })); setMyInitials(png); } });
  const clearInitials = (c: string) => run(() => send('step', { session: v.id, step: { kind: 'initial_clear', code: c } })).then((d) => { if (d.data) { setDrafts((x) => ({ ...x, [c]: null })); setSigPath(null); } });
  const initialsDone = want.every((t) => v.initials.includes(t.code));
  const consentsDone = v.required_consents.every((c) => v.consents.includes(c));
  const askCode = v.code_required || v.verified || showCode;
  const n0 = askCode ? 1 : 0;
  return (
    <View testID="esign-flow">
      {!askCode ? <Button label={ESIGN.codeOptional} variant="outline" onPress={() => setShowCode(true)} testID="esign-code-open" /> : null}
      {askCode ? (
        <Step n={1} title={ESIGN.stepCode(v.code_required)} done={v.verified} badge={v.verified ? ESIGN.confirmed : undefined}>
          {!v.verified ? (<>
            <Small style={{ marginBottom: space.sm }}>{ESIGN.codeWhy(v.signer_name.split(' ')[0] ?? '')}</Small>
            {v.channels.length === 0 ? <Notice tone="bad">{ESIGN.noChannel(v.signer_name)}</Notice> : (<>
              <Wrap style={{ marginBottom: space.sm }}>{v.channels.map((c) => <Chip key={c.channel} label={ESIGN.channel(c.channel, c.to, !!v.email_held)} on={channel === c.channel} onPress={() => setChannel(c.channel)} testID={`esign-channel-${c.channel}`} />)}</Wrap>
              {!v.channels.some((c) => c.channel === 'sms') ? <Small>{ESIGN.noMobile}</Small> : null}
              <Button label={v.code_sent_to ? ESIGN.sendNew : ESIGN.send} variant="outline" busy={busy} onPress={() => void run(() => send('send_code', { session: v.id, channel }))} testID="esign-send" />
              {v.code_sent_to ? (<>
                <Field label={ESIGN.codeSentTo(v.code_sent_to)} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, ''))} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" maxLength={6} testID="esign-code" />
                <Button label={ESIGN.confirm} disabled={busy || code.length !== 6} onPress={() => void run(() => send('check_code', { session: v.id, code }))} testID="esign-confirm" />
              </>) : null}
              {devCode ? <Small>{ESIGN.devCode(devCode)}</Small> : null}
            </>)}
          </>) : null}
        </Step>
      ) : null}

      {codeOk ? (
        <Step n={n0 + 1} title={ESIGN.stepRead} done={v.viewed}>
          <Check label={ESIGN.readBox(box.docsLabel)} on={v.viewed} onChange={() => { if (!v.viewed && !busy) void run(() => send('step', { session: v.id, step: { kind: 'viewed' } })); }} testID="esign-viewed" />
        </Step>
      ) : null}

      {codeOk && v.viewed && want.length > 0 ? (
        <Step n={n0 + 2} title={ESIGN.stepInitials} done={initialsDone} badge={`${v.initials.filter((c) => want.some((t) => t.code === c)).length} of ${want.length}`}>
          {want.map((t) => (
            <View key={t.code} style={s.term} testID={`esign-term-${t.code}`}>
              <Text style={[type.small, { color: color.body, marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>{t.title}.</Text> {t.text}</Text>
              {v.initials.includes(t.code) ? (
                <Row><Text style={[type.body, { color: color.ok, fontFamily: font.semi }]}>✓ {ESIGN.initialled}</Text><Button label={ESIGN.clear} variant="ghost" disabled={busy} onPress={() => void clearInitials(t.code)} testID={`esign-clear-initials-${t.code}`} /></Row>
              ) : myInitials && !drawOwn[t.code] ? (<>
                <Pressable accessibilityRole="button" accessibilityLabel={ESIGN.tapToInitial} disabled={busy} onPress={() => void saveInitials(t.code, myInitials)} style={s.reuse} testID={`esign-reuse-initials-${t.code}`}>
                  <Image source={{ uri: myInitials }} style={{ height: 72, width: '100%' }} contentFit="contain" /><Small>{ESIGN.tapToInitial}</Small>
                </Pressable>
                <Button label={ESIGN.drawDifferent} variant="outline" onPress={() => setDrawOwn((x) => ({ ...x, [t.code]: true }))} testID={`esign-draw-initials-${t.code}`} />
              </>) : (<>
                <SignaturePad label={ESIGN.initialsBox(t.title)} height={96} onSigned={(png) => setDrafts((x) => ({ ...x, [t.code]: png }))} />
                <Button label={ESIGN.saveInitials} variant="outline" disabled={busy || !drafts[t.code]} onPress={() => { const png = drafts[t.code]; if (png) void saveInitials(t.code, png); }} testID={`esign-save-initials-${t.code}`} />
              </>)}
            </View>
          ))}
        </Step>
      ) : null}

      {codeOk && v.viewed && initialsDone ? (
        <Step n={n0 + (want.length > 0 ? 3 : 2)} title={ESIGN.stepConsent} done={consentsDone}>
          {v.required_consents.map((c) => <Check key={c} label={box.consents[c] ?? c} on={v.consents.includes(c)} onChange={() => { if (!v.consents.includes(c) && !busy) void run(() => send('step', { session: v.id, step: { kind: 'consent', code: c } })); }} testID={`esign-consent-${c}`} />)}
        </Step>
      ) : null}

      {codeOk && v.viewed && initialsDone && consentsDone ? (
        <Step n={n0 + (want.length > 0 ? 4 : 3)} title={ESIGN.stepSign} done={!!v.signature}>
          <Field label={ESIGN.fullName} value={fullName} onChangeText={setFullName} autoCapitalize="words" autoComplete="name" testID="esign-full-name" />
          {/* the line keeps its room: the box below must not move under a finger that draws (REQ-1435) */}
          <Small style={{ marginTop: -space.sm, marginBottom: space.sm }}>{nameSaved ? ESIGN.nameSaved : ' '}</Small>
          <SignaturePad key={padKey} label={ESIGN.sigBox} onSigned={drew} />
          {mySig && !sigPath && !sigBusy && !sigFailed ? <Button label={ESIGN.reuseSignature} disabled={busy} onPress={() => saveSignature(mySig, ++sigSeq.current)} testID="esign-reuse-signature" /> : null}
          {sigBusy ? <Notice>{ESIGN.checking}</Notice> : null}
          {sigFailed && !sigBusy ? <Button label={ESIGN.retry} onPress={() => saveSignature(sigFailed, ++sigSeq.current)} testID="esign-sig-retry" /> : null}
        </Step>
      ) : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Small>{ESIGN.legal}</Small>
    </View>
  );
}
function Step({ n, title, done, badge, children }: { n: number; title: string; done: boolean; badge?: string; children: ReactNode }) {
  return (
    <Appear style={[s.step, done && { borderColor: color.okSoft }]}>
      <Row style={{ justifyContent: 'space-between', marginBottom: space.sm }}><Text style={[type.h3, { flex: 1 }]}>{n}. {title}</Text>{badge ? <Badge label={badge} tone={done ? 'ok' : 'muted'} /> : null}</Row>
      {children}
    </Appear>
  );
}

// ---------------------------------------------------------------- one signature for the documents (the site's PackageSignForm)
export interface PackageInput { method: 'drawn'; initials: string; statements: string[]; secondsToSign: number; esign: EsignReady }
type Signed = { signed?: number; next?: string; message?: string };
export function PackageSign({ box, onSign, onSigned, testID = 'package-sign-form' }: { box: SignBox; onSign: (input: PackageInput) => Promise<R<Signed>>; onSigned?: () => void; testID?: string }) {
  const { open } = useApp();
  const opened = useRef(Date.now());
  const [ready, setReady] = useState<EsignReady | null>(null);
  const [miss, setMiss] = useState('');
  const [sigErr, setSigErr] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const submit = async () => {
    if (!ready) { setSigErr(miss || ESIGN.finish); return; }
    setBusy(true); setFormErr(null);
    const r = await onSign({ method: 'drawn', initials: initialsOf(box.signer), statements: box.statements, secondsToSign: Math.round((Date.now() - opened.current) / 1000), esign: ready });
    setBusy(false);
    if (!r.ok) { if (r.fieldErrors?.signature) setSigErr(r.fieldErrors.signature); else setFormErr(r.message); return; }
    setDone(r.data.message ?? ESIGN.done);
    onSigned?.();
    if (r.data.next) open(r.data.next);
  };
  if (done) return <Appear><Notice tone="ok">{done}</Notice></Appear>;
  const titles = box.docs.map((d) => d.title);
  return (
    <View testID={testID}>
      {titles.length > 1 ? <Small style={{ marginBottom: space.sm }}>{ESIGN.packageDocs(titles)}</Small> : null}
      {box.plain.map((x) => <Text key={x.code} style={[type.small, { marginBottom: space.sm }]}>{x.title ? <Text style={{ fontFamily: font.semi }}>{x.title}. </Text> : null}{x.text}</Text>)}
      <EsignSteps box={box} onReady={(r, m) => { setReady(r); setMiss(m); if (r) setSigErr(null); }} />
      {sigErr ? <Notice tone="bad">{sigErr}</Notice> : null}
      {formErr ? <Notice tone="bad">{formErr}</Notice> : null}
      {box.consent ? <Small style={{ marginVertical: space.sm }}>{box.consent}</Small> : null}
      <Button label={busy ? ESIGN.signing : box.button} busy={busy} disabled={!ready} hint={!ready ? miss || ESIGN.finish : undefined} onPress={() => void submit()} testID="package-sign" />
    </View>
  );
}

/** One read of this area for a screen. */
export function useOwnerLoad<T>(key: string, id: string, params?: Record<string, string>) {
  const call = useOwnerApi();
  return useLoad<T>(key, () => call<T>(id, params ? { params } : undefined));
}
/** After a signature: what the documents and the owner's home show is read again. */
export const forgetSigned = () => { forgetLoaded('owner'); };

/** A page that signs one document (Forms A and B, the partner and the referral agreements): the text, then the signing. */
export interface OneDoc { blocks: DocBlock[]; viewing: boolean; prepare: { targets: unknown[]; titles: string[] } | null; spec: unknown; sign: SignBox | null }
export function OneDocSign({ d, signTitle, onReload, testID }: { d: OneDoc; signTitle: string; onReload: () => void; testID: string }) {
  const call = useOwnerApi();
  const { open } = useApp();
  return (
    <>
      <Card><AgreementBlocks blocks={d.blocks} /></Card>
      {d.sign ? (
        <Card testID={testID}>
          <Text style={[type.h3, { marginBottom: space.sm }]}>{signTitle}</Text>
          <PackageSign box={d.sign} onSign={(input) => call('owner.signPackage', { body: { spec: d.spec, input } })} onSigned={forgetSigned} testID="portal-sign-form" />
        </Card>
      ) : d.viewing ? <Small>{COMMON.readOnly}</Small> : d.prepare ? <Prepare targets={d.prepare.targets} titles={d.prepare.titles} onDone={onReload} /> : null}
      <Text style={[type.small, { marginTop: space.md }]}>{COMMON.signHereNote} <Text accessibilityRole="link" style={s.link} onPress={() => open('/owner/documents')}>{COMMON.documents}</Text>.</Text>
    </>
  );
}

/** The loading skeleton every screen of this area shows. */
export const Loading = ({ label }: { label: string }) => <Busy label={label} rows={4} />;

const s = StyleSheet.create({
  tRow: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, padding: space.md, marginBottom: space.sm, gap: 2, backgroundColor: color.white },
  fold: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  foldHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.md },
  done: { borderRadius: radius.lg, padding: space.lg, marginBottom: space.md, backgroundColor: color.okSoft },
  bar: { height: 6, borderRadius: 3, backgroundColor: color.line, marginVertical: space.md, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: color.red },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, marginTop: 5 },
  link: { color: color.ink, fontFamily: font.semi, textDecorationLine: 'underline', textDecorationColor: color.red },
  step: { borderRadius: radius.md, borderWidth: 1.5, borderColor: color.line, padding: space.md, marginBottom: space.md },
  term: { paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  reuse: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.ink, borderRadius: radius.md, padding: space.sm, alignItems: 'center', marginBottom: space.xs }
});

// ---------------------------------------------------------------- Forms C and D with witnesses (the site's WitnessSignForm)
interface WitnessData { form: 'C' | 'D'; title: string; vehicle_name: string | null; done: string | null; blocks?: DocBlock[]; viewing?: boolean; prepare?: { targets: unknown[]; titles: string[] } | null;
  owner_name?: string; statement?: string; acknowledgments?: string[]; open?: { id: string; sha: string } | null; sign?: SignBox | null }
/** Form C (one witness) or Form D (two): the owner signs with the signing steps, then each witness types their name and
 *  ticks that they watched, on this phone. */
export function WitnessFormScreen({ form, vehicle }: { form: 'C' | 'D'; vehicle?: string }) {
  const { open } = useApp();
  const call = useOwnerApi();
  const q = useOwnerLoad<WitnessData>(`owner.form${form}:${vehicle ?? ''}`, form === 'C' ? 'owner.formC' : 'owner.formD', vehicle ? { vehicle } : undefined);
  const count = form === 'C' ? 1 : 2;
  const [ready, setReady] = useState<EsignReady | null>(null);
  const [miss, setMiss] = useState('');
  const [names, setNames] = useState<string[]>(Array(count).fill(''));
  const [saw, setSaw] = useState<boolean[]>(Array(count).fill(false));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  if (q.loading) return <Loading label="Opening the form" />;
  if (!q.data) return <LoadFailed error={q.error} code={q.code} onRetry={q.reload} />;
  const d = q.data;
  const pageTitle = form === 'C' ? WITNESS_FORM.pageTitleC : WITNESS_FORM.pageTitleD;
  if (d.done) return (
    <Screen grouped testID={`form-${form.toLowerCase()}-done`}>
      <Stack.Screen options={{ title: pageTitle }} />
      <Text accessibilityRole="header" style={TITLE}>{d.title}</Text>
      <DoneBox title={d.done === 'approved' ? COMMON.signed : COMMON.waitingReview} body={form === 'C' ? WITNESS_FORM.doneVehicle(d.vehicle_name) : COMMON.nothingElseForm} />
      <Button label={COMMON.backToDocuments} variant="outline" onPress={() => open('/owner/documents')} />
    </Screen>
  );
  const keyOf = (i: number) => (form === 'C' ? { k: 'witness', s: 'saw' } : { k: `w${i + 1}`, s: `saw${i + 1}` });
  const submit = async () => {
    const fe = witnessErrors(form, d.owner_name ?? '', names, saw);
    if (!ready) fe.signature = miss || WITNESS_FORM.errSteps(ownerStepsHint(form));
    setErrs(fe);
    if (Object.keys(fe).length || !d.open || !ready) return;
    setBusy(true);
    const input = { esign: ready, witnesses: names.map((n) => n.trim()), statement: d.statement,
      ...(form === 'C' ? { initials: initialsOf(d.owner_name ?? ''), acknowledgments: (d.acknowledgments ?? []).map((_, i) => String(i + 1)) } : {}) };
    const r = await call<{ next: string }>('owner.signWitness', { body: { form, id: d.open.id, sha: d.open.sha, input } });
    setBusy(false);
    if (!r.ok) { setErrs({ ...(r.fieldErrors ?? {}), form: r.fieldErrors ? '' : r.message }); return; }
    forgetSigned();
    open(r.data.next);
  };
  const hint = form === 'C' ? WITNESS_FORM.hintC : WITNESS_FORM.hintD;
  return (
    <Screen grouped onRefresh={q.reload} refreshing={q.refreshing} testID={`form-${form.toLowerCase()}-screen`}>
      <Stack.Screen options={{ title: pageTitle }} />
      {form === 'C' && d.vehicle_name ? <Kicker>{d.vehicle_name}</Kicker> : null}
      <Text style={[type.body, { marginBottom: space.md }]}>{form === 'C' ? WITNESS_FORM.leadC : WITNESS_FORM.leadD}</Text>
      <Card><AgreementBlocks blocks={d.blocks ?? []} /></Card>
      {d.open && d.sign ? (
        <Card testID={`form-${form.toLowerCase()}-sign`}>
          <Text style={[type.h3, { marginBottom: space.sm }]}>{WITNESS_FORM.signTitle(form)}</Text>
          <Text style={[type.h3, { fontSize: 16, marginBottom: space.sm }]}>{WITNESS_FORM.ownerSigns}</Text>
          <EsignSteps box={d.sign} onReady={(r, m) => { setReady(r); setMiss(m); if (r) setErrs((x) => ({ ...x, signature: '' })); }} />
          {errs.signature ? <Notice tone="bad">{errs.signature}</Notice> : null}
          {form === 'D' ? <Small style={{ marginBottom: space.sm }}>{hint}</Small> : null}
          {names.map((name, i) => {
            const { k, s: sk } = keyOf(i);
            return (
              <View key={k} style={{ marginTop: space.md }}>
                <Text style={[type.h3, { fontSize: 16, marginBottom: space.sm }]}>{WITNESS_FORM.witnessLegend(form, i)}</Text>
                {form === 'C' ? <Small style={{ marginBottom: space.sm }}>{hint}</Small> : null}
                <Field label={WITNESS_FORM.witnessName(form, i)} value={name} onChangeText={(t) => setNames((x) => x.map((v, j) => (j === i ? t : v)))} autoComplete="off" error={errs[k]}
                  testID={form === 'C' ? 'form-c-witness' : `form-d-witness-${i + 1}`} />
                <Check label={d.statement ?? ''} on={saw[i]!} onChange={(v) => setSaw((x) => x.map((y, j) => (j === i ? v : y)))} error={errs[sk]} testID={form === 'C' ? 'form-c-witness-statement' : `form-d-witness-${i + 1}-statement`} />
              </View>
            );
          })}
          {errs.form ? <Notice tone="bad">{errs.form}</Notice> : null}
          <Small style={{ marginVertical: space.sm }}>{form === 'C' ? WITNESS_FORM.legalC : WITNESS_FORM.legalD}</Small>
          <Button label={busy ? WITNESS_FORM.signing : WITNESS_FORM.button(form)} busy={busy} disabled={!ready} hint={!ready ? miss || WITNESS_FORM.why(ownerStepsHint(form)) : undefined} onPress={() => void submit()} testID={`form-${form.toLowerCase()}-submit`} />
        </Card>
      ) : d.viewing ? <Small>{COMMON.readOnly}</Small> : d.prepare ? <Prepare targets={d.prepare.targets} titles={d.prepare.titles} onDone={q.reload} /> : null}
    </Screen>
  );
}
