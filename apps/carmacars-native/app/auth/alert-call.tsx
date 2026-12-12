import { useEffect } from 'react';
import { Linking, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ALERT_CALL, callNumber } from '@/logic/auth/shared-auth';
import { space, type } from '@/theme';
import { Appear, Button, H1, Screen } from '@/ui/kit';
import { LinkLine } from '@/ui/auth/parts';

// /alerts/call, as the website (REQ-844): the Call button of a staff phone alert hands the number to the phone's dialer
// once (the Quo app when it handles calls on this phone); the button does it again.
export default function AlertCall() {
  const router = useRouter();
  const to = callNumber(useLocalSearchParams<{ to?: string }>().to);
  useEffect(() => { if (to) void Linking.openURL(`tel:${to}`).catch(() => undefined); }, [to]);
  return (
    <Screen testID="alert-call">
      <Stack.Screen options={{ title: ALERT_CALL.title }} />
      <Appear>
        <H1>{ALERT_CALL.title}</H1>
        {to ? <Button label={ALERT_CALL.call(to)} onPress={() => void Linking.openURL(`tel:${to}`).catch(() => undefined)} testID="alert-call-link" />
          : <Text style={[type.body, { marginBottom: space.md }]}>{ALERT_CALL.none}</Text>}
        <View style={{ marginTop: space.md }}><LinkLine style={type.small} label={ALERT_CALL.back} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} /></View>
      </Appear>
    </Screen>
  );
}
