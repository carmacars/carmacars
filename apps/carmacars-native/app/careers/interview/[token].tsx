import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useAct, useLoad } from '@/app-state';
import { openSite } from '@/native';
import { CAREER, clock, DEFAULT_ANSWER_SECONDS, type CareerInterview } from '@/logic/auth/shared-auth';
import { color, space, type } from '@/theme';
import { Appear, Busy, Button, Check, Failed, H1, Notice, Screen } from '@/ui/kit';
import { BadLink } from '@/ui/auth/career-parts';
import { InlineLink } from '@/ui/auth/parts';

// /careers/interview/[token], as the website (REQ-844): an applicant's AI interview. The app shows every state the site
// shows (not valid, closed, expired with the one-tap new link, the introduction and the consent, done). The answers are
// short videos with sound: the app records neither (no camera recording, and the microphone is blocked in this build), so
// after the consent the interview itself opens in the browser, where the site records it as it always has.
export default function Interview() {
  const { api } = useApp();
  const { token = '' } = useLocalSearchParams<{ token: string }>();
  const load = useLoad(`careers.interview:${token}`, () => api.call('careers.interview', { params: { token } }));
  return (
    <Screen testID="careers-interview" onRefresh={load.reload} refreshing={load.refreshing}>
      <Stack.Screen options={{ title: CAREER.introTitle('').replace(/, $/, '') }} />
      {load.loading ? <Busy /> : load.error && !load.data ? <Failed message={load.error} onRetry={load.reload} />
        : !load.data?.view ? (load.data?.closed ? <BadLink title={CAREER.interviewClosed} body={CAREER.interviewClosedBody} /> : <BadLink />)
        : <Body token={token} v={load.data.view} reload={load.reload} />}
    </Screen>
  );
}

function Body({ token, v, reload }: { token: string; v: CareerInterview; reload: () => void }) {
  const { api, config } = useApp();
  const { busy, error, act } = useAct();
  const [agree, setAgree] = useState(false);
  const total = v.answer_seconds ?? DEFAULT_ANSWER_SECONDS;
  const allowed = v.retakes ?? 0;
  const mins = total % 60 ? clock(total) : `${total / 60} minute${total === 60 ? '' : 's'}`;
  const head = <Text style={[type.small, { marginBottom: space.xs }]}>{v.role_title}</Text>;
  const done = v.state === 'submitted' || v.state === 'scored' || (!v.next && v.state === 'started');

  if (v.state === 'expired') return (
    <Appear>
      {head}<H1>{CAREER.expiredTitle}</H1>
      {v.can_renew ? <>
        <Text style={[type.body, { marginBottom: space.md }]}>{CAREER.expiredRenew(v.answered > 0)}</Text>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <Button label={CAREER.renew} busy={!!busy} onPress={() => void act('renew', () => api.call('careers.interviewRenew', { params: { token } })).then((r) => { if (r.ok) reload(); })} testID="iv-renew" />
      </> : <Text style={[type.body, { marginBottom: space.md }]}>{CAREER.expiredAsk}</Text>}
      <Text style={type.body}><InlineLink label={CAREER.openRoles} to="/careers" /></Text>
    </Appear>
  );
  if (done) return (
    <Appear>
      {head}<H1>{CAREER.doneTitle(v.first_name)}</H1>
      <Text style={[type.lead, { marginBottom: space.md }]}>{CAREER.doneLead}</Text>
      <Text style={type.small}>{CAREER.doneClose}</Text>
    </Appear>
  );
  const by = new Date(v.expires_at).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', timeZone: 'America/Toronto' });
  const intro = v.state === 'sent' || v.consent_needed;
  return (
    <Appear>
      {head}<H1>{CAREER.introTitle(v.first_name)}</H1>
      <Text style={[type.lead, { marginBottom: space.md }]}>{CAREER.introLead(v.total, Math.max(10, Math.round((v.total * total) / 60)), by)}</Text>
      <Text style={[type.body, { marginBottom: space.md }]} testID="iv-prescreen">{CAREER.prescreen}</Text>
      <View style={{ gap: space.sm, marginBottom: space.md }}>
        {[CAREER.stepCheck, CAREER.stepAsk(mins), CAREER.stepStop(allowed)].map((t, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: space.sm }}><Text style={[type.body, { color: color.red }]}>{i + 1}.</Text><Text style={[type.body, { flex: 1 }]}>{t}</Text></View>
        ))}
      </View>
      <Text style={[type.small, { marginBottom: space.md }]}>{CAREER.quiet}</Text>
      {intro ? <>
        <Text style={[type.small, { marginBottom: space.sm }]}>{v.consent_text} <InlineLink label={CAREER.privacy} to="/privacy" /></Text>
        <Check label={CAREER.agreeVideo} on={agree} onChange={setAgree} testID="iv-agree" />
      </> : null}
      <Notice tone="warn">{CAREER.videoOnly}</Notice>
      <Button label={CAREER.startInterview} disabled={intro && !agree} hint={intro && !agree ? 'Tick the box to agree first' : undefined}
        onPress={() => void openSite(`/careers/interview/${token}`, config?.site_url)} testID="iv-start" />
    </Appear>
  );
}
