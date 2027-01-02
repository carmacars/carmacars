import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { forgetLoaded, useApp, useLoad } from '@/app-state';
import { groupSlots, span, type AccountResponses } from '@/logic/account/shared';
import { openSite } from '@/native';
import { color, font, space, type } from '@/theme';
import { Appear, Busy, Button, Chip, Failed, Field, Screen, Small, Wrap } from '@/ui/kit';
import { Radio, Say, Section } from '@/ui/account/parts';

// REQ-787 (6040): an owner lead's own page for their call with CarmaCars (/meet/[token], web app/meet/[token]/page.tsx and
// features/meetings/LeadBooking.tsx), from the link in our email; no account. They pick a free time (video or phone), move or
// cancel it. Opening the page changes nothing. No staff email address or phone number is shown (REQ-613).
type Peek = AccountResponses['link.meet'];
const STATE: Record<string, string> = {
  not_found: 'This link is not valid. Open the link in our email again.',
  replaced: 'This link was replaced by a newer one. Use the link in our newest email.',
  closed: 'This booking page is closed. Reply to our email and we will help.',
  busy: 'This page was opened many times in the last hour. Try again in a little while.'
};
const WORDS: Record<string, string> = {
  taken: 'That time was just taken. Pick another one.',
  phone: 'Enter a Canadian or US phone number so we can call you.',
  too_many: 'Too many changes in a short time. Wait a few minutes and try again.',
  closed: 'This booking page is closed. Reply to our email and we will help.',
  not_found: 'This booking page is not valid any more. Use the link in our newest email.',
  none: 'There is no call to cancel.'
};

export default function MeetLink() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { api, config } = useApp();
  const key = `link:meet:${token}`;
  const r = useLoad<Peek>(key, () => api.call('link.meet', { params: { token } }));
  if (r.loading) return <Screen><Busy label="Opening your call page" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const p = r.data;
  const m = p.meeting ?? null;
  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="meet">
      <Stack.Screen options={{ title: 'Your call with CarmaCars' }} />
      <Appear><Text accessibilityRole="header" style={[type.h1, { marginBottom: space.md }]}>{p.first_name ? `Your call with CarmaCars, ${p.first_name}` : 'Your call with CarmaCars'}</Text></Appear>
      {p.state !== 'open' ? <Say tone="warn" testID="meet-state">{STATE[p.state] ?? STATE.not_found!}</Say> : (<>
        {m ? (<Appear delay={60}>
          <Text style={[type.body, { marginBottom: space.md }]} testID="meet-when"><Text style={{ fontFamily: font.semi, color: color.ink }}>{span(m.starts_at, m.ends_at)}</Text> (Toronto time), {m.mode === 'video' ? 'a video call here in your browser' : 'a phone call: we call you'}, with {p.host_first} from CarmaCars.</Text>
          {m.mode === 'video' ? (m.join_open && p.media ? (<View style={{ marginBottom: space.md }}>
            <Small style={{ marginBottom: space.sm }}>Use a phone or a computer with a camera, in a quiet place. Your browser asks for the camera and the microphone: allow both. You can share your screen in the call.</Small>
            <Button label="Join the call" onPress={() => void openSite(`/meet/${encodeURIComponent(token)}`, config?.site_url)} testID="meet-join" />
          </View>) : <Small style={{ marginBottom: space.md }} >{p.media ? 'The Join button shows here 15 minutes before the call.' : 'The video call is not available right now: we will call you instead.'}</Small>) : null}
          <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>Need another time?</Text>
        </Appear>) : <Appear delay={60}><Text style={[type.body, { marginBottom: space.md }]}>{p.host_first} from CarmaCars would like a short call about listing your car. Pick a time that suits you.</Text></Appear>}
        <LeadBooking token={token} slots={p.slots ?? []} hasPhone={!!p.has_phone} current={m ? { mode: m.mode } : null} onDone={() => { forgetLoaded(key); r.reload(); }} />
      </>)}
    </Screen>
  );
}

