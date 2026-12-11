import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import type { ClientComp } from '../types';
import { color, font, space, type } from '@/theme';
import { Button, Check, Field, Notice, Small } from '@/ui/kit';
import { EsignFlow, type EsignContext, type EsignMissing, type EsignReady, type Term } from './EsignFlow';
import { small, useFn } from './parts';

// features/signing/PackageSignForm (0049, 0193): one signature for a whole package of documents, given through the signing
// steps (EsignFlow), then one button whose label says what signing means. The server signs each document with that one
// signature. The website passes the page's own server action with the package bound to it; the screen route sends that
// package signed (web/src/server/mobile/screen.ts), and the app hands it back unchanged to the same action.
// DOC_TERMS is features/signing/terms.ts, copied word for word.
const DOC_TERMS: Term[] = [
  { code: 'own_insurance', title: 'Your own insurance', text: 'I keep my own insurance until CarmaCars confirms in writing (3.3).' },
  { code: 'fees_no_income', title: 'Fees every month', text: 'Fees are due every month, rented or not. No income is promised (2.3, 4.3).' },
  { code: 'tracker_downtime', title: 'The Tracker', text: 'The Tracker records location, including when I drive. No pay for downtime (5, 10, 15).' },
  { code: 'schedule_c', title: 'Risk acknowledgment (Schedule C)', text: 'I have read the risk acknowledgment in Schedule C and I initial each statement in it.' },
  { code: 'staff_confidentiality', title: 'Confidentiality', text: 'I keep the information of renters, owners and CarmaCars confidential and use it only for my work, during this agreement and after it ends.' },
  { code: 'staff_rules', title: 'Money, keys and cars', text: 'I follow the rules this agreement sets for CarmaCars\' money, cards, keys and cars, and for tickets and damage where it covers them.' },
  { code: 'staff_ending', title: 'Ending this agreement', text: 'This agreement ends as its section on ending it says, and what it says about confidentiality continues after it ends.' },
  { code: 'partner_money', title: 'Money', text: 'CarmaCars keeps its share set out in section 4 and pays me the rest on the monthly statement, less the deductions that section allows.' },
  { code: 'partner_insurance', title: 'Insurance and condition', text: 'I keep each car insured and in good condition as section 5 says; CarmaCars may end this agreement at once if a car\'s insurance lapses.' },
  { code: 'partner_ending', title: 'Ending the agreement', text: 'Either party may end this agreement with 30 days\' written notice; bookings confirmed before the end are completed (section 10).' },
  { code: 'referral_override', title: 'The Override', text: 'The Company pays me the Override Rate of the Owner Revenue of the Referred Vehicles, out of its own share, on the Payout Date (section 2).' },
  { code: 'referral_confidential', title: 'What I see', text: 'I see the Referred Vehicles read only, keep what I see confidential and use it only to follow the Override (section 3).' },
  { code: 'referral_ending', title: 'Ending', text: 'Either party may end this agreement with 30 days\' written notice; Overrides already earned are still paid (section 4).' },
  { code: 'schedule_terms', title: 'The updated terms', text: 'The fees and Revenue Share above apply from the date shown. Everything else in my Vehicle Schedule and Enrollment Agreement stays the same.' }
];
const initialsOf = (name: string) => name.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).map((w) => w[0]!.toUpperCase()).join('').slice(0, 4) || 'X';
type Statement = { code: string; title?: string; text: string };
type P = { docs: Array<{ key: string; title: string }>; signerName: string; statements?: Statement[]; investment?: boolean; consent: string; button: string;
  esign: EsignContext; terms?: Term[]; testId?: string; action?: unknown };
type Result = { ok: true; data: { next?: string; signed: number; message?: string } } | { ok: false; message: string; fieldErrors?: Record<string, string> };

