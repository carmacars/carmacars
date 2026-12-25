import { Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { CHOOSE_PORTAL as W, orderCards, PORTAL_ICON, portalCard, portalsFor } from '@/logic/auth/shared-auth';
import { homeTab, onlyPortal } from '@/logic/roles';
import { color, font, radius, space, textSize, type } from '@/theme';
import { Appear, Button, Card, Empty, Notice, Screen } from '@/ui/kit';
import { choosePortal, useChosenPortal } from '@/ui/auth/portal-choice';
import { InlineLink } from '@/ui/auth/parts';
import { Icon } from '@/ui/icons';
import { Pill, RAISED } from '@/ui/look';

// /choose-portal, as the website (REQ-844): one large card per portal the account holds, the one used last first, each
// with its icon, what is there and the person's role. Choosing one shows that portal's tabs in the app (src/logic/roles.ts
// tabsFor); the investor portal has no screens in the app yet, so its card opens the site's.
export default function ChoosePortal() {
  const { me, signOut, open } = useApp();
  const router = useRouter();
  const { password } = useLocalSearchParams<{ password?: string }>();
  const last = useChosenPortal(me?.user.id);
  if (!me) return <Screen><Empty title={W.title} action={<Button label="Sign in" onPress={() => router.replace('/sign-in')} />} /></Screen>;
  const list = portalsFor(me.roles);
  const known = list.some((p) => p.key === last) ? last : null;
  const cards = orderCards(list.map((p) => portalCard(p, me.roles)), known);
  const pick = async (key: string, href: string) => {
    if (key === 'investor') { open(href); return; }
    await choosePortal(me.user.id, key);
    const tab = homeTab(onlyPortal(me.roles, key));
    router.replace((tab === 'home' ? '/' : `/${tab === 'explore' ? 'cars' : tab}`) as never);
  };
  return (
    <Screen testID="choose-portal-page" grouped>
      <Stack.Screen options={{ title: W.title }} />
      <Appear>
        <View style={s.brand}><Image source={require('../../assets/icon.png')} style={s.mark} accessibilityIgnoresInvertColors /><Text style={[type.h2, { marginTop: 0 }]}>CarmaCars</Text></View>
        {password === '1' ? <Notice tone="ok" title={W.passwordSaved}>{W.passwordSavedBody}</Notice> : null}
        <Text style={[type.body, { color: color.muted, marginBottom: space.lg }]}>{W.signedInAs} <Text style={{ fontFamily: font.semi, color: color.ink }} testID="account-email">{me.user.email || me.user.phone}</Text></Text>
      </Appear>
      <View testID="choose-portal">
        {cards.map((c, i) => (
          <Appear key={c.key} delay={40 * (i + 1)}>
            <Card onPress={() => void pick(c.key, c.href)} label={`${c.label}. ${c.what}`} style={s.card}>
              <View style={[s.icon, c.key === known && { backgroundColor: color.black }]}><Svg viewBox="0 0 24 24" width={26} height={26} fill="none" stroke={c.key === known ? color.white : color.ink} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><Path d={PORTAL_ICON[c.icon]} /></Svg></View>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
                  <Text style={type.h3}>{c.label}</Text>{c.key === known ? <Pill label={W.lastUsed} /> : null}
                </View>
                <Text style={[type.small, { fontSize: textSize.sub, lineHeight: 20 }]}>{c.what}</Text>
                <Text style={[type.small, { fontFamily: font.semi, color: color.ink }]}>{c.role}</Text>
              </View>
              <Icon name="next" size={18} tint={color.muted} />
            </Card>
          </Appear>
        ))}
      </View>
      <Appear delay={40 * (cards.length + 1)}>
        {!list.length ? <Text style={[type.body, { marginBottom: space.md }]}>{W.none} <InlineLink label={W.noneLink} to="/cars" />.</Text> : null}
        {me.roles.admin ? <Text style={[type.small, { marginBottom: space.md }]}>{W.admin} <InlineLink label={W.adminLink} to="/admin/portals" />.</Text> : null}
        <Button label="Sign out" variant="ghost" onPress={() => { void signOut().then(() => router.replace('/')); }} />
      </Appear>
    </Screen>
  );
}

const s = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.lg },
  mark: { width: 44, height: 44, borderRadius: radius.md },
  card: { ...RAISED, flexDirection: 'row', alignItems: 'center', gap: space.md },
  icon: { width: 52, height: 52, borderRadius: radius.lg, backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center' }
});
