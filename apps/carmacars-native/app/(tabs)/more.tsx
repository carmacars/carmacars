import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { color, font, space, type } from '@/theme';
import { Screen } from '@/ui/kit';
import { ChatButton, SiteFooter } from '@/ui/site';

// More: every public page of the website's menu and footer, each a native screen (REQ-844).
const GROUPS: Array<[string, Array<[string, string]>]> = [
  ['Renting', [['How it works', '/how-it-works'], ['Requirements and coverage', '/requirements'], ['Delivery', '/delivery'], ['Airports', '/airport-car-rental'], ['Deals', '/deals'], ['FAQ', '/faq']]],
  ['CarmaCars', [['Contact us', '/contact'], ['About', '/about'], ['List your car', '/list-your-car'], ['Careers', '/careers'], ['Guides', '/guides']]],
  ['Policies', [['Terms of use', '/terms'], ['Privacy policy', '/privacy'], ['Cancellation policy', '/cancellation-policy']]]
];

export default function More() {
  const { open } = useApp();
  const router = useRouter();
  return (
    <>
    <Screen padded={false} testID="more">
      <View style={{ padding: space.lg }}>
      {GROUPS.map(([title, items]) => (
        <View key={title} style={{ marginBottom: space.lg }}>
          <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>{title}</Text>
          {items.map(([label, path]) => (
            <Pressable key={path} accessibilityRole="link" onPress={() => open(path)} style={({ pressed }) => [s.row, pressed && { backgroundColor: color.field }]} testID={`more-${path.slice(1)}`}>
              <Text style={[type.body, { color: color.ink, fontFamily: font.semi, flex: 1 }]}>{label}</Text>
              <Text style={{ color: color.red, fontSize: 20 }} accessibilityElementsHidden>›</Text>
            </Pressable>
          ))}
        </View>
      ))}
      <Pressable accessibilityRole="link" onPress={() => router.push('/profile' as never)} style={s.row}><Text style={[type.body, { color: color.ink, fontFamily: font.semi, flex: 1 }]}>Account and settings</Text><Text style={{ color: color.red, fontSize: 20 }}>›</Text></Pressable>
      </View>
      <SiteFooter />
    </Screen>
    <ChatButton />
    </>
  );
}
const s = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line } });
