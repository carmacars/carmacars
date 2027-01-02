import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { bookAsk, CARD, cardPrice, datesAsk, typeAsk, type ChatCard, type ChatUiShown } from '@/shared';
import { color, font, radius, space, textSize } from '@/theme';
import { useCarList } from '@/ui/book/lists';
import { CarPhoto } from '@/ui/car-photo';
import { WhenField } from '@/ui/inputs';
import { Button, Chip } from '@/ui/kit';
import { RAISED } from '@/ui/look';

// REQ-1429: what the chat draws under the assistant's answer, the website's ChatCars.tsx as app parts: car cards with
// "I like it", "Not for me" and "Book this", car type buttons and the phone's date picker. A liked car is also saved.
type Post = <T>(body: Record<string, unknown>) => Promise<T>;
export interface Tastes { liked: string[]; passed: string[]; set: (slug: string, liked: boolean | null) => void }

export function useTastes(token: string | undefined, post: Post): Tastes {
  const [t, setT] = useState<{ liked: string[]; passed: string[] }>({ liked: [], passed: [] });
  const call = useCallback(async (body: Record<string, unknown>) => {
    const j = await post<{ ok?: boolean; liked?: string[]; passed?: string[] }>({ action: 'taste', token, ...body });
    if (j.ok) setT({ liked: j.liked ?? [], passed: j.passed ?? [] });
  }, [token, post]);
  useEffect(() => { if (token) void call({}).catch(() => undefined); }, [token, call]);
  const set = useCallback((slug: string, liked: boolean | null) => {
    setT((o) => ({ liked: [...o.liked.filter((s) => s !== slug), ...(liked === true ? [slug] : [])], passed: [...o.passed.filter((s) => s !== slug), ...(liked === false ? [slug] : [])] }));
    if (token) void call({ slug, liked }).catch(() => undefined);
  }, [token, call]);
  return { ...t, set };
}

export function ChatCars({ cars, tastes, onSay, disabled }: { cars: ChatCard[]; tastes: Tastes; onSay: (words: string) => void; disabled: boolean }) {
  const router = useRouter();
  const saved = useCarList('saved');
  return (
    <View style={s.cars} testID="chat-cars">
      {cars.map((c) => {
        const p = cardPrice(c), liked = tastes.liked.includes(c.slug);
        const pick = (next: boolean | null) => { tastes.set(c.slug, next); void saved.put(c.slug, next === true); };
        if (tastes.passed.includes(c.slug)) return (
          <View key={c.slug} style={[RAISED, s.body]} testID="chat-car-passed">
            <Text style={s.meta}>{c.name}. {CARD.passed}</Text>
            <Button label={CARD.undo} variant="ghost" onPress={() => tastes.set(c.slug, null)} />
          </View>);
        return (
          <View key={c.slug} style={[RAISED, s.card]} testID="chat-car">
            <CarPhoto uri={c.photo} alt={c.name} style={s.photo} />
            <View style={s.body}>
              <Text style={s.name}>{c.name}</Text>
              <Text style={s.meta}>{[c.cls, c.seats ? `${c.seats} seats` : ''].filter(Boolean).join(', ')}</Text>
              <Text style={s.meta}><Text style={s.price}>{p.price}</Text> {p.unit}</Text>
              {p.deposit ? <Text style={s.meta}>{p.deposit}</Text> : null}
              <View style={s.row}>
                <Chip label={liked ? CARD.liked : CARD.like} on={liked} onPress={() => pick(liked ? null : true)} />
                <Chip label={CARD.pass} on={false} onPress={() => pick(false)} />
              </View>
              <Button label={CARD.book} disabled={disabled} onPress={() => onSay(bookAsk(c))} style={{ marginBottom: 0 }} />
              <Button label={CARD.view} variant="ghost" onPress={() => router.push({ pathname: '/car/[slug]', params: { slug: c.slug } } as never)} style={{ marginBottom: 0 }} />
            </View>
          </View>);
      })}
    </View>
  );
}

export function ChatTypes({ types, label, onPick }: { types: string[]; label: string; onPick: (type: string) => void }) {
  return (
    <View style={{ marginTop: space.sm, gap: space.xs }} testID="chat-types">
      <Text style={s.meta}>{label}</Text>
      <View style={s.row}>{types.map((t) => <Chip key={t} label={t} on={false} onPress={() => onPick(t)} />)}</View>
    </View>
  );
}

export function ChatAsk({ ui, onSay, busy }: { ui: ChatUiShown; onSay: (words: string) => void; busy: boolean }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto' }).format(new Date());
  return (
    <View>
      {ui.types?.length ? <ChatTypes types={ui.types} label={CARD.types} onPick={(t) => onSay(typeAsk(t))} /> : null}
      {ui.ask?.includes('dates') ? (
        <View style={[RAISED, s.body, { marginTop: space.sm }]} testID="chat-dates">
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <WhenField label={CARD.from} mode="date" value={from} onChange={setFrom} min={today} testID="chat-from" />
            <WhenField label={CARD.to} mode="date" value={to} onChange={setTo} min={from || today} testID="chat-to" />
          </View>
          <Button label={CARD.dates} busy={busy} disabled={!from || !(to > from)} onPress={() => onSay(datesAsk(from, to))} style={{ marginBottom: 0 }} />
        </View>) : null}
    </View>
  );
}

const s = StyleSheet.create({
  cars: { gap: space.sm, marginTop: space.sm },
  card: { overflow: 'hidden', borderRadius: radius.lg },
  photo: { width: '100%', aspectRatio: 3 / 2 },
  body: { padding: 12, gap: 6 },
  name: { fontFamily: font.semi, fontSize: textSize.body, lineHeight: 22, color: color.ink },
  meta: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 18, color: color.groupedText },
  price: { fontFamily: font.semi, fontSize: textSize.body, color: color.ink },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }
});
