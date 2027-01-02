// Mirrors web/src/features/old-photos/useUploads.ts and UploadList.tsx: the background uploads of Add old photos. REQ-1370:
// they go through the app's photo queue (src/photo-queue.ts), so they go on when the screen or the app is closed.
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { finishWhenSent, forgetGroup, picking, queueFile, removePhoto, retryGroup, useQueue } from '@/photo-queue';
import { color, radius, space, type } from '@/theme';
import { Button, Card, Row } from '@/ui/kit';
import { Small } from './parts';
import { uploadKey, type Picked } from './upload';

export type Kind = 'pickup' | 'return';
export type State = 'waiting' | 'uploading' | 'done' | 'failed';
export interface Upload { id: string; group: string; key: string; name: string; state: State; error?: string; dup?: boolean }
const WORD: Record<State, string> = { waiting: 'Waiting', uploading: 'Uploading', done: 'Added', failed: 'Not added' };
const groupOf = (booking: string, kind: Kind) => `old-photos:${booking}:${kind}`;

/** `onFull`: a photo could not be kept on the phone. */
export function useUploads(onFull: () => void) {
  const q = useQueue();
  const mine = (group: string) => group.startsWith('old-photos:');
  // what arrived while this screen is open stays in its list
  const seen = useRef(new Map<string, Upload>()).current;
  for (const a of q.arrived) if (mine(a.group)) seen.set(`${a.group}:${a.tag}`, { id: `${a.group}:${a.tag}`, group: a.group, key: a.tag, name: a.shot, state: 'done', dup: !!(a.data as { duplicate?: boolean } | null)?.duplicate });
  const items: Upload[] = [
    ...q.items.filter((x) => mine(x.job)).map((x) => ({ id: x.id, group: x.job, key: x.fields.tag!, name: x.shot, state: x.error ? 'failed' as const : x.state === 'sending' ? 'uploading' as const : 'waiting' as const, error: x.error })),
    ...seen.values()];
  // not while a pile is being put in the queue: its report needs to know what arrived
  const [adding, setAdding] = useState(0);
  const over = adding ? '' : [...new Set(q.arrived.map((a) => a.group))].filter((g) => mine(g) && !q.items.some((x) => x.job === g) && !q.saves.some((f) => f.group === g)).join('|');
  useEffect(() => { if (over) for (const g of over.split('|')) forgetGroup(g); }, [over]);

  /** `then`: what goes on the report once its photos are in */
  const add = (files: Array<{ file: Picked; at: string | null }>, booking: string, kind: Kind, then?: Record<string, unknown>) => {
    const group = groupOf(booking, kind);
    const some = items.some((x) => x.group === group && x.state === 'done');
    setAdding((n) => n + 1);
    void picking(group, async () => {
      const had = new Set(items.filter((x) => x.group === group).map((x) => x.key));
      for (const { file, at } of files) {
        const key = await uploadKey(file.uri);
        if (had.has(key)) continue;
        had.add(key);
        if (!(await queueFile({ job: group, seq: 0, shot: file.name || 'Photo', fields: { via: 'portal', target: 'old_photo', tag: key, name: file.name || 'photo.jpg', booking, kind, key, ...(at ? { taken_at: at } : {}) } }, file))) { onFull(); break; }
      }
      if (then) finishWhenSent(group, 'form', { call: 'ops', action: 'catchup_report_set', p: { booking, kind, ...then }, any: !some }, 'The report of the old photos');
    }).finally(() => setAdding((n) => n - 1));
  };
  const count = (s: State) => items.filter((x) => x.state === s).length;
  const done = count('done'); const failed = count('failed');
  return { items, done, failed, going: items.length - done - failed, pct: items.length ? Math.round((done / items.length) * 100) : 0, add };
}

export function UploadList({ items, pct, done, failed, going, testID = 'op-uploads' }: { items: Upload[]; pct: number; done: number; failed: number; going: number; testID?: string }) {
  if (!items.length) return null;
  return (
    <Card testID={testID}>
      <View accessibilityRole="progressbar" accessibilityLabel="Photos uploaded" accessibilityValue={{ min: 0, max: 100, now: pct }} style={{ height: 8, borderRadius: radius.pill, backgroundColor: color.line, overflow: 'hidden' }}>
        <View style={{ width: `${pct}%`, height: 8, backgroundColor: color.red }} />
      </View>
      <Text testID={`${testID}-summary`} style={[type.body, { marginTop: space.sm }]}><Text style={{ fontWeight: '700' }}>{done} of {items.length} added</Text>{' '}
        {going ? `${going} still going: you can keep working, they go on in the background.` : failed ? `${failed} not added` : 'All added.'}</Text>
      {items.map((u) => (
        <View key={u.id} testID="op-file" style={{ marginTop: space.sm }}>
          <Row style={{ justifyContent: 'space-between' }}><Small numberOfLines={1} style={{ flex: 1 }}>{u.name || 'Photo'}</Small><Small>{u.dup ? 'Already added' : WORD[u.state]}</Small></Row>
          {u.error && u.state !== 'done' ? <Small style={{ color: color.red }}>{u.error}</Small> : null}
          {u.state === 'failed' ? <Row><Button label="Try again" variant="outline" onPress={() => retryGroup(u.group)} /><Button label="Remove it" variant="ghost" onPress={() => removePhoto(u.id)} /></Row> : null}
        </View>))}
    </Card>
  );
}
