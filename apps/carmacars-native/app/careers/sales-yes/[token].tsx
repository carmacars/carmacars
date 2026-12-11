import { Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useAct, useLoad } from '@/app-state';
import { CAREER } from '@/logic/auth/shared-auth';
import { color, font, space, type } from '@/theme';
import { Appear, Busy, Button, Failed, H1, Notice, Screen } from '@/ui/kit';
import { BadLink } from '@/ui/auth/career-parts';

// /careers/sales-yes/[token], as the website (REQ-844): the one press of the Sales referral. The Sales application is
// made from the one the applicant sent and the video interview opens at once (the app's interview screen).
const interviewHref = (url: string) => { try { return new URL(url).pathname.replace(/^\/careers\/interview\//, '/careers/interview/'); } catch { return null; } };

export default function SalesYes() {
  const { api } = useApp();
  const router = useRouter();
  const { token = '' } = useLocalSearchParams<{ token: string }>();
  const load = useLoad(`careers.sales:${token}`, () => api.call('careers.salesOffer', { params: { token } }));
  const { busy, error, act } = useAct();
  const v = load.data;
  const yes = async () => {
    const r = await act('yes', () => api.call('careers.salesYes', { params: { token } }));
    if (!r.ok) return;
    const to = r.data.interview_url ? interviewHref(r.data.interview_url) : null;
    if (to) router.replace(to as never); else load.reload();
  };
  return (
    <Screen testID="sales-yes">
      <Stack.Screen options={{ title: 'Sales' }} />
      {load.loading ? <Busy /> : load.error && !v ? <Failed message={load.error} onRetry={load.reload} />
        : !v ? <BadLink body={CAREER.invalidShort} />
        : v.done ? (
          <Appear>
            <H1>{CAREER.salesIn(v.first_name)}</H1>
            <Text style={[type.body, { marginBottom: space.md }]}>{v.interview_url ? CAREER.salesOpen : v.interview_state === 'scored' || v.interview_state === 'submitted' ? CAREER.salesDone : CAREER.salesNext}</Text>
            {v.interview_url && interviewHref(v.interview_url) ? <Button label={CAREER.startInterview} onPress={() => router.push(interviewHref(v.interview_url!) as never)} testID="sales-yes-interview" /> : null}
          </Appear>
        ) : (
          <Appear>
            <H1>{CAREER.salesJoin(v.first_name)}</H1>
            <Text style={[type.body, { marginBottom: space.md }]}>{CAREER.salesApplied(v.from_role)} <Text style={{ fontFamily: font.semi, color: color.ink }}>{v.sales_role}</Text>.</Text>
            {v.sales_summary ? <Text style={[type.body, { color: color.muted, marginBottom: space.md }]}>{v.sales_summary}</Text> : null}
            <Text style={[type.body, { marginBottom: space.md }]}>{CAREER.salesOneClick}</Text>
            {error ? <Notice tone="bad">{error}</Notice> : null}
            <Button label={CAREER.salesYes} onPress={() => void yes()} busy={!!busy} testID="sales-yes-button" />
            <Text style={type.small}>{CAREER.salesNot}</Text>
          </Appear>
        )}
    </Screen>
  );
}
