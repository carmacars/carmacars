import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { color, radius, space, type } from '@/theme';
import { Button, Small } from '@/ui/kit';
import { Section } from '@/ui/account/parts';
import { missingAction, missingSummary, type ProfileMissing } from '../../../../../web/src/features/portal/profile-missing.ts';

// REQ-1106: what is missing from the profile, a bar and one action each (web: features/portal/ProfileChecklist.tsx, same words).
export function ProfileChecklistCard({ m }: { m: ProfileMissing }) {
  const router = useRouter();
  const s = missingSummary(m);
  return (
    <Section title={m.complete ? 'Profile complete' : 'Finish your profile'} testID="profile-missing">
      <Small style={{ marginBottom: space.sm }} testID="profile-missing-line">{s.line}</Small>
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: s.total, now: s.done }} style={{ height: 8, borderRadius: 4, backgroundColor: color.track, overflow: 'hidden', marginBottom: space.md }}>
        <View style={{ width: `${s.percent}%`, height: 8, backgroundColor: color.red }} />
      </View>
      <View style={{ gap: space.sm }}>
        {m.items.map((i) => {
          const a = missingAction(i, m.requests);
          const verify = a.href && !a.href.startsWith('#') ? a.href.replace('/account/bookings/', '/trip/') : null;
          return (
            <View key={i.key} testID={`profile-missing-${i.key}`} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
              <View style={{ width: 24, height: 24, borderRadius: radius.pill, borderWidth: 2, borderColor: i.done ? color.black : color.quiet, backgroundColor: i.done ? color.black : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {i.done ? <Text style={[type.small, { color: color.white }]}>✓</Text> : null}
              </View>
              <View style={{ flex: 1, minWidth: 140 }}>
                <Text style={[type.body, { color: i.done ? color.muted : color.ink }]}>{i.label}</Text>
                {i.done || verify ? null : <Small>{a.href ? 'Add it in Contact details below' : a.text}</Small>}
              </View>
              {!i.done && verify ? <Button label={a.text} size="sm" variant="ghost" flat onPress={() => router.push(verify as never)} /> : null}
            </View>
          );
        })}
      </View>
    </Section>
  );
}
