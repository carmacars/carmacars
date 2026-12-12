// Mirrors web/src/features/admin/settings-index/SettingsIndex.tsx
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Appear, Card, Chip, Field, H2, Small, useScrollTo, Wrap } from '@/ui/kit';
import { color, type } from '@/theme';
import type { ClientComp } from '../types';

interface Card_ { href: string; title: string; about: string }
type Section = { id: string; title: string; about: string; cards: Card_[] };
// the website's cardMatches: every word, in the name or description, any case
const matches = (c: Card_, q: string) => { const w = q.toLowerCase().split(/\s+/).filter(Boolean); const t = `${c.title} ${c.about}`.toLowerCase(); return w.every((x) => t.includes(x)); };

export const SettingsIndex: ClientComp<{ sections: Section[] }> = ({ p, ctx }) => {
  const [q, setQ] = useState('');
  const scrollTo = useScrollTo();
  // each section's y inside this block, and the block's own y on the screen (the web's #section anchors)
  const at = useRef<Record<string, number>>({});
  const top = useRef(0);
  const shown = p.sections.map((s) => ({ ...s, cards: s.cards.filter((c) => matches(c, q)) })).filter((s) => s.cards.length);
  return (
    <View testID="settings-index" onLayout={(e) => { top.current = e.nativeEvent.layout.y; }}>
      <Field label="Find a setting" placeholder="Find a setting: fees, reviews, staff, email" value={q} onChangeText={setQ} autoCapitalize="none" autoCorrect={false} returnKeyType="search" testID="settings-search" />
      <Wrap style={{ marginBottom: 12 }}>{p.sections.map((s) => <Chip key={s.id} label={s.title} on={false} onPress={() => { const y = at.current[s.id]; if (y !== undefined) scrollTo(top.current + y); }} testID={`settings-jump-${s.id}`} />)}</Wrap>
      {shown.length === 0 ? <Small>{`No setting matches "${q}". Try one word, for example fees or email.`}</Small> : null}
      {shown.map((s, i) => (
        <View key={s.id} onLayout={(e) => { at.current[s.id] = e.nativeEvent.layout.y; }}>
        <Appear delay={Math.min(i, 5) * 40}>
          <View testID={`settings-sec-${s.id}`}>
            <H2>{s.title}</H2>
            <Small>{s.about}</Small>
            <View style={{ height: 8 }} />
            {s.cards.map((c) => (
              <Card key={c.href} onPress={() => ctx.open(c.href)} label={`${c.title}. ${c.about}`}>
                <Text style={[type.h3, { color: color.ink }]}>{c.title}</Text>
                <Small>{c.about}</Small>
              </Card>
            ))}
          </View>
        </Appear>
        </View>
      ))}
    </View>
  );
};
