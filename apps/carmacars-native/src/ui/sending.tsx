import { Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { forgetGroup, removePhoto, retryGroup, useGroup, useQueue, waitingLine } from '@/photo-queue';
import { color, space, type } from '@/theme';
import { Button, Notice, Row } from '@/ui/kit';

// REQ-1370: what the photo queue does, in words (the website's features/uploads/UploadTray.tsx). Sending: on the form, its
// photos on their way and those refused. SendingTray: on every screen, a save that did not go through.
export function Sending({ group }: { group: string }) {
  const { online } = useApp();
  const q = useGroup(group);
  return (
    <View testID="sending" accessibilityLiveRegion="polite">
      {q.waiting.length ? <Text style={[type.small, { color: color.ink, marginVertical: space.sm }]}>{waitingLine(q.waiting.length, online)}</Text> : null}
      {q.save?.label ? null : <Refused items={q.refused} />}
      {q.save && !q.save.error && !q.refused.length ? <Notice tone="ok">{`${q.save.label ?? 'This'} saves by itself when the photos have arrived. You can go on.`}</Notice> : null}
    </View>);
}
const Refused = ({ items }: { items: Array<{ id: string; job: string; error?: string }> }) => (<>{items.map((x) => (
  <View key={x.id} testID="photo-refused"><Notice tone="bad">{`Not accepted: ${x.error ?? 'this file.'}`}</Notice>
    <Row><Button label="Try again" variant="outline" size="sm" onPress={() => retryGroup(x.job)} /><Button label="Remove it" variant="ghost" size="sm" onPress={() => removePhoto(x.id)} /></Row></View>))}</>);

export function SendingTray() {
  const { items, saves } = useQueue();
  const named = saves.filter((f) => f.label && (f.error || items.some((x) => x.job === f.group && x.error)));
  if (!named.length) return null;
  return (
    <View testID="sending-tray" accessibilityLiveRegion="polite" style={{ paddingHorizontal: space.lg, paddingTop: space.sm, backgroundColor: color.white }}>
      {named.map((f) => (f.error ? (
        <View key={f.group}><Notice tone={f.done ? 'warn' : 'bad'}>{f.done ? f.error : `${f.label} did not go through: ${f.error}`}</Notice>
          <Row>{f.done ? null : <Button label="Try again" variant="outline" size="sm" onPress={() => retryGroup(f.group)} />}<Button label="Close" variant="ghost" size="sm" onPress={() => forgetGroup(f.group)} /></Row></View>
      ) : <View key={f.group}><Text style={type.small}>{f.label}: a file was not accepted.</Text><Refused items={items.filter((x) => x.job === f.group && x.error)} /></View>))}
    </View>);
}
