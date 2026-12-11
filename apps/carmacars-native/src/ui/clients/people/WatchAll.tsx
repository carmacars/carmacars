// Mirrors features/careers/admin/WatchAll.tsx: every answer's video one after the other in one player (expo-video), with
// the question it answers above it. Previous and Next jump between answers; the next one starts when one ends.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Row, Small } from '@/ui/kit';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { siteUrl } from './bits';
import { Played } from './LessonVideo';

export const WatchAll: ClientComp<{ items: Array<{ id: string; url: string; label: string; prompt: string }> }> = ({ p: { items } }) => {
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const cur = items[i];
  if (!open) return <View><Button label="Watch all" onPress={() => setOpen(true)} testID="cand-ai-watch-all" /><Small>{items.length} videos, one after the other</Small></View>;
  if (!cur) return null;
  return (
    <View testID="cand-ai-watch">
      <Small>{cur.label} of {items.length} videos</Small>
      <Text style={[type.h3, { marginVertical: space.xs }]}>{cur.prompt}</Text>
      <Played key={cur.id} url={siteUrl(cur.url)} label={`${cur.label}: video`} testID="cand-ai-watch-video" autoPlay onEnd={() => { if (i + 1 < items.length) setI(i + 1); }} />
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Previous" variant="outline" disabled={i === 0} hint={i === 0 ? 'This is the first one' : undefined} onPress={() => setI(i - 1)} />
        <Button label="Next" variant="outline" disabled={i + 1 >= items.length} hint={i + 1 >= items.length ? 'This is the last one' : undefined} onPress={() => setI(i + 1)} testID="cand-ai-watch-next" />
        <Button label="Close" variant="outline" onPress={() => setOpen(false)} />
      </Row>
    </View>
  );
};
