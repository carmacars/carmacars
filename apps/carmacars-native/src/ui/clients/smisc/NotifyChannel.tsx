import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { usePortalAct } from '@/api/portal';
import { Card, Notice } from '@/ui/kit';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import type { ClientComp } from '../types';
import { CHANNEL_HINT, CHANNEL_LABEL, CHANNELS, nowWords, quietWords, whyNotWords, type Channel, type Reach } from './rules';
import { Pop } from '@/ui/moves';

// features/portal/NotifyChannel.tsx NotifyChannelCard: "Messages", Email, Text or Both. The card saves as soon as a
// choice is made (saveMyChannel); a refusal puts the old choice back and says why.
function ChannelChoice({ value, onChange, disabled, legend = 'How should we reach you?', hint, testId = 'channel' }: {
  value: Channel; onChange: (c: Channel) => void; disabled?: boolean; legend?: string; hint?: string; testId?: string;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={legend} testID={testId} style={{ gap: space.sm, marginBottom: space.sm }}>
      <Text style={type.label}>{legend}</Text>
      {CHANNELS.map((c) => {
        const on = value === c;
        return (
          <Pressable key={c} testID={`${testId}-${c}`} accessibilityRole="radio" accessibilityLabel={CHANNEL_LABEL[c]} accessibilityHint={CHANNEL_HINT[c]}
            accessibilityState={{ checked: on, disabled }} disabled={disabled} onPress={() => { if (!on) onChange(c); }}
            style={({ pressed }) => [s.option, on && s.optionOn, pressed && { backgroundColor: color.field }, disabled && { opacity: 0.6 }]}>
            <View style={[s.radio, on && { borderColor: color.red }]}>{on ? <Pop style={s.dot} /> : null}</View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{CHANNEL_LABEL[c]}</Text>
              <Text style={type.small}>{CHANNEL_HINT[c]}</Text>
            </View>
          </Pressable>
        );
      })}
      {hint ? <Text style={type.small}>{hint}</Text> : null}
    </View>
  );
}

export const NotifyChannelCard: ClientComp<{ reach: Reach; className?: string }> = ({ p, ctx }) => {
  const act = usePortalAct();
  const [pending, setPending] = useState(false);
  const [value, setValue] = useState<Channel>(p.reach.wanted);
  const [state, setState] = useState<Reach>(p.reach);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const choose = async (c: Channel) => {
    const was = value;
    setValue(c); setMsg(null); setPending(true);
    const r = await act<Reach>('fn', 'smisc.saveChannel', { channel: c });
    setPending(false);
    if (!r.ok) { setValue(was); setMsg({ ok: false, text: r.message }); return; }
    setState(r.data);
    setMsg({ ok: true, text: `Saved. ${nowWords(r.data)}` });
    ctx.reload();
  };
  const why = whyNotWords(state.why_not, state.our_number);
  return (
    <Card testID="notify-channel">
      <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.md }]}>Messages</Text>
      <ChannelChoice value={value} onChange={(c) => void choose(c)} disabled={pending}
        hint={value !== 'email' && state.enabled !== false ? `${quietWords(state.quiet_from, state.quiet_until)} Reply STOP to any text to stop them.` : undefined} />
      {value !== 'email' && why ? <Text style={[type.small, s.note]} testID="notify-why">{why}</Text> : null}
      {msg?.ok ? null : <Text style={type.small} testID="notify-now">{nowWords(state)}</Text>}
      {msg ? <View style={{ marginTop: space.sm }} testID="notify-msg"><Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice></View> : null}
    </Card>
  );
};

const s = StyleSheet.create({
  option: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', minHeight: TOUCH, padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.white },
  optionOn: { borderColor: color.ink },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.red },
  note: { backgroundColor: color.warnSoft, color: color.ink, padding: space.sm, borderRadius: radius.sm, marginBottom: space.sm }
});
