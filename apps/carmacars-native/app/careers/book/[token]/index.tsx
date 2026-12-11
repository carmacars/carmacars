import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { CAREER, fmtDay, fmtSlot, MANILA, slotDay, type CareerBooking } from '@/logic/auth/shared-auth';
import { color, radius, space, type } from '@/theme';
import { Appear, Busy, Button, Card, Failed, H1, Notice, Screen } from '@/ui/kit';
import { BadLink } from '@/ui/auth/career-parts';
import { InlineLink } from '@/ui/auth/parts';

// /careers/book/[token], as the website's BookingPicker (REQ-844): the candidate's own link. The open call times grouped by
// day in Toronto time (Manila beside them for a remote role); a tap picks, the button books; a booked call is moved the
// same way or cancelled. The database locks the slot. An open AI interview goes to the interview instead, as on the site.
export default function BookCall() {
  const { api } = useApp();
  const router = useRouter();
  const { token = '' } = useLocalSearchParams<{ token: string }>();
  const load = useLoad(`careers.booking:${token}`, () => api.call('careers.booking', { params: { token } }));
  useEffect(() => { if (load.data?.interview) router.replace(`/careers/interview/${token}` as never); }, [load.data?.interview, router, token]);
  return (
    <Screen testID="careers-book" onRefresh={load.reload} refreshing={load.refreshing}>
      <Stack.Screen options={{ title: CAREER.callTitle }} />
      {load.loading ? <Busy /> : load.error && !load.data ? <Failed message={load.error} onRetry={load.reload} />
        : !load.data?.view ? (load.data?.interview ? <Busy /> : <BadLink />)
        : <Picker token={token} v={load.data.view} reload={load.reload} />}
    </Screen>
  );
}

function Picker({ token, v, reload }: { token: string; v: CareerBooking; reload: () => void }) {
  const { api, open } = useApp();
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const days = useMemo(() => {
    const m = new Map<string, CareerBooking['slots']>();
    for (const s of v.slots) { const k = slotDay(s.starts_at); m.set(k, [...(m.get(k) ?? []), s]); }
    return [...m.entries()];
  }, [v.slots]);
  const booked = v.booked;
  const both = (iso: string) => `${fmtSlot(iso)}${v.remote ? ` ${CAREER.inManila(fmtSlot(iso, MANILA))}` : ''}`;
  const confirm = async () => {
    if (!pick) return;
    setBusy(true); setMsg(null);
    const r = await api.call('careers.book', { params: { token }, body: { slot: pick } });
    setBusy(false);
    if (!r.ok) { setMsg({ tone: 'bad', text: r.message }); reload(); return; }
    setMsg({ tone: 'ok', text: r.data.moved ? CAREER.moved : CAREER.booked });
    setPick(null); reload();
  };
  const cancel = () => Alert.alert(CAREER.cancelCall, CAREER.cancelAsk, [{ text: 'Keep it', style: 'cancel' }, { text: CAREER.cancelCall, style: 'destructive', onPress: () => void (async () => {
    setBusy(true); setMsg(null);
    const r = await api.call('careers.cancel', { params: { token } });
    setBusy(false);
    setMsg(r.ok ? { tone: 'ok', text: CAREER.cancelled } : { tone: 'bad', text: r.message });
    reload();
  })() }]);

  if (!v.can_book && !booked) {
    return <Appear><H1>{CAREER.hi(v.first_name)}</H1><Text style={type.body} testID="book-closed">{v.status === 'interviewed' || v.status === 'hired' || v.status === 'rejected' ? CAREER.callDone : CAREER.cannotBook}</Text></Appear>;
  }
  const chosen = pick ? v.slots.find((s) => s.id === pick) : null;
  return (
    <View testID="booking">
      <Appear>
        <H1>{booked ? CAREER.yourCall(v.first_name) : CAREER.bookCall(v.first_name)}</H1>
        <Text style={[type.body, { color: color.muted, marginBottom: space.lg }]}>{CAREER.bookLead(v.role_title, v.remote)}</Text>
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      </Appear>
      {booked ? (
        <Appear delay={60}>
          <Card testID="book-booked">
            <Text style={[type.h3, { marginBottom: space.sm }]}>{both(booked.starts_at)}</Text>
            <Text style={[type.body, { marginBottom: space.md }]}>{booked.mode === 'video'
              ? (booked.meet_url ? <>{CAREER.videoCall} <InlineLink label={booked.meet_url} onPress={() => open(booked.meet_url!)} />. {CAREER.videoOpen}</> : CAREER.videoInEmail)
              : CAREER.phoneCall(v.phone_last)}</Text>
            <Button label={CAREER.cancelCall} variant="outline" onPress={cancel} disabled={busy} testID="book-cancel" />
            <Text style={type.small}>{CAREER.moveHint}</Text>
          </Card>
        </Appear>
      ) : null}
      {days.length === 0 ? <Notice>{CAREER.noTimes}</Notice> : (
        <View>
          {days.map(([day, slots], i) => (
            <Appear key={day} delay={60 + i * 30} style={{ marginBottom: space.lg }}>
              <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{fmtDay(day)}</Text>
              <View accessibilityRole="radiogroup" style={s.slots}>
                {slots.map((sl) => {
                  const mine = booked?.slot_id === sl.id;
                  const on = pick === sl.id;
                  return (
                    <Pressable key={sl.id} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: mine }} disabled={mine} onPress={() => setPick(sl.id)} testID="book-slot"
                      style={[s.slot, on && { backgroundColor: color.black, borderColor: color.black }, mine && { borderColor: color.red }]}>
                      <Text style={[type.label, { color: on ? color.white : color.ink }]}>{fmtSlot(sl.starts_at, undefined, false)}</Text>
                      {v.remote ? <Text style={[type.small, { color: on ? color.line : color.muted }]}>{fmtSlot(sl.starts_at, MANILA, false)} {CAREER.manila}</Text> : null}
                      {mine ? <Text style={[type.small, { color: color.red }]}>{CAREER.yourCallMark}</Text> : null}
                    </Pressable>
                  );
                })}
              </View>
            </Appear>
          ))}
          <Button label={busy ? CAREER.booking : chosen ? `${booked ? CAREER.moveTo : CAREER.book} ${fmtSlot(chosen.starts_at)}` : CAREER.chooseTime} onPress={() => void confirm()}
            disabled={!pick} busy={busy} hint={!pick ? CAREER.pickFirst : undefined} testID="book-confirm" />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  slot: { minHeight: 48, minWidth: 96, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, borderWidth: 1.5, borderColor: color.line, justifyContent: 'center', backgroundColor: color.white }
});
