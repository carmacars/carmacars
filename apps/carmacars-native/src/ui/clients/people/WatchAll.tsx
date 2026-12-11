// Mirrors features/careers/admin/WatchAll.tsx: every answer's video one after the other with its question above.
// Playing a video in the app needs expo-video, which is not installed: each video opens in the phone's player.
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Button, Row, Small } from '@/ui/kit';
import { type } from '@/theme';
import type { ClientComp } from '../types';
import { siteUrl } from './bits';

export const WatchAll: ClientComp<{ items: Array<{ id: string; url: string; label: string; prompt: string }> }> = ({ p: { items } }) => {
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const cur = items[i];
  if (!open) return <View><Button label="Watch all" onPress={() => setOpen(true)} testID="cand-ai-watch-all" /><Small>{items.length} videos, one after the other</Small></View>;
  if (!cur) return null;
  return (
    <View testID="cand-ai-watch">
      <Small>{cur.label} of {items.length} videos</Small>
      <Text style={[type.h3]}>{cur.prompt}</Text>
      <Button label={`Play ${cur.label}: video`} onPress={() => void Linking.openURL(siteUrl(cur.url))} testID="cand-ai-watch-video" />
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Previous" variant="ghost" disabled={i === 0} hint={i === 0 ? 'This is the first one' : undefined} onPress={() => setI(i - 1)} />
        <Button label="Next" variant="ghost" disabled={i + 1 >= items.length} hint={i + 1 >= items.length ? 'This is the last one' : undefined} onPress={() => setI(i + 1)} testID="cand-ai-watch-next" />
        <Button label="Close" variant="ghost" onPress={() => setOpen(false)} />
      </Row>
    </View>
  );
};
