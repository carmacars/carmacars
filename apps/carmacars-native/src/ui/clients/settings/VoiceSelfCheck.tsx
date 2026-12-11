// Mirrors web/src/features/phone/VoiceSelfCheck.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, H2, Notice, P, Small } from '@/ui/kit';
import { useCall } from './_ui';
import type { ClientComp } from '../types';

type Step = { ok: boolean; step: string; detail: string; fix?: string };
type Answer = { ok: boolean; steps: Step[]; error?: string };

// The server's checks run as on the website. The live test call needs a voice package the app does not have yet (see the report).
export const VoiceSelfCheck: ClientComp = () => {
  const { busy, fn } = useCall();
  const [check, setCheck] = useState<Answer | null>(null);
  const run = async () => {
    setCheck(null);
    const r = await fn<Answer>('settings.voiceSelfCheck');
    if (!r.ok) { setCheck({ ok: false, steps: [], error: r.message }); return; }
    setCheck(r.data && Array.isArray(r.data.steps) ? r.data : { ok: false, steps: [], error: 'The server did not answer.' });
  };
  const rows = check?.steps ?? [];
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