function LeadBooking({ token, slots, hasPhone, current, onDone }: { token: string; slots: string[]; hasPhone: boolean; current: { mode: 'video' | 'phone' } | null; onDone: () => void }) {
  const { api } = useApp();
  const days = groupSlots(slots);
  const [day, setDay] = useState(0);
  const [mode, setMode] = useState<'video' | 'phone'>(current?.mode ?? 'video');
  const [at, setAt] = useState('');
  const [phone, setPhone] = useState('');
  const [reason, setReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const post = async (body: { action: 'book' | 'cancel'; starts_at?: string; mode?: 'video' | 'phone'; phone?: string; reason?: string }, ok: string) => {
    setMsg(null); setPending(true);
    const x = await api.call('link.meetAct', { params: { token }, body: { starts_at: undefined, mode: undefined, phone: undefined, reason: undefined, ...body } });
    setPending(false);
    if (x.ok && x.data.ok) { setMsg({ ok: true, text: ok }); setAt(''); setCancelOpen(false); onDone(); }
    else setMsg({ ok: false, text: (x.ok ? WORDS[x.data.error ?? ''] : x.message) ?? 'Something went wrong. Try again.' });
  };
  const d = days[Math.min(day, days.length - 1)];
  return (
    <Section testID="meet-booking" delay={120}>
      <Text style={[type.label, { marginBottom: space.sm }]}>How would you like to talk?</Text>
      <Radio label="Video call in your browser (you can share your screen)" on={mode === 'video'} onPress={() => setMode('video')} testID="meet-mode-video" />
      <Radio label="Phone call: we call you" on={mode === 'phone'} onPress={() => setMode('phone')} testID="meet-mode-phone" />
      {mode === 'phone' && !hasPhone ? <Field label="Your phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" testID="meet-phone" /> : null}
      {!d ? <View testID="meet-slots-none"><Small style={{ marginBottom: space.md }}>No available times in the next days. Reply to our email and we will find one.</Small></View> : (
        <View testID="meet-slots" style={{ marginBottom: space.md }}>
          <Text style={[type.label, { marginBottom: space.xs }]}>Day</Text>
          <Wrap style={{ marginBottom: space.sm }}>{days.map((g, i) => <Chip key={g.key} label={`${g.label} (${g.times.length} open)`} on={i === day} onPress={() => { setDay(i); setAt(''); }} />)}</Wrap>
          <Wrap>{d.times.map((t) => <Chip key={t.iso} label={t.label} on={at === t.iso} onPress={() => setAt(t.iso)} />)}</Wrap>
        </View>
      )}
      <Button label={current ? 'Move my call to this time' : 'Book this time'} busy={pending} disabled={pending || !at} hint={!at ? 'Pick a time first.' : undefined} testID="meet-book"
        onPress={() => void post({ action: 'book', starts_at: at, mode, phone }, current ? 'Moved. The new time is in your email, with the updated calendar invite.' : 'Booked. The calendar invite is in your email.')} />
      {!at ? <Small>Pick a time first.</Small> : null}
      {current ? (<View style={{ marginTop: space.md }}>
        <Button variant="ghost" label="Cancel my call" disabled={pending} onPress={() => setCancelOpen(!cancelOpen)} testID="meet-cancel" />
        {cancelOpen ? (<>
          <Field label="Why (optional)" value={reason} maxLength={300} onChangeText={setReason} />
          <Button label="Yes, cancel it" disabled={pending} onPress={() => void post({ action: 'cancel', reason }, 'Your call is cancelled. You can book a new time here any time.')} testID="meet-cancel-yes" />
        </>) : null}
      </View>) : null}
      {msg ? <View style={{ marginTop: space.sm }}><Say tone={msg.ok ? 'ok' : 'bad'} testID="meet-msg">{msg.text}</Say></View> : null}
    </Section>
  );
}
