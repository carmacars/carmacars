import { sentence } from '@/logic/words';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import type { AccountResponses } from '@/logic/account/shared';
import { when } from '@/logic/format';
import { openSite } from '@/native';
import { color, font, space, type } from '@/theme';
import { Appear, Busy, Button, Failed, Screen, Small } from '@/ui/kit';
import { EsignSteps } from '@/ui/renter/esign';
import { Moment, Say, Section } from '@/ui/account/parts';
import { drawnPathOf, useLinkEsign, type LinkSign } from '@/ui/account/link-sign';

// A new version of the rental agreement (/sign/agreement/[token], migration 0154): the booking changed in a way the renter
// (and the drivers it affects) sign again. Each signer has their own link. What changed, the PDFs, the signing steps and
// one button. Until every signature is in, the earlier version applies.
type V = AccountResponses['link.version'];

export default function VersionSign() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { api, config } = useApp();
  const r = useLoad<V>(`link:version:${token}`, () => api.call('link.version', { params: { token } }));
  const call = useLinkEsign('version', token);
  const [s, setS] = useState<LinkSign | null>(null);
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (r.loading) return <Screen><Busy label="Opening the agreement" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const l = r.data;
  if (!l.found) return (
    <Screen><Stack.Screen options={{ title: 'Sign the new version' }} />
      <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>This link does not work</Text>
      <Text style={type.lead}>It may be incomplete. Use the link in the email or text again.</Text>
    </Screen>
  );
  const two = !!l.blindspot_sha256;
  const ready = !!s && s.stage === 'ready';
  const sign = async () => {
    if (!s) return;
    setPending(true);
    const x = await api.call('link.versionSign', { params: { token }, body: { session: s.view.id, method: 'drawn', drawnPath: drawnPathOf(s), typedName: undefined,
      carmacarsSha: l.carmacars_sha256!, blindspotSha: l.blindspot_sha256 ?? undefined } });
    setPending(false);
    setMsg(x.ok ? { ok: true, text: x.data.version_signed ? 'Every signature is in. Your signed copy is on its way by email and in your booking.' : 'Thank you. Your copy comes by email once everyone has signed.' } : { ok: false, text: x.message });
  };
  return (
    <Screen testID="version-sign" footer={l.open && !msg?.ok ? <>
      <Button label={pending ? 'Signing' : 'Sign this version'} busy={pending} disabled={!ready || pending} hint={!ready ? 'Sign first' : undefined} onPress={() => void sign()} testID="version-sign" />
      <Small style={{ textAlign: 'center' }}>The one signature signs {two ? 'both agreements' : 'the agreement'} of this version.</Small></> : undefined}>
      <Stack.Screen options={{ title: 'Sign the new version' }} />
      <Moment kind="signed" play={!!msg?.ok} />
      <Appear>
        <Text style={[type.eyebrow, { color: color.red }]}>Booking {l.booking_number}</Text>
        <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.xs }]}>Version {l.version_no} of your rental agreement</Text>
        <Text style={[type.body, { color: color.muted, marginBottom: space.md }]}>{(l.name ?? '').split(' ')[0]}, the booking changed in a way you sign again. Read what changed, then sign. Until every signature is in, the earlier version applies.</Text>
      </Appear>
      {!l.open ? <Say tone="ok" testID="version-closed"><Text style={[type.body, { color: color.okStrong }]}><Text style={{ fontFamily: font.semi }}>{l.status === 'signed' ? 'Signed. ' : 'Nothing to sign. '}</Text>
        {l.status === 'signed' ? `You signed this version on ${sentence(when(l.signed_at))} Your copy is in your booking's documents.` : 'This version is no longer waiting for a signature: a newer one replaced it, or it was signed.'}</Text></Say> : (<>
        <Section title="What changed" delay={60}>
          {(l.changes ?? []).map((c, i) => (
            <View key={i} style={{ paddingVertical: space.sm, borderTopWidth: i ? 1 : 0, borderTopColor: color.line }}>
              <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{c.label}</Text>
              <Small>Before: {c.before}</Small>
              <Text style={type.body}>Now: {c.after}</Text>
            </View>
          ))}
          <Button variant="outline" label={`CarmaCars rental agreement, version ${l.version_no} (PDF)`} onPress={() => void openSite(`/api/agreement-version/${token}/carmacars`, config?.site_url)} testID="version-pdf" />
          {two ? <Button variant="outline" label="Blind Spot rental agreement (PDF)" onPress={() => void openSite(`/api/agreement-version/${token}/blindspot`, config?.site_url)} testID="version-bs-pdf" /> : null}
        </Section>
        <Section title={`Sign version ${l.version_no}`} delay={120}>
          {msg?.ok ? <Say tone="ok" testID="version-signed">{`Signed. ${msg.text}`}</Say> : (<>
            <EsignSteps call={call} legal={l.name ?? ''} blocks={[]} terms={l.terms ?? []} consentText={l.consents ?? {}} onState={setS}
              readTitle="What changed" readLabel={`I have read ${two ? 'what changed and both agreements' : 'what changed and the agreement'}`} />
            {msg && !msg.ok ? <Say tone="bad">{msg.text}</Say> : null}
          </>)}
        </Section>
      </>)}
    </Screen>
  );
}
