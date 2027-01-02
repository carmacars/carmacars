import { Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { dropSave, forgetGroup, removePhoto, retryGroup, useGroup, useQueue, waitingLine } from '@/photo-queue';
import { placeOf } from '@/logic/photo-queue';
import { color, space, type } from '@/theme';
import { Button, Notice, Row } from '@/ui/kit';

// REQ-1370: what the photo queue does, in words (the website's features/uploads/UploadTray.tsx). Sending: on the form, its
// photos on their way. SendingTray: on every screen, every file that was refused and every save that did not go through.
export function Sending({ group }: { group: string }) {
  const { online } = useApp();
  const q = useGroup(group);
  return (
    <View testID="sending" accessibilityLiveRegion="polite">
      {q.waiting.length ? <Text style={[type.small, { color: color.ink, marginVertical: space.sm }]}>{waitingLine(q.waiting.length, online)}</Text> : null}
      {q.save && !q.save.error && !q.refused.length ? <Notice tone="ok">{`${q.save.label ?? 'This'} saves by itself when the photos have arrived. You can go on.`}</Notice> : null}
    </View>);
}

export function SendingTray() {
  const { items, saves } = useQueue();
  const refused = items.filter((x) => x.error);
  const stuck = saves.filter((f) => f.error);
  if (!refused.length && !stuck.length) return null;
  return (
    <View testID="sending-tray" accessibilityLiveRegion="polite" style={{ paddingHorizontal: space.lg, paddingTop: space.sm, backgroundColor: color.white }}>
      {[...new Set(refused.map((x) => x.job))].map((group) => {
        // one at a time: the next shows when this one is settled
        const all = refused.filter((x) => x.job === group);
        const label = saves.find((f) => f.group === group)?.label ?? placeOf(group);
        return (
          <View key={group} testID="photo-refused"><Notice tone="bad">{`${label}: ${all.length === 1 ? 'a file was' : `${all.length} files were`} not accepted. ${all[0]!.error}`}</Notice>
            <Row><Button label="Try again" variant="outline" size="sm" onPress={() => retryGroup(group)} /><Button label="Remove it" variant="ghost" size="sm" onPress={() => removePhoto(all[0]!.id)} /></Row></View>);
      })}
      {stuck.map((f) => (
        <View key={f.group}><Notice tone={f.done ? 'warn' : 'bad'}>{f.done ? f.error! : `${f.label ?? placeOf(f.group)} did not go through: ${f.error}`}</Notice>
          <Row>{f.done ? null : <Button label="Try again" variant="outline" size="sm" onPress={() => retryGroup(f.group)} />}
            {/* a form keeps the photos that arrived, for when it is saved again */}
            <Button label="Close" variant="ghost" size="sm" onPress={() => (f.done || f.kind === 'messages' ? forgetGroup : dropSave)(f.group)} /></Row></View>))}
    </View>);
}
