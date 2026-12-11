import { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { Stack } from 'expo-router';
import { useApp, useAct } from '@/app-state';
import { AUTH } from '@/logic/auth/shared-auth';
import { qrSvg } from '@/logic/auth/qr';
import { color, font, space, type } from '@/theme';
import { Appear, Button, Card, Field, H1, Notice, Screen } from '@/ui/kit';
import { useAfterSignIn } from '@/ui/auth/after';
import { InlineLink } from '@/ui/auth/parts';

// /two-step/setup, as the website (REQ-844): start, add the key to the authenticator app (the code to scan, the key to
// type, or the app on this phone), then the code it shows turns two-step sign-in on. Supabase Auth checks every step.
export default function TwoStepSetup() {
  const { api, signedIn } = useApp();
  const after = useAfterSignIn();
  const { busy, error, act } = useAct();
  const [has, setHas] = useState(false);
  const [f, setF] = useState<{ factorId: string; secret: string; uri: string; qr: string | null } | null>(null);
  const [code, setCode] = useState('');
  useEffect(() => { void api.call('auth.twoStepReady').then((r) => { if (r.ok) setHas(r.data.ready); }); }, [api]);
  const start = async () => { const r = await act('start', () => api.call('auth.twoStepEnroll')); if (r.ok) setF(r.data); };
  const turnOn = async () => {
    if (!f) return;
    const r = await act('code', () => api.call('auth.twoStepEnrollVerify', { body: { factor_id: f.factorId, code } }));
    if (r.ok) after(await signedIn(r.data));
  };
  const svg = f?.qr ? qrSvg(f.qr) : null;
  return (
    <Screen testID="two-step-setup">
      <Stack.Screen options={{ title: AUTH.setupTitle }} />
      <Appear>
        <H1>{AUTH.setupTitle}</H1>
        <Text style={[type.body, { color: color.muted, marginBottom: space.lg }]}>{has ? AUTH.setupOn : AUTH.setupOff}</Text>
        {!f ? (
          <View>
            <Button label={busy ? AUTH.setupStarting : AUTH.setupStart} onPress={() => void start()} busy={!!busy} testID="totp-start" />
            {error ? <Notice tone="bad">{error}</Notice> : null}
          </View>
        ) : (
          <Appear>
            <Text style={[type.body, { marginBottom: space.md }]}>{AUTH.setupAdd(!!svg)}</Text>
            {svg ? <Card style={{ alignSelf: 'center' }}><SvgXml xml={svg} width={180} height={180} accessibilityLabel="QR code for the authenticator app" /></Card> : null}
            <Text selectable style={[type.body, { fontFamily: font.semi, color: color.ink, letterSpacing: 1, marginBottom: space.sm }]} testID="totp-secret">{f.secret}</Text>
            <Text style={[type.small, { marginBottom: space.lg }]}><InlineLink label={AUTH.setupOpen} onPress={() => void Linking.openURL(f.uri).catch(() => undefined)} /></Text>
            <Field label={AUTH.twoStepCode} value={code} onChangeText={setCode} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={7} returnKeyType="go" onSubmitEditing={() => void turnOn()} testID="totp-code" />
            {error ? <Notice tone="bad">{error}</Notice> : null}
            <Button label={busy ? AUTH.checking : AUTH.setupTurnOn} onPress={() => void turnOn()} busy={!!busy} testID="totp-submit" />
          </Appear>
        )}
      </Appear>
    </Screen>
  );
}
