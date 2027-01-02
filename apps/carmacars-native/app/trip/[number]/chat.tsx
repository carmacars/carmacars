import { useNewest } from '@/ui/modal';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Platform, StyleSheet, Text, View } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useAct, useApp, useLoad } from '@/app-state';
import { when } from '@/logic/format';
import { color, font, radius, space, textSize } from '@/theme';
import { AskChip, BubbleBox, ChatBar, DayLine, HAIR, PAGE, said, Under } from '@/ui/chat';
import { Busy, Notice, Screen } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { CarStage, Nothing, picOf } from '@/ui/look';
import type { CarPic } from '../../../../../web/src/features/phone/Phone.tsx';
import { loadTrip, type TripData } from '@/trip-data';
import { PullActions } from '@/ui/screen/pull-actions';
import { ASK } from '@/logic/renter/shared';

// The trip's messages with the CarmaCars team: the same thread as on the booking's page. New messages are read every
// 20 seconds while the screen is open, and arrive as alerts when it is not.
export default function Chat() {
  const { number, ask } = useLocalSearchParams<{ number: string; ask?: string }>();
  const { api, online } = useApp();
  const trip = useLoad<TripData>(`trip:${number}`, () => loadTrip(api, number));
  const { busy, error, act } = useAct();
  const insets = useSafeAreaInsets();
  // a link with ?ask= (Add a driver, Report a problem) starts the message as the site's booking page does
  const [text, setText] = useState(ask ? ASK[ask] ?? '' : '');
  const [car, setCar] = useState<CarPic | null>(null);
  useEffect(() => { void api.call('msg.read', { body: { side: 'renter', what: 'pics', p: {} } } as never).then((r) => { if (r.ok) setCar((r.data as Record<string, CarPic>)[number] ?? null); }); }, [api, number]);
  const list = useRef<FlatList>(null);
  // not while another page is over it (the Simulator showed the booking read every 20 seconds behind Cars)
  const front = useIsFocused();
  useEffect(() => { if (!front) return; const t = setInterval(() => trip.reload(), 20_000); return () => clearInterval(t); }, [front]); // eslint-disable-line react-hooks/exhaustive-deps
  const newest = useNewest(() => list.current?.scrollToEnd({ animated: false }));
  const send = async () => {
    const body = text.trim();
    if (body.length < 2) return;
    const r = await act('send', () => api.call('trip.message', { params: { number }, body: { body } }));
    if (r.ok) { setText(''); newest.now(); trip.reload(); }
  };
  if (trip.loading) return <Screen grouped><Busy /></Screen>;
  if (!trip.data) return <TripFailed v={trip} message="The messages could not be loaded." />;
  const msgs = trip.data.messages;
  const b = trip.data.booking;
  return (
    <View style={{ flex: 1, backgroundColor: PAGE }}>
      <Stack.Screen options={{ title: 'Messages' }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} low={insets.bottom}>
        <View style={s.trip}>
          <CarStage {...picOf(car)} style={{ width: 68, height: 46, borderRadius: radius.md }} icon={24} />
          <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={s.car}>{`${b.vehicle_year} ${b.vehicle_make} ${b.vehicle_model}`}</Text><Text numberOfLines={1} style={s.num}>{number}</Text></View>
        </View>
        <PullActions onRefresh={trip.reload} refreshing={trip.refreshing} testID="trip-chat" grouped still flush rawFooter footer={<View style={[s.foot, { paddingBottom: insets.bottom }]}>
          {error ? <View style={{ paddingHorizontal: space.lg, paddingTop: 8 }}><Notice tone="bad">{error}</Notice></View> : null}
          <ChatBar value={text} onChange={setText} onSend={() => void send()} canSend={text.trim().length >= 2 && online} busy={busy === 'send'} placeholder={online ? 'Write a message' : 'No connection'} label="Your message" editable={online} inputID="message" sendID="send" />
        </View>} list={(pl) => (
        <FlatList {...pl} ref={list} data={msgs} keyExtractor={(m) => m.id} contentContainerStyle={{ padding: space.lg, flexGrow: 1, justifyContent: msgs.length ? 'flex-end' : 'center' }} onScroll={(e) => { pl.onScroll(e); newest.onScroll(e); }} onContentSizeChange={newest.onContentSizeChange}
          ListEmptyComponent={<View style={{ gap: 10 }}><Nothing icon="chat" title="No messages yet" body="Ask us anything about this trip. We answer here and by alert." />
            {['Where do I pick up the car?', 'Can I keep the car longer?', 'Can someone else drive too?'].map((q) => <AskChip key={q} text={q} onPress={() => setText(q)} />)}</View>}
          renderItem={({ item, index }) => {
            const mine = item.direction === 'inbound';
            const prev = msgs[index - 1], next = msgs[index + 1];
            const same = (o: typeof item | undefined) => !!o && o.direction === item.direction && o.from === item.from && day(o.at) === day(item.at) && Math.abs(Date.parse(o.at) - Date.parse(item.at)) < 600_000;
            return (<>
              {!prev || day(prev.at) !== day(item.at) ? <DayLine>{day(item.at)}</DayLine> : null}
              <BubbleBox mine={mine} first={!same(prev)} last={!same(next)} label={`${mine ? 'You' : item.from}, ${when(item.at)}: ${item.body}`}><Text style={said(mine)}>{item.body}</Text></BubbleBox>
              {same(next) ? null : <Under mine={mine}>{`${mine ? 'You' : item.from} · ${clock(item.at)}`}</Under>}
            </>);
          }} />)}>{null}</PullActions>
      </KeyboardAvoidingView>
    </View>
  );
}
const day = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Toronto' });
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto' });
const s = StyleSheet.create({
  trip: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: space.lg, paddingVertical: 8, backgroundColor: color.white, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: HAIR },
  car: { fontFamily: font.semi, fontSize: 16, lineHeight: 21, color: color.ink },
  num: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 18, color: color.groupedText },
  foot: { backgroundColor: color.white, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR }
});
