// Mirrors web/src/features/old-photos/useUploads.ts and UploadList.tsx: the background upload queue of Add old photos.
// Two at a time; a network failure waits and tries again (2, 4, 8, 16, then every 30 seconds); a refusal stops that photo.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { color, radius, space, type } from '@/theme';
import { Button, Card, Row } from '@/ui/kit';
import { retryDelay } from './web';
import { Small } from './parts';
import { uploadKey, useFleetUpload, type Picked } from './upload';

export type Kind = 'pickup' | 'return';
export type State = 'waiting' | 'preparing' | 'uploading' | 'done' | 'failed';
export interface Upload { id: string; key: string; name: string; at: string | null; booking: string; kind: Kind; state: State; tries: number; error?: string; dup?: boolean; file: Picked; due: number }
const WORD: Record<State, string> = { waiting: 'Waiting', preparing: 'Getting ready', uploading: 'Uploading', done: 'Added', failed: 'Not added' };

export function useUploads() {
  const send = useFleetUpload();
  const [items, setItems] = useState<Upload[]>([]);
  const live = useRef<Upload[]>([]);
  const active = useRef(0);
  const sendRef = useRef(send); sendRef.current = send;
  const put = useCallback((next: Upload[]) => { live.current = next; setItems(next); }, []);
  const patch = useCallback((id: string, u: Partial<Upload>) => put(live.current.map((x) => (x.id === id ? { ...x, ...u } : x))), [put]);

  const pump = useCallback(() => {
    while (active.current < 2) {
      const next = live.current.find((x) => x.state === 'waiting' && x.due <= Date.now());
      if (!next) break;
      active.current++;
      patch(next.id, { state: 'uploading' });
      void (async () => {
        const r = await sendRef.current<{ duplicate?: boolean }>('old_photo', next.file, { booking: next.booking, kind: next.kind, key: next.key, ...(next.at ? { taken_at: next.at } : {}) });
        if (r.ok) patch(next.id, { state: 'done', error: undefined, dup: Boolean(r.data.duplicate) });
        else if (/no answer|network|timed out|try again/i.test(r.message)) { const tries = next.tries + 1; patch(next.id, { state: 'waiting', tries, error: 'No answer: trying again.', due: Date.now() + retryDelay(tries) }); }
        else patch(next.id, { state: 'failed', error: r.message });
        active.current--; pump();
      })();
    }
    const later = live.current.filter((x) => x.state === 'waiting').map((x) => x.due);
    if (later.length && active.current < 2) setTimeout(pump, Math.max(500, Math.min(...later) - Date.now()));
  }, [patch]);

  const add = (files: Array<{ file: Picked; at: string | null }>, booking: string, kind: Kind) => {
    void (async () => {
      for (const { file, at } of files) {
        const key = await uploadKey(file.uri);
        if (live.current.some((x) => x.key === key && x.booking === booking && x.kind === kind)) continue;
        put([...live.current, { id: `${key}-${live.current.length}`, key, name: file.name, at, booking, kind, state: 'waiting', tries: 0, file, due: 0 }]);
        pump();
      }
    })();
  };
  const retry = (id: string) => { patch(id, { state: 'waiting', error: undefined, due: 0 }); pump(); };
  useEffect(() => () => { active.current = 0; }, []);
  const count = (s: State) => items.filter((x) => x.state === s).length;
  const done = count('done'); const failed = count('failed');
  return { items, done, failed, going: items.length - done - failed, pct: items.length ? Math.round((done / items.length) * 100) : 0, add, retry };
}

export function UploadList({ items, pct, done, failed, going, retry, testID = 'op-uploads' }: { items: Upload[]; pct: number; done: number; failed: number; going: number; retry: (id: string) => void; testID?: string }) {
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
          {u.state === 'failed' ? <Button label="Try again" variant="outline" onPress={() => retry(u.id)} /> : null}
        </View>))}
    </Card>
  );
}
