import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { FLEET as W, pick, type CardCar } from '@/logic/book/web';
import { space, type } from '@/theme';
import { Busy, Button, Failed, Screen } from '@/ui/kit';
import { CarCard } from '@/ui/book/CarCard';
import { Nothing, SectionHead } from '@/ui/look';
import { Columns } from '@/ui/layout';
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
  const empty = (text: string, icon: 'heart' | 'clock', action = false) => (
    <View testID="list-empty" style={{ marginBottom: space.md }}><Nothing icon={icon} title={icon === 'heart' ? 'No saved cars yet' : text} body={icon === 'heart' ? text : undefined}
      action={action ? <Button label={W.seeFleet} onPress={() => router.push('/cars' as never)} style={{ marginTop: 6, minWidth: 200 }} /> : undefined} /></View>
  );
  const grid = (list: CardCar[], id: string) => <Columns gap={0}>{list.map((c, i) => <CarCard key={c.slug} c={c} index={i} onOpen={() => openCar(c.slug)} testID={`${id}-${c.slug}`} />)}</Columns>;
  return (
    <Screen onRefresh={fleet.reload} refreshing={fleet.loading} grouped testID="saved-cars">
      <Stack.Screen options={{ title: W.savedH1 }} />
      {s.length ? grid(s, 'saved') : empty(W.savedEmpty, 'heart', true)}
      {s.length ? <Button label={W.clearSaved} variant="ghost" onPress={() => void saved.clear()} testID="saved-clear" /> : null}
      <SectionHead title={W.recent} count={r.length || null} />
      {r.length ? grid(r, 'recent') : empty(W.recentEmpty, 'clock')}
      <Text style={[type.small, { textAlign: 'center', marginTop: space.md }]}>{W.savedLead}</Text>
    </Screen>
  );
}
