import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Redirect, Stack, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { MYREQ, WIZ } from '@/logic/book/web';
import { shortDate } from '@/logic/book/dates';
import { color, font, space, type } from '@/theme';
import { Appear, Button, Screen } from '@/ui/kit';
import { readDraft, type StoredRequest } from '@/ui/book/draft';

// /my-request: what was started on this device (my-request-copy.ts). Signed in, the trips hold it (the website sends a
// signed-in person to their account). Signed out, the request form kept on this phone, ready to carry on.
export default function MyRequest() {
  const { api, session } = useApp();
  const router = useRouter();
  const [draft, setDraft] = useState<StoredRequest | null | undefined>(undefined);
  useEffect(() => { void readDraft().then((d) => setDraft(d && d.data.car ? d : null)); }, []);
  const fleet = useLoad(draft ? 'book.fleet' : null, () => api.call('book.fleet'));
  if (session) return <Redirect href={'/trips' as never} />;
  const d = draft?.data;
  const car = d ? fleet.data?.cars.find((c) => c.slug === d.car) : null;
  const name = car ? [car.year, car.make, car.model].filter(Boolean).join(' ') : MYREQ.aRequest;
  return (
    <Screen testID="my-request">
      <Stack.Screen options={{ title: MYREQ.crumb }} />
      <Appear>
        <Text accessibilityRole="header" style={type.d1}>{d ? MYREQ.notSent : MYREQ.emptyH1}</Text>
        <Text style={[type.lead, { marginTop: space.sm, marginBottom: space.lg }]}>{d ? WIZ.keptBody : MYREQ.emptyLead}</Text>
      </Appear>
      {d ? (
        <View style={{ gap: space.sm, marginBottom: space.lg }}>
          <Text style={[type.body, { color: color.ink }]}><Text style={{ fontFamily: font.semi }}>{name}</Text>{d.from ? `, ${shortDate(d.from).split(', ')[1]} to ${shortDate(d.to).split(', ')[1]}` : ''}.</Text>
          <Button label={MYREQ.carryOn} onPress={() => router.push({ pathname: '/book/[slug]', params: { slug: d.car } } as never)} testID="my-request-continue" />
        </View>) : null}
      <View style={{ gap: space.sm }}>
        <Button label={MYREQ.find} variant={d ? 'outline' : 'primary'} onPress={() => router.push('/cars' as never)} />
        <Button label={MYREQ.signIn} variant="outline" onPress={() => router.push('/sign-in' as never)} />
      </View>
    </Screen>
  );
}
