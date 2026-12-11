import { Text } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { INVESTORS_PAGE } from '@/logic/investor';
import { space, type } from '@/theme';
import { Appear, Button, Card, P, Screen, Small } from '@/ui/kit';

// /investors (app/investors/page.tsx): investor sign in only. Nothing about investing is published.
export default function Investors() {
  const { me, config } = useApp();
  const router = useRouter();
  return (
    <Screen testID="investors">
      <Stack.Screen options={{ title: INVESTORS_PAGE.side }} />
      <Appear>
        <Card>
          <Small>{INVESTORS_PAGE.sideText(config?.brand)}</Small>
          <Text accessibilityRole="header" style={[type.h1, { marginVertical: space.sm }]}>{INVESTORS_PAGE.title}</Text>
          <P>{INVESTORS_PAGE.lead(config?.brand)}</P>
          {me?.roles.investor ? <Button label={INVESTORS_PAGE.side} onPress={() => router.replace('/investor' as never)} testID="investors-open" />
            : <Button label={INVESTORS_PAGE.side} onPress={() => router.push('/sign-in' as never)} testID="investors-sign-in" />}
        </Card>
      </Appear>
    </Screen>
  );
}
