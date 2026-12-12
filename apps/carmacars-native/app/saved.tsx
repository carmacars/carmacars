import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { FLEET as W, pick, type CardCar } from '@/logic/book/web';
import { color, font, space, type } from '@/theme';
import { Busy, Button, Failed, Screen } from '@/ui/kit';
import { CarCard } from '@/ui/book/CarCard';
import { useCarList } from '@/ui/book/lists';

// Saved cars (/saved, REQ-658): the cars saved and the cars opened, kept on this phone only, drawn from the fleet with
// the website's card and words (fleet-copy.ts).
export default function Saved() {
  const { api } = useApp();
  const router = useRouter();
  const fleet = useLoad('book.fleet', () => api.call('book.fleet'));
  const saved = useCarList('saved');
  const recent = useCarList('recent');
  if (fleet.loading && !fleet.data) return <Busy label="Loading your cars" shape="cards" rows={2} />;
  if (!fleet.data) return <Failed message={fleet.error ?? 'Your saved cars could not be loaded.'} onRetry={fleet.reload} />;
  const cars = fleet.data.cars;
  const s = pick(cars, saved.list);
  const r = pick(cars, recent.list).filter((c) => !saved.list.includes(c.slug));
  const openCar = (slug: string) => router.push({ pathname: '/car/[slug]', params: { slug } } as never);
  const empty = (text: string) => (
    <Text style={[type.body, { color: color.muted, paddingVertical: space.sm }]} testID="list-empty">{text} <Text style={{ color: color.red, fontFamily: font.semi, textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => router.push('/cars' as never)}>{W.seeFleet}</Text></Text>
  );
  const grid = (list: CardCar[], id: string) => list.map((c, i) => <CarCard key={c.slug} c={c} index={i} onOpen={() => openCar(c.slug)} testID={`${id}-${c.slug}`} />);
  return (
    <Screen onRefresh={fleet.reload} refreshing={fleet.loading} testID="saved-cars">
      <Stack.Screen options={{ title: W.savedH1 }} />
      <Text accessibilityRole="header" style={type.d1}>{W.savedH1}</Text>
      <Text style={[type.lead, { marginBottom: space.lg }]}>{W.savedLead}</Text>
      <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>{W.savedH1}</Text>
      {s.length ? grid(s, 'saved') : empty(W.savedEmpty)}
      {s.length ? <Button label={W.clearSaved} variant="ghost" onPress={() => void saved.clear()} testID="saved-clear" /> : null}
      <Text accessibilityRole="header" style={[type.h2, { marginTop: space.xl, marginBottom: space.sm, color: color.ink }]}>{W.recent}</Text>
      {r.length ? grid(r, 'recent') : empty(W.recentEmpty)}
    </Screen>
  );
}
