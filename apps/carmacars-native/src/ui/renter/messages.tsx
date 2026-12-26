import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useAct, useApp } from '@/app-state';
import { whenTo, type BookingView } from '@/logic/renter/shared';
import { color, radius, space, type } from '@/theme';
import { Button, Small } from '@/ui/kit';
import { Section } from './parts';

// The booking's messages on its page (the site's Messages): what our team wrote and the renter's replies, then the box.
// Sent with the same action as the site (trip.message); an action tile's ?ask= starts the message.
export function TripMessages({ number, thread, prefill, onSent }: { number: string; thread: BookingView['thread']; prefill?: string; onSent: () => void | Promise<unknown> }) {
  const { api } = useApp();
  const a = useAct();
  const [text, setText] = useState(prefill ?? '');
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(''); // the words show at once, marked until the server has them
  const send = async () => {
    const body = text;
    setSent(false); setSending(body); setText('');
    const r = await a.act('send', () => api.call('trip.message', { params: { number }, body: { body } }));
    if (r.ok) { setSent(true); await onSent(); } else setText((typed) => (typed ? `${body}\n${typed}` : body));
    setSending('');
  };
  return (
    <Section title="Messages" testID="booking-messages">
      {thread.length ? <View style={{ gap: space.sm, marginBottom: space.md }}>{thread.map((m) => {
        const me = m.direction === 'inbound';
        return (
          <View key={m.id} style={{ padding: space.md, borderRadius: radius.md, backgroundColor: me ? color.redSoft : color.field, alignSelf: me ? 'flex-end' : 'flex-start', maxWidth: '92%' }}>
            <Text style={[type.small, { color: color.muted }]}>{me ? 'You' : m.from === 'CarmaCars' ? 'CarmaCars' : `${m.from}, CarmaCars`} · {whenTo(m.at)}</Text>
            <Text style={[type.body, { color: color.ink }]} selectable>{m.body}</Text>
          </View>);
      })}</View> : <Small style={{ color: color.muted, marginBottom: space.md }}>No messages yet. Write to us here about this booking.</Small>}
      {sending ? (
        <View style={{ padding: space.md, borderRadius: radius.md, backgroundColor: color.redSoft, alignSelf: 'flex-end', maxWidth: '92%', opacity: 0.6, marginBottom: space.md }}>
          <Text style={[type.small, { color: color.muted }]}>Sending</Text>
          <Text style={[type.body, { color: color.ink }]}>{sending}</Text>
        </View>) : null}
      <Text style={[type.label, { marginBottom: space.xs }]} nativeID="pt-msg-body">Your message</Text>
      <TextInput value={text} onChangeText={setText} multiline maxLength={4000} accessibilityLabel="Your message" accessibilityLabelledBy="pt-msg-body" testID="booking-message-body"
        style={{ minHeight: 96, borderWidth: 1.5, borderColor: a.fieldErrors.body ? color.red : color.line, borderRadius: radius.md, padding: space.md, fontSize: 16, color: color.ink, backgroundColor: color.white, textAlignVertical: 'top' }} />
      {a.fieldErrors.body || a.error ? <Text accessibilityRole="alert" style={[type.small, { color: color.red, marginTop: space.xs }]}>{a.fieldErrors.body ?? a.error}</Text> : null}
      {sent ? <Text accessibilityLiveRegion="polite" style={[type.small, { marginTop: space.xs }]}>Sent. Our team will reply here and by email.</Text> : null}
      <Button label={a.busy ? 'Sending' : 'Send'} busy={!!a.busy} disabled={!text.trim()} onPress={() => void send()} style={{ marginTop: space.sm, marginBottom: 0 }} testID="booking-message-send" />
      {/* the hint beside a greyed-out button (the site's WhyDisabled) */}
      {!text.trim() ? <Small style={{ marginTop: space.xs }}>Type the message first</Small> : null}
    </Section>
  );
}
