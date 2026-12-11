import { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { forgetLoaded, useAct, useApp, useLoad } from '@/app-state';
import type { AgreementView } from '@/shared';
import type { SignStage } from '@/logic/esign';
import { openSite } from '@/native';
import { Busy, Button, Check, Failed, H2, Notice, P, Row, Screen } from '@/ui/kit';
import { EsignSteps, type EsignState } from '@/ui/renter/esign';

// Signing the rental agreement on the phone. It is the site's own signing session (migration 0154): the same document
// (its SHA-256 goes with the signature), the same steps recorded one by one with the time, the address and this
// phone's name, the same four statements and the same one-time code when Program settings ask for one. The record a
// signature leaves is identical to one made on the website.
export default function Sign() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { api, config } = useApp();
  const router = useRouter();
  const doc = useLoad<AgreementView>(`agreement:${number}`, () => api.call('trip.agreement', { params: { number } }));
  const { busy, error, act, setError } = useAct();
  const [s, setS] = useState<{ view: EsignState; stage: SignStage; path: string | null } | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);

  if (doc.loading) return <Busy label="Opening your agreement" />;
  if (!doc.data) return <Failed message={doc.error ?? 'The agreement could not be opened.'} onRetry={doc.reload} />;
  const a = doc.data;
  if (a.status !== 'open') return <Screen><Notice tone="ok" title="Signed">This agreement is signed. The signed copy is in your documents.</Notice><Button label="Back to my trip" onPress={() => router.replace(`/trip/${number}` as never)} /></Screen>;
  const ready = s?.stage === 'ready';

  const finish = async () => {
    if (!s) return;
    if (!a.consents.every((c) => ticked.includes(c.code))) { setError(`Tick all ${a.consents.length} statements to sign.`); return; }
    const r = await act('sign', () => api.call('trip.sign', { params: { number }, body: { consents: ticked, sha: a.sha, companionSha: a.companionSha ?? undefined, session: s.view.id,
      drawnPath: s.view.signature === 'drawn' ? s.path ?? undefined : undefined, typedName: undefined, drawn: undefined } }));
    if (!r.ok) return;
    forgetLoaded('trip'); forgetLoaded('agreement'); forgetLoaded('renter.');
    // the site goes on to the payment when one is due; so does the app
    router.replace((r.next && /#pay/.test(r.next) ? `/trip/${number}/pay` : `/trip/${number}`) as never);
  };

  return (
    <Screen testID="sign" footer={ready ? <Button label="Sign the agreement" onPress={() => void finish()} busy={busy === 'sign'} testID="sign-now" /> : undefined}>
      <Stack.Screen options={{ title: 'Sign your agreement' }} />
      <EsignSteps legal={a.legalName} blocks={a.blocks} terms={a.terms} consentText={a.esignConsents} readTitle="Read your agreement" readLabel="I have read the agreement"
        pdf={() => void openSite(`/account/documents/${a.documentId}`, config?.site_url)} onState={setS}
        call={(body) => api.call('trip.esign', { params: { number }, body: { op: body.op, session: body.session, channel: body.channel, code: body.code, step: body.step as never, part: undefined } })} />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {ready ? (<>
        <H2>Last step</H2>
        {a.consents.map((c) => <Check key={c.code} label={`${c.title}. ${c.text}`} on={ticked.includes(c.code)} onChange={(v) => setTicked((p) => (v ? [...new Set([...p, c.code])] : p.filter((x) => x !== c.code)))} testID={`statement-${c.code}`} />)}
        <Row><Button label="Tick all" variant="ghost" onPress={() => setTicked(a.consents.map((c) => c.code))} /></Row>
        <P>{a.statement}</P>
      </>) : null}
    </Screen>
  );
}
