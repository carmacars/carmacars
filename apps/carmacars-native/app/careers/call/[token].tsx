import { sentence } from '@/logic/words';
import { Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { openSite } from '@/native';
import { CAREER } from '@/logic/auth/shared-auth';
import { space, type } from '@/theme';
import { Appear, Busy, Button, Failed, H1, Notice, Screen } from '@/ui/kit';
import { LinkLine } from '@/ui/auth/parts';

// /call/i/[token], as the website (REQ-844): a candidate's interview call from the booking email, no account. The app
// shows who, when and whether the call is open (the site's peek). The call itself is a video call with camera and
// microphone that the site runs in the browser; the app has no video calling, so Join opens it there.
const at = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso));

export default function InterviewCall() {
  const { api, config } = useApp();
  const { token = '' } = useLocalSearchParams<{ token: string }>();
  const load = useLoad(`careers.call:${token}`, () => api.call('careers.call', { params: { token } }));
  const peek = load.data?.peek ?? null;
  const media = load.data?.media ?? false;
  return (
    <Screen testID="careers-call" onRefresh={load.reload} refreshing={load.refreshing}>
      <Stack.Screen options={{ title: CAREER.callTitle }} />
      {load.loading ? <Busy /> : load.error && !load.data ? <Failed message={load.error} onRetry={load.reload} /> : (
        <Appear>
          <H1>{peek?.first_name ? CAREER.callTitleName(peek.first_name) : CAREER.callTitle}</H1>
          {peek?.starts_at ? <Text style={[type.body, { marginBottom: space.md }]} testID="guest-when">{peek.role_title}: {sentence(at(peek.starts_at))}</Text> : null}
          {!peek ? <Notice tone="bad">{CAREER.callWords.not_found}</Notice> : null}
          {peek && peek.state !== 'open' ? <Notice tone="warn">{`${CAREER.callWords[peek.state] ?? CAREER.callWords.not_found}${peek.state === 'early' && peek.opens_at ? CAREER.opensAt(at(peek.opens_at)) : ''}`}</Notice> : null}
          {!media ? <Notice tone="warn">{CAREER.noMedia}</Notice> : null}
          {peek?.state === 'open' && media ? <>
            <Text style={[type.small, { marginBottom: space.md }]}>{CAREER.joinHint}</Text>
            <Button label={CAREER.join} onPress={() => void openSite(`/call/i/${token}`, config?.site_url)} testID="guest-join" />
          </> : null}
          {peek?.booking_url ? <LinkLine style={[type.small, { marginTop: space.md }]} label={CAREER.moveOrCancel} to={peek.booking_url} /> : null}
        </Appear>
      )}
    </Screen>
  );
}
