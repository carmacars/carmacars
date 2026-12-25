import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { color, font, space, type, TITLE } from '@/theme';
import { Appear, Button, Card, Notice, P, Row, Screen } from '@/ui/kit';
import { EsignSteps, forgetSigned, Kicker, LoadFailed, Loading, SCHEDULE, useOwnerApi, useOwnerLoad, type EsignReady, type SignBox } from '@/ui/owner-docs';

// An updated Vehicle Schedule (the site's /owner/sign/schedule/[id]): what changes, the exact text, and the owner's
// signature, bound to the SHA-256 of the text on screen, given with the signing steps of every signature.
interface Data { change_id: string; vehicle_name: string; effective_from: string; text: string; sha256: string; owner_name: string; signed: boolean; rows: string[][]; sign: SignBox }
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-CA', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

export default function ScheduleChange() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const call = useOwnerApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState<EsignReady | null>(null);
  const [sigErr, setSigErr] = useState<string | null>(null);
  const [number, setNumber] = useState<string | null>(null);
  const q = useOwnerLoad<Data>(`owner.scheduleChange:${id}`, 'owner.scheduleChange', { id: String(id) });
  if (q.loading) return <Loading label="Opening the schedule" />;
  if (!q.data) return <LoadFailed error={q.error} code={q.code} onRetry={q.reload} />;
  const c = q.data;
  const sign = async () => {
    if (!ready) return;
    setBusy(true); setError(null); setSigErr(null);
    const r = await call<{ schedule_number: string }>('owner.signSchedule', { params: { id: c.change_id }, body: { name: c.owner_name, sha256: c.sha256, esign: ready } });
    setBusy(false);
    if (r.ok) { setNumber(r.data.schedule_number); forgetSigned(); } else if (r.fieldErrors?.signature) setSigErr(r.fieldErrors.signature); else setError(r.message);
  };
  return (
    <Screen grouped onRefresh={q.reload} refreshing={q.refreshing} testID="schedule-change">
      <Stack.Screen options={{ title: SCHEDULE.pageTitle }} />
      <Kicker>{SCHEDULE.kicker}</Kicker>
      <Text accessibilityRole="header" style={TITLE}>{c.vehicle_name}</Text>
      <P>{SCHEDULE.from(day(c.effective_from))}</P>
      <Card testID="schedule-compare">
        <Text style={[type.h3, { marginBottom: space.sm }]}>{SCHEDULE.whatChanges}</Text>
        {c.rows.map(([l, b, n]) => (
          <View key={l} style={{ paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: color.line }}>
            <Text style={type.label}>{l}</Text>
            <Row style={{ justifyContent: 'space-between' }}><Text style={type.small}>{SCHEDULE.now}: {b}</Text><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{SCHEDULE.updated}: {n}</Text></Row>
          </View>
        ))}
      </Card>
      <Card>
        <Text style={[type.h3, { marginBottom: space.sm }]}>{SCHEDULE.textTitle}</Text>
        <Text style={[type.small, { color: color.body, fontFamily: font.text, marginBottom: space.md }]} testID="schedule-text">{c.text}</Text>
        {c.signed || number ? <Appear><Notice tone="ok">{SCHEDULE.signed(number ?? undefined)}</Notice></Appear> : (<>
          <EsignSteps box={c.sign} onReady={(r) => { setReady(r); if (r) setSigErr(null); }} />
          {sigErr ? <Notice tone="bad">{sigErr}</Notice> : null}
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <Button label={busy ? SCHEDULE.signing : SCHEDULE.button} busy={busy} disabled={!ready} hint={!ready ? SCHEDULE.why : undefined} onPress={() => void sign()} testID="schedule-sign-submit" />
        </>)}
      </Card>
    </Screen>
  );
}
