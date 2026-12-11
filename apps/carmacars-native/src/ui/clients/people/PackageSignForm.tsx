// Mirrors features/signing/PackageSignForm.tsx: one signature for a package of documents, given the way every signature on
// the site is given (EsignFlow), then one button whose label says what signing means. The server signs each document with
// that one signature (the database checks it against the session). The page's own sign action is `sign` (CompanyDocSign
// passes people.companyDocumentSign); it receives exactly the fields the website's form sends.
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Field, Notice, Small } from '@/ui/kit';
import { space } from '@/theme';
import type { ClientComp } from '../types';
import { Choice, Label } from './bits';
import { EsignFlow } from './EsignFlow';
import { DOC_TERMS, type Term } from '../../../../../../web/src/features/signing/terms.ts';
import type { EsignContext, EsignMissing, EsignReady } from '../../../../../../web/src/features/signing/types.ts';

export interface PackageInput {
  method: 'typed' | 'drawn'; typedName?: string; drawn?: string; initials?: string; statements: string[];
  legalAdvice?: 'obtained' | 'declined'; adviser?: string; secondsToSign: number; esign?: EsignReady;
}
export type PackageResult = { ok: true; data: { next?: string; signed: number; message?: string } } | { ok: false; code?: string; message: string; fieldErrors?: Record<string, string> };
export interface Statement { code: string; title?: string; text: string }
export const initialsOf = (name: string) => name.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).map((w) => w[0]!.toUpperCase()).join('').slice(0, 4) || 'X';

type Props = { docs: Array<{ key: string; title: string }>; signerName: string; statements?: Statement[]; investment?: boolean; consent: string; button: string;
  esign: EsignContext; terms?: Term[]; testId?: string };

export function PackageSign({ docs, signerName, statements = [], investment = false, consent, button, esign, terms = DOC_TERMS, testId = 'package-sign-form', sign, onDone }: Props & {
  sign: (input: PackageInput) => Promise<PackageResult>; onDone: (next?: string) => void }) {
  const opened = useRef(0);
  useEffect(() => { opened.current = Date.now(); }, []);
  const [ready, setReady] = useState<EsignReady | null>(null);
  const [missing, setMissing] = useState<EsignMissing | null>(null);
  const [advice, setAdvice] = useState<'' | 'obtained' | 'declined'>('');
  const [adviser, setAdviser] = useState('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const submit = async () => {
    const fe: Record<string, string> = {};
    if (investment && !advice) fe.advice = 'Say whether you got independent legal advice.';
    if (!ready) fe.signature = missing?.text ?? 'Finish the signing steps above.';
    setErrs(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    try {
      const r = await sign({ method: ready!.method, typedName: ready!.method === 'typed' ? ready!.typedName : undefined, drawn: undefined,
        initials: initialsOf(signerName), statements: statements.map((s) => s.code), legalAdvice: investment ? (advice as 'obtained' | 'declined') : undefined,
        adviser: investment && advice === 'obtained' ? adviser.trim() : undefined, secondsToSign: Math.round((Date.now() - opened.current) / 1000), esign: ready! });
      if (!r.ok) { setErrs({ ...(r.fieldErrors ?? {}), form: r.fieldErrors ? '' : r.message }); return; }
      setDone(r.data.message ?? 'Signed. Your signed copies are in your documents.');
      onDone(r.data.next);
    } catch (x) { setErrs({ form: x instanceof Error ? x.message : 'Something went wrong. Try again.' }); } finally { setBusy(false); }
  };
  if (done) return <View testID="package-signed"><Notice tone="ok">{done}</Notice></View>;
  const plain = statements.filter((s) => !terms.some((t) => t.code === s.code));
  return (
    <View testID={testId} accessibilityLabel={button}>
      {docs.length > 1 ? <View testID="package-docs"><Small>One signature for these {docs.length} documents: {docs.map((d) => d.title).join(', ')}.</Small></View> : null}
      {plain.map((s) => <View key={s.code} testID="package-statement"><Small>{s.title ? `${s.title}. ` : ''}{s.text}</Small></View>)}
      {investment ? (
        <View style={{ marginVertical: space.md }}>
          <Label>Independent legal advice (Schedule C)</Label>
          <Choice value={advice} onChange={setAdvice} testID="package-advice" options={[{ v: 'obtained', l: 'I got independent legal advice before signing.' }, { v: 'declined', l: 'I was told I could get independent legal advice and chose not to.' }]} />
          {errs.advice ? <Notice tone="bad">{errs.advice}</Notice> : null}
          {advice === 'obtained' ? <Field label="Your lawyer's name (optional)" value={adviser} onChangeText={setAdviser} /> : null}
        </View>) : null}
      <EsignFlow key={esign.kind === 'documents' ? esign.docs.map((d) => d.sha).join(':') : esign.kind} ctx={esign} terms={terms} docsLabel={docs.length > 1 ? `these ${docs.length} documents` : 'the document'}
        onReady={(v, m) => { setReady(v); setMissing(m ?? null); if (v) setErrs((x) => ({ ...x, signature: '' })); }} />
      {errs.signature ? <Notice tone="bad">{errs.signature}</Notice> : null}
      {errs.form ? <View testID="package-error"><Notice tone="bad">{errs.form}</Notice></View> : null}
      <View testID="package-consent" style={{ marginTop: space.md }}><Small>{consent}</Small></View>
      <Button label={busy ? 'Signing' : button} onPress={() => void submit()} busy={busy} disabled={!ready} hint={!ready ? (missing?.text ?? 'Finish the signing steps above first') : undefined} testID="package-sign" />
    </View>
  );
}

/** The website's PackageSignForm as a page sends it. Its sign action is a bound server function the screen route cannot send;
 *  a page in this area passes `sign` itself (CompanyDocSign). */
export const PackageSignForm: ClientComp<Props & { sign?: (input: PackageInput) => Promise<PackageResult> }> = ({ p, ctx }) =>
  <PackageSign {...p} sign={p.sign ?? (async () => ({ ok: false, message: 'This step is not in the app yet.' }))} onDone={(next) => (next ? ctx.open(next) : ctx.reload())} />;