export const PackageSignForm: ClientComp<P> = ({ p, ctx }) => {
  const fn = useFn();
  const statements = p.statements ?? [];
  const terms = p.terms ?? DOC_TERMS;
  const investment = !!p.investment;
  const opened = useRef(Date.now());
  useEffect(() => { opened.current = Date.now(); }, []);
  const [ready, setReady] = useState<EsignReady | null>(null);
  const [missing, setMissing] = useState<EsignMissing | null>(null);
  const [advice, setAdvice] = useState<'' | 'obtained' | 'declined'>('');
  const [adviser, setAdviser] = useState('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  // the page's own action, with the package it bound (features/manual/SignPages: signPortalPackage)
  const action = p.action as { name?: string } | undefined;
  const submit = async () => {
    const fe: Record<string, string> = {};
    if (investment && !advice) fe.advice = 'Say whether you got independent legal advice.';
    if (!ready) fe.signature = missing?.text ?? 'Finish the signing steps above.';
    setErrs(fe);
    if (Object.keys(fe).length) return;
    if (action?.name !== 'signPortalPackage') { setErrs({ form: 'This step is not in the app yet.' }); return; }
    setBusy(true);
    try {
      const input = { method: ready!.method, typedName: ready!.method === 'typed' ? ready!.typedName : undefined, initials: initialsOf(p.signerName), statements: statements.map((s) => s.code),
        legalAdvice: investment ? advice : undefined, adviser: investment && advice === 'obtained' ? adviser.trim() : undefined,
        secondsToSign: Math.round((Date.now() - opened.current) / 1000), esign: ready! };
      const r = (await fn('signPortalPackage', { action, input })) as unknown as Result;
      if (!r.ok) { setErrs({ ...(r.fieldErrors ?? {}), form: r.fieldErrors ? '' : r.message }); return; }
      setDone(r.data.message ?? 'Signed. Your signed copies are in your documents.');
      if (r.data.next) ctx.open(r.data.next); else ctx.reload();
    } catch (x) { setErrs({ form: x instanceof Error ? x.message : 'Something went wrong. Try again.' }); } finally { setBusy(false); }
  };
  if (done) return <Notice tone="ok">{done}</Notice>;
  const plain = statements.filter((s) => !terms.some((t) => t.code === s.code));
  return (
    <View accessibilityLabel={p.button} testID={p.testId ?? 'package-sign-form'}>
      {p.docs.length > 1 ? <Small style={{ marginBottom: space.sm }}>One signature for these {p.docs.length} documents: {p.docs.map((d) => d.title).join(', ')}.</Small> : null}
      {plain.map((s) => <Text key={s.code} style={[type.small, { marginBottom: space.sm }]}>{s.title ? <Text style={{ fontFamily: font.semi, color: color.ink }}>{s.title}. </Text> : null}{s.text}</Text>)}
      {investment ? <View accessibilityRole="radiogroup" accessibilityLabel="Independent legal advice (Schedule C)" style={{ marginBottom: space.md }}>
        <Text style={[type.label, { marginBottom: space.xs }]}>Independent legal advice (Schedule C)</Text>
        <Check label="I got independent legal advice before signing." on={advice === 'obtained'} onChange={() => setAdvice('obtained')} error={errs.advice ? ' ' : undefined} testID="package-advice-obtained" />
        <Check label="I was told I could get independent legal advice and chose not to." on={advice === 'declined'} onChange={() => setAdvice('declined')} testID="package-advice-declined" />
        {errs.advice ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{errs.advice}</Text> : null}
        {advice === 'obtained' ? <Field label="Your lawyer's name (optional)" value={adviser} onChangeText={setAdviser} autoCapitalize="words" /> : null}
      </View> : null}
      <EsignFlow ctx={p.esign} terms={terms} docsLabel={p.docs.length > 1 ? `these ${p.docs.length} documents` : 'the document'}
        onReady={(v, m) => { setReady(v); setMissing(m ?? null); if (v) setErrs((x) => ({ ...x, signature: '' })); }} />
      {errs.signature ? <Text accessibilityRole="alert" style={[type.small, { color: color.red, marginTop: space.sm }]}>{errs.signature}</Text> : null}
      {errs.form ? <Notice tone="bad">{errs.form}</Notice> : null}
      <View style={{ marginTop: space.md }}>
        <Small style={{ marginBottom: space.sm }}>{p.consent}</Small>
        <Button label={busy ? 'Signing' : p.button} busy={busy} disabled={!ready} onPress={() => void submit()} testID="package-sign" hint={!ready ? missing?.text ?? 'Finish the signing steps above first' : undefined} />
        {!ready ? <Small>{missing?.text ?? 'Finish the signing steps above first'}</Small> : null}
      </View>
    </View>
  );
};
