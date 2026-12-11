// Mirrors web/src/features/phone/VoiceSelfCheck.tsx
import { useState } from 'react';
import { PermissionsAndroid, Platform, View } from 'react-native';
import { Call, Voice } from '@twilio/voice-react-native-sdk';
import { voiceErrorText } from '../../../../../../web/src/features/phone/twilio.ts';
import { Button, Card, H2, Notice, P, Small } from '@/ui/kit';
import { useCall } from './_ui';
import type { ClientComp } from '../types';

type Step = { ok: boolean; step: string; detail: string; fix?: string };
type Answer = { ok: boolean; steps: Step[]; test?: { token: string; t: string }; error?: string };
type Err = { code?: number; message?: string } | undefined;

// The website's testCall (features/phone/voice.ts) with Twilio's voice package for phones: a real call that plays a short message.
async function micAllowed(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) === PermissionsAndroid.RESULTS.GRANTED;
}
async function testCall(token: string, t: string, onStep: (s: Step) => void): Promise<boolean> {
  onStep({ step: 'Phone loaded in this page', ok: true, detail: 'Twilio Voice SDK for phones.' });
  if (!(await micAllowed())) { onStep({ step: 'Connected to Twilio', ok: false, detail: voiceErrorText({ code: 31401 }) }); return false; }
  const voice = new Voice();
  let c: Call;
  try {
    c = await voice.connect(token, { params: { test: '1', t } });
    onStep({ step: 'Connected to Twilio', ok: true, detail: 'The token was accepted and the call started (microphone allowed).' });
  } catch (e) {
    onStep({ step: 'Connected to Twilio', ok: false, detail: voiceErrorText(e as Err) });
    return false;
  }
  return new Promise<boolean>((resolve) => {
    let accepted = false;
    const stop = setTimeout(() => { void c.disconnect().catch(() => undefined); onStep({ step: 'Our call handler answered', ok: false, detail: 'Nothing answered in 20 seconds: the TwiML App\'s Voice URL did not reach this site.' }); resolve(false); }, 20_000);
    c.on(Call.Event.Connected, () => { accepted = true; clearTimeout(stop); onStep({ step: 'Our call handler answered', ok: true, detail: 'You hear the test message; it hangs up by itself.' }); });
    c.on(Call.Event.Disconnected, (e?: Err) => {
      clearTimeout(stop);
      if (e) { onStep({ step: 'Call', ok: false, detail: voiceErrorText(e) }); resolve(false); return; }
      if (accepted) onStep({ step: 'Call ended', ok: true, detail: 'The whole path works.' });
      resolve(accepted);
    });
    c.on(Call.Event.ConnectFailure, (e: Err) => { clearTimeout(stop); onStep({ step: 'Call', ok: false, detail: voiceErrorText(e) }); resolve(false); });
  });
}

export const VoiceSelfCheck: ClientComp = () => {
  const { fn } = useCall();
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<Answer | null>(null);
  const [live, setLive] = useState<Step[]>([]);
  const run = async () => {
    setBusy(true); setCheck(null); setLive([]);
    try {
      const r = await fn<Answer>('settings.voiceSelfCheck');
      if (!r.ok) { setCheck({ ok: false, steps: [], error: r.message }); return; }
      const a: Answer = r.data && Array.isArray(r.data.steps) ? r.data : { ok: false, steps: [], error: 'The server did not answer.' };
      setCheck(a);
      if (a.test) await testCall(a.test.token, a.test.t, (s) => setLive((x) => [...x, s]));
    } catch {
      setCheck({ ok: false, steps: [], error: 'The server did not answer in a minute.' });
    } finally { setBusy(false); }
  };
  const rows = [...(check?.steps ?? []), ...live];
  const firstBad = rows.find((s) => !s.ok);
  return (
    <Card testID="voice-selfcheck">
      <H2>Test call</H2>
      <P>Checks every step of a call from the browser, then places a test call from this page that plays a short message (allow the microphone). Nobody is dialled.</P>
      <Button label={busy ? 'Testing...' : 'Run test call'} busy={busy} onPress={() => void run()} testID="voice-selfcheck-run" />
      {check?.error ? <Notice tone="bad">{check.error}</Notice> : null}
      {rows.length > 0 ? (
        <View testID="voice-selfcheck-steps">
          {rows.map((s, i) => (
            <View key={i} style={{ marginBottom: 8 }}>
              <Small>{`${s.ok ? 'OK' : 'Failed'}: ${s.step}`}</Small>
              <Small>{s.detail}</Small>
              {s.fix && !s.ok ? <Small>{`What to do: ${s.fix}`}</Small> : null}
            </View>
          ))}
        </View>
      ) : null}
      {!busy && rows.length > 0 ? (firstBad
        ? <Notice tone="warn">{`The failing step: ${firstBad.step}.`}</Notice>
        : <Notice tone="ok">Every step works.</Notice>) : null}
    </Card>
  );
};
