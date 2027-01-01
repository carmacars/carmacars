import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { fromLine, TYPE, type TypePrice } from '@/logic/book/web';
import { color, radius, space, type } from '@/theme';
import { FadeRow } from '@/ui/fade-row';

/** REQ-1515: "Pick a type. We pick the car.": the types as one row that slides (the Cars and Home tabs). A type with no car says so. */
export function TypeRow({ dates, tint }: { dates?: { from: string; to: string; tf: string; tt: string } | null; tint: string }) {
  const { api } = useApp();
  const router = useRouter();
  const types = useLoad<TypePrice[]>('book.types', () => api.call('book.types', { body: {} as never }));
  const all = types.data ?? [];
  if (!all.some((t) => t.state !== 'none')) return null;
  const rows = [...all].sort((a, b) => Number(a.state === 'none') - Number(b.state === 'none'));
  return (
    <View style={{ marginTop: space.md }}>
      <Text accessibilityRole="header" style={[type.h3, { paddingHorizontal: space.lg, marginBottom: space.sm }]}>{TYPE.h}</Text>
      <FadeRow tint={tint} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg, paddingBottom: 4 }}>
        {rows.map((t) => {
          const none = t.state === 'none';
          return (
            <Pressable key={t.code} testID={`type-${t.code}`} disabled={none} accessibilityRole="button" accessibilityState={{ disabled: none }} accessibilityLabel={`${t.label}, ${fromLine(t)}`}
              onPress={() => router.push({ pathname: '/book', params: { type: t.code, ...(dates ?? {}) } } as never)}
              style={({ pressed }) => [{ minHeight: 56, justifyContent: 'center', paddingHorizontal: 16, borderRadius: radius.lg, borderWidth: 1, borderStyle: none ? 'dashed' : 'solid', borderColor: color.fillLine, backgroundColor: pressed ? color.field : color.white }]}>
              <Text style={[type.label, { color: none ? color.muted : color.ink }]}>{t.label}</Text>
              <Text style={type.small}>{fromLine(t)}</Text>
            </Pressable>);
        })}
      </FadeRow>
    </View>
  );
}
