import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { File } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import { useApp } from '@/app-state';
import { VERIFY } from '@/logic/auth/shared-auth';
import { color, font, space, type } from '@/theme';
import { Appear, Busy, Button, H1, Notice, Screen } from '@/ui/kit';

// /verify, as the website (REQ-844): choose a signed PDF; the phone computes its SHA-256 (the file never leaves it) and
// asks whether CarmaCars recorded it (the site's verifySha).
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export default function Verify() {
  const { api } = useApp();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ sha: string; found: boolean; title?: string; at?: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const pick = async () => {
    const r = await File.pickFileAsync({ mimeTypes: 'application/pdf' }).catch(() => null);
    if (!r || r.canceled) return;
    setBusy(true); setErr(null); setState(null);
    try {
      const sha = hex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, new Uint8Array(await r.result.arrayBuffer())));
      const v = await api.call('verify.sha', { body: { sha } });
      if (!v.ok) setErr(v.message); else setState({ sha, found: v.data.found, title: v.data.title, at: v.data.recorded_at });
    } catch { setErr('The file could not be read. Choose it again.'); } finally { setBusy(false); }
  };
  return (
    <Screen testID="verify">
      <Stack.Screen options={{ title: VERIFY.title }} />
      <Appear>
        <H1>{VERIFY.title}</H1>
        <Text style={[type.lead, { marginBottom: space.lg }]}>{VERIFY.lead}</Text>
        <Text style={[type.label, { marginBottom: space.xs }]}>{VERIFY.label}</Text>
        <Button label="Choose a PDF" variant="outline" onPress={() => void pick()} disabled={busy} testID="verify-file" />
        {busy ? <View><Text accessibilityLiveRegion="polite" style={type.small}>{VERIFY.checking}</Text><Busy rows={1} label={VERIFY.checking} /></View> : null}
        {state ? (
          <Appear>
            {state.found
              ? <Notice tone="ok" title={VERIFY.foundTitle}>{VERIFY.found(state.title, state.at?.slice(0, 10))}</Notice>
              : <Notice tone="bad" title={VERIFY.missingTitle}>{VERIFY.missing}</Notice>}
            <Text selectable style={[type.small, { marginBottom: space.md }]}>{VERIFY.sha} <Text style={{ fontFamily: font.medium, color: color.ink }}>{state.sha}</Text></Text>
          </Appear>
        ) : null}
        {err ? <Notice tone="bad">{err}</Notice> : null}
        <Text style={[type.small, { marginTop: space.md }]}>{VERIFY.stays}</Text>
      </Appear>
    </Screen>
  );
}
