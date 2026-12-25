import { useState } from 'react';
import { Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import type { AccountResponses } from '@/logic/account/shared';
import { when } from '@/logic/format';
import { openSite } from '@/native';
import { color, space, type } from '@/theme';
import { Appear, Busy, Button, Check, Failed, Field, Screen } from '@/ui/kit';
import { SignaturePad } from '@/ui/inputs';
import { Moment, Say, Section } from '@/ui/account/parts';

// A PDF sent for signature (/sign/document/[token], REQ-1339): no account, the link is the key. The PDF opens as the website
// serves it (its opening is on the certificate); the full name is typed, the signature drawn, the tick set, as on the site.
type V = AccountResponses['link.pdfSign'];

export default function DocumentSign() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { api, config } = useApp();
  const r = useLoad<V>(`link:pdfsign:${token}`, () => api.call('link.pdfSign', { params: { token } }));
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState('');
  const [drawn, setDrawn] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (r.loading) return <Screen><Busy label="Opening the document" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const l = r.data;
  if (!l.found && !msg?.ok) return (
    <Screen><Stack.Screen options={{ title: 'Document to sign' }} />
      <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>This link does not open a document</Text>
      <Text style={type.lead}>It may have been used, replaced by a newer link, or ended. Look for the latest email, or ask the sender for a new link.</Text>
    </Screen>
  );
  const sign = async () => {
    const empty = (l.texts ?? []).find((x) => !answers[x.key]?.trim());
    const problem = empty ? `Fill in: ${empty.label}.` : typed.trim().length < 3 ? 'Type your full legal name.' : !drawn ? 'Draw your signature in the box.' : !agreed ? 'Tick that you agree to sign electronically.' : null;
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    setPending(true);
    const x = await api.call('link.pdfSignSign', { params: { token }, body: { typedName: typed.trim(), drawn: drawn!, agreed: 'yes', answers } });
    setPending(false);
    setMsg(x.ok ? { ok: true, text: x.data.complete ? 'Everyone has signed. The signed copy is on its way to your email.' : 'The signed copy comes to your email once everyone has signed.' } : { ok: false, text: x.message });
  };
  return (
    <Screen testID="document-sign">
      <Stack.Screen options={{ title: 'Document to sign' }} />
      <Moment kind="signed" play={!!msg?.ok} />
      <Appear>
        <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.xs }]}>{l.title}</Text>
        <Text style={[type.body, { color: color.muted, marginBottom: space.md }]}>{l.name}, {l.sender} asks you to read and sign this. Link works until: {when(l.expires_at)}</Text>
      </Appear>
      {msg?.ok ? <Say tone="ok" testID="sign-doc-done">{`Signed. ${msg.text}`}</Say> : (<>
        <Section title="Read the document" delay={60}>
          <Button variant="outline" label="Open the PDF" onPress={() => void openSite(`/sign/document/${token}/file`, config?.site_url)} testID="sign-doc-open" />
        </Section>
        <Section title="Sign it" delay={120}>
          {(l.texts ?? []).map((x) => <Field key={x.key} label={x.label} maxLength={200} value={answers[x.key] ?? ''} onChangeText={(t) => setAnswers((a) => ({ ...a, [x.key]: t }))} testID="sign-doc-text" />)}
          <Field label="Your full legal name" maxLength={80} autoComplete="name" value={typed} onChangeText={setTyped} testID="sign-doc-name" />
          <SignaturePad label="Draw your signature" onSigned={setDrawn} />
          <Check label={l.consent ?? ''} on={agreed} onChange={setAgreed} testID="sign-doc-agree" />
          {msg ? <Say tone="bad">{msg.text}</Say> : null}
          <Button label={pending ? 'Signing' : 'Sign the document'} busy={pending} onPress={() => void sign()} testID="sign-doc-submit" />
        </Section>
      </>)}
    </Screen>
  );
}
