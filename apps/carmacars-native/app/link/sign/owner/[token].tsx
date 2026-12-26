import { useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import type { AgreementBlock } from '@/shared';
import type { AccountResponses } from '@/logic/account/shared';
import { color, font, space, type } from '@/theme';
import { Appear, Busy, Button, Failed, Screen, Small } from '@/ui/kit';
import { AgreementBlocks, type DocBlock } from '@/ui/owner-docs';
import { EsignSteps } from '@/ui/renter/esign';
import { Moment, Say, Section } from '@/ui/account/parts';
import { asBlocks, drawnPathOf, useLinkEsign, type LinkSign } from '@/ui/account/link-sign';

// Every Owner named in the Title Schedule signs with their own link (/sign/owner/[token], migration 0053). No account: the
// link names the Owner. They read the same documents the portal owner reads and sign once for all of them, with the
// signing steps of every signature (0193): a code, the reading, the confirmations initialled, the consents, the drawn signature.
type O = AccountResponses['link.owner'];

export default function CosignerSign() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { api } = useApp();
  const r = useLoad<O>(`link:owner:${token}`, () => api.call('link.owner', { params: { token } }));
  if (r.loading) return <Screen><Busy label="Opening your documents" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const f = r.data;
  if (!f.valid) return (
    <Screen testID="cosign-link-invalid"><Stack.Screen options={{ title: 'Sign your owner documents' }} />
      <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>This link is not valid</Text>
      <Text style={type.body}>Ask CarmaCars to send you a new link, or call us.</Text>
    </Screen>
  );
  const docs = f.docs ?? [];
  return (
    <Screen testID="cosign">
      <Stack.Screen options={{ title: 'Sign your owner documents' }} />
      <Appear>
        <Text style={[type.eyebrow, { color: color.red }]}>Owner documents of {f.legal_name}</Text>
        <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.xs }]}>Read and sign, {(f.signer_name ?? '').split(' ')[0]}</Text>
        <Text style={[type.body, { color: color.muted, marginBottom: space.md }]}>You are named as an Owner. Every Owner signs with their own link; the agreements take effect when the last one signs.</Text>
      </Appear>
      {f.status === 'signed' ? <Say tone="ok" testID="cosign-done"><Text style={[type.body, { color: color.okStrong }]}><Text style={{ fontFamily: font.semi }}>Signed. </Text>Thank you. Nothing more to do here.</Text></Say>
        : !docs.length ? <Say tone="warn">Nothing is waiting for your signature right now. We email you when the documents are ready.</Say>
        : (<>
          {docs.map((d) => <Doc key={d.key} title={d.title} blocks={asBlocks(d.blocks)} open={docs.length === 1} />)}
          <PackageSign token={token} f={f} />
        </>)}
    </Screen>
  );
}

/** One document, open or folded (the site's details and summary). */
function Doc({ title, blocks, open: first }: { title: string; blocks: AgreementBlock[]; open: boolean }) {
  const [open, setOpen] = useState(first);
  return (
    <Section delay={60}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
        <Text style={[type.h3, { flexShrink: 1 }]}>{title}</Text><Text style={[type.h3, { color: color.muted }]}>{open ? '−' : '+'}</Text>
      </Pressable>
      {open ? <View style={{ marginTop: space.sm }}><AgreementBlocks blocks={blocks as DocBlock[]} /></View> : null}
    </Section>
  );
}

function PackageSign({ token, f }: { token: string; f: O }) {
  const { api, open } = useApp();
  const call = useLinkEsign('cosigner', token);
  const opened = useRef(Date.now());
  const docs = f.docs ?? [];
  const [s, setS] = useState<LinkSign | null>(null);
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // a statement that is not a key term to initial ("I have read these documents and I sign them") is shown as it is
  const plain = useMemo(() => (f.statements ?? []).filter((x) => !(f.terms ?? []).some((t) => t.code === x.code)), [f]);
  const ready = !!s && s.stage === 'ready';
  const many = docs.length > 1;
  const sign = async () => {
    if (!s || !ready) { setErr('Finish the signing steps above.'); return; }
    setErr(null); setPending(true);
    const x = await api.call('link.ownerSign', { params: { token }, body: { session: s.view.id, method: 'drawn', drawnPath: drawnPathOf(s), typedName: undefined,
      secondsToSign: Math.round((Date.now() - opened.current) / 1000) } });
    setPending(false);
    if (!x.ok) { setErr(x.message); return; }
    setDone(x.data.message ?? 'Signed. Your signed copies are in your documents.');
    if (x.data.next) open(x.data.next);
  };
  if (done) return <><Moment kind="signed" play /><Say tone="ok" testID="package-signed">{done}</Say></>;
  return (
    <Section title="Sign" testID="cosign-form" delay={120}>
      {many ? <View testID="package-docs"><Small style={{ marginBottom: space.sm }}>One signature for these {docs.length} documents: {docs.map((d) => d.title).join(', ')}.</Small></View> : null}
      {plain.map((x) => <View key={x.code} testID="package-statement"><Small style={{ marginBottom: space.sm }}>{x.text}</Small></View>)}
      <EsignSteps call={call} legal={f.signer_name ?? ''} blocks={[]} terms={f.terms ?? []} consentText={f.consents ?? {}} onState={setS}
        readTitle={many ? `These ${docs.length} documents` : 'The document'} readLabel={`I have read ${many ? `these ${docs.length} documents` : 'the document'}`} />
      {err ? <Say tone="bad" testID="package-error">{err}</Say> : null}
      <View testID="package-consent"><Small style={{ marginVertical: space.sm }}>{f.consent}</Small></View>
      <Button label={pending ? 'Signing' : f.button ?? 'Sign'} busy={pending} disabled={!ready || pending} hint={!ready ? 'Finish the signing steps above first' : undefined} onPress={() => void sign()} testID="package-sign" />
    </Section>
  );
}
