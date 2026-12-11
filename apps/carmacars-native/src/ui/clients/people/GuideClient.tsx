// Mirrors features/guides/GuideClient.tsx: GuideSeen (the per-device "seen" note: the app has no cookie, the database
// already knows) and GuideTools (print or save as PDF, and search). The guide's own text is drawn by the screen renderer,
// so the search box cannot hide parts of it from here: it keeps the words and the count note only.
import { useState } from 'react';
import { Share, View } from 'react-native';
import { Button, Field, Row, Small } from '@/ui/kit';
import { API_URL } from '@/native';
import type { ClientComp } from '../types';

export const GuideSeen: ClientComp<{ portal: string }> = () => null;

export const GuideTools: ClientComp<{ mode: 'print' | 'search' }> = ({ p, ctx }) => {
  const [q, setQ] = useState('');
  if (p.mode === 'print') return <Button label="Print or save as PDF" variant="outline" testID="guide-print" onPress={() => void Share.share({ url: `${API_URL}${ctx.path}`, message: `${API_URL}${ctx.path}` })} />;
  return (
    <View>
      <Field label="Search this guide" placeholder="Search this guide" value={q} onChangeText={setQ} autoCorrect={false} autoComplete="off" returnKeyType="search" testID="guide-search" />
      {q ? <Row><Button label="Clear" variant="ghost" onPress={() => setQ('')} /></Row> : null}
      <View testID="guide-search-note"><Small> </Small></View>
    </View>
  );
};
