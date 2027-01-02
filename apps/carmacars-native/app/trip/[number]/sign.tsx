import { useState } from 'react';
import { Redirect, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { forgetLoaded, useAct, useApp, useLoad } from '@/app-state';
import type { AgreementView } from '@/shared';
import type { SignStage } from '@/logic/esign';
import { openSite } from '@/native';
import { Busy, Button, Check, H2, Notice, Screen } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { EsignSteps, type EsignState } from '@/ui/renter/esign';
import { Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Pair, Small } from '@/ui/kit';
import { Moment } from '@/ui/account/parts';
import { DetailsForm } from '@/ui/renter/booking';
import { forgetTrip, useView } from '@/ui/renter/load';
import { useKept } from '@/ui/use-kept';

// Signing the rental agreement on the phone. It is the site's own signing session (migration 0154): the same document
// (its SHA-256 goes with the signature), the same steps recorded one by one with the time, the address and this
// phone's name, the same four statements and the same one-time code when Program settings ask for one. The record a
// signature leaves is identical to one made on the website.
export default function Sign() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const { api, config, open } = useApp();
  const router = useRouter();
  const doc = useLoad<AgreementView>(`agreement:${number}`, () => api.call('trip.agreement', { params: { number } }));
  const { busy, error, act, setError } = useAct();
  const [s, setS] = useState<{ view: EsignState; stage: SignStage; path: string | null } | null>(null);
  // kept for this exact text: a changed agreement starts with nothing ticked
  const [ticked, setTicked] = useKept<string[]>(`agree.${number}.${doc.data?.sha ?? ''}.${doc.data?.companionSha ?? ''}`, []);
  const [signed, setSigned] = useState(false);
  const co = useView('renter.checkout', number);

  if (doc.loading) return <Screen grouped><Busy label="Opening your agreement" /></Screen>;
  // REQ-1116: no agreement to sign (the step is over, or the offer is not approved): the booking, as the site does
  if (!doc.data && (co.data?.step === 'none' || co.data?.step === 'offer')) return <Redirect href={`/trip/${number}` as never} />;
  if (!doc.data) return <TripFailed v={doc} message="The agreement could not be opened." />;
  const a = doc.data;
  if (a.status !== 'open') return <Screen grouped><Notice tone="ok" title="Signed">This agreement is signed. The signed copy is in your documents.</Notice><Button label="Back to my trip" onPress={() => router.replace(`/trip/${number}` as never)} /></Screen>;
  // what the agreement still needs is asked first, as on the website: the server refuses a signature without it, and a link to
  // this screen (an email, an alert) skips the pay screen that asks for it (REQ-1435)
  if (co.loading) return <Screen grouped><Busy label="Opening your agreement" /></Screen>;
  if (co.data?.details) return (
    <Screen grouped testID="sign-details"><Stack.Screen options={{ title: 'Sign your agreement' }} />
      <H2>Complete your details</H2>
      <DetailsForm number={number} d={co.data.details} then="sign" onDone={() => { forgetTrip(); co.reload(); doc.reload(); }} />
    </Screen>
  );
  const ready = s?.stage === 'ready';

  const finish = async () => {
    if (!s) return;
    const n = a.consents.length === 4 ? 'four' : String(a.consents.length);
    if (!a.consents.every((c) => ticked.includes(c.code))) { setError(a.consents.length > 1 ? `Tick the ${n} statements (one tap on "All ${n}").` : 'Tick the statement.'); return; }
    const r = await act('sign', () => api.call('trip.sign', { params: { number }, body: { consents: ticked, sha: a.sha, companionSha: a.companionSha ?? undefined, session: s.view.id,
      drawnPath: s.view.signature === 'drawn' ? s.path ?? undefined : undefined, typedName: undefined, drawn: undefined } }));
    if (!r.ok) return;
    forgetLoaded('trip'); forgetLoaded('agreement'); forgetLoaded('renter.');
    setSigned(true);
    await new Promise((r) => setTimeout(r, 1400));
    // the site goes on to the payment when one is due; so does the app
    router.replace((r.next && /#pay/.test(r.next) ? `/trip/${number}/pay` : `/trip/${number}`) as never);
  };

  const w = co.data?.sign ?? null;
  const all = a.consents.length === 4 ? 'four' : String(a.consents.length);
  return (
    <Screen grouped testID="sign" footer={ready ? <Button label={busy === 'sign' ? 'Signing' : w?.button ?? 'Sign the agreement'} onPress={() => void finish()} busy={busy === 'sign'} testID="rental-sign" /> : undefined}>
      <Stack.Screen options={{ title: 'Sign your agreement' }} />
      <Moment kind="signed" play={signed} />
      {w ? (<View testID="sign-summary" accessibilityLabel="Summary" style={{ marginBottom: space.md }}>
        {w.rows.map(([k, v]) => <Pair key={k} k={k} v={v} />)}
        <View testID="sign-fix-line"><Small style={{ color: color.muted, marginTop: space.sm }}>Car, dates or price not right? <Text style={{ color: color.red }} onPress={() => router.push(`/trip/${number}/chat` as never)}>Message us from your booking</Text> before you sign.</Small></View>
      </View>) : null}
      <Small style={{ color: color.muted }}>Filled in with your booking and your details. The full text, word for word:</Small>
      {w?.companion ? (<View testID="sign-companion" style={{ marginVertical: space.sm }}>
        <Text style={type.h3}>Blind Spot Car Rental agreement</Text>
        <Small style={{ color: color.muted }}>We rent under Blind Spot Car Rental's insurance, so your rental also has their agreement, filled in with the same booking and details. Your one signature below signs both agreements.</Small>
        <Button label="Download PDF" variant="outline" onPress={() => void openSite(`/account/documents/${w.companion}`, config?.site_url)} testID="companion-pdf" />
      </View>) : null}
      {w?.charge_note ? <View testID="sign-charge-note"><Small>{w.charge_note}</Small></View> : null}
      <EsignSteps legal={a.legalName} blocks={a.blocks} terms={a.terms} consentText={a.esignConsents} readTitle="The agreement" readLabel={w?.companion ? 'I have read both agreements.' : 'I have read the agreement.'}
        pdf={() => void openSite(`/account/documents/${a.documentId}`, config?.site_url)} onState={setS}
        call={(body) => api.call('trip.esign', { params: { number }, body: { op: body.op, session: body.session, channel: body.channel, code: body.code, step: body.step as never, part: undefined } })} />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {ready ? (<>
        <H2>Before you sign</H2>
        {a.consents.length > 1 ? <Check label={`All ${all}: I agree to each statement below`} on={a.consents.every((c) => ticked.includes(c.code))} onChange={(v) => setTicked(v ? a.consents.map((c) => c.code) : [])} testID="consents-all" /> : null}
        {a.consents.map((c, i) => <Check key={c.code} label={`${i + 1}. ${c.title}. ${c.text}`} on={ticked.includes(c.code)} onChange={(v) => setTicked((p) => (v ? [...new Set([...p, c.code])] : p.filter((x) => x !== c.code)))} testID={`statement-${c.code}`} />)}
        {w ? <Small style={{ color: color.muted }}>{w.countersign} <Text style={{ color: color.red, fontFamily: font.text }} onPress={() => open('/privacy')}>Privacy</Text></Small> : null}
      </>) : null}
    </Screen>
  );
}
