import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { color, radius, space, type, TOUCH } from '@/theme';
import type { ClientComp } from '../types';
import { floating } from '@/ui/screen/overlay';
import { FdIcon } from './parts';
import { activeTab, fieldTabs } from './model';

// The field portal's tabs (web/src/features/field-portal/FieldTabs.tsx): Today, Camera, My shifts, My pay, Training, plus Sales
// for a person who opted in to sales; Today carries the count of what is left to do. Fixed at the thumb, as on the website,
// above the app's own tabs; a spacer keeps the end of the page clear of it.
const Bar: ClientComp<{ salesOptIn: boolean; todo?: number }> = ({ p: { salesOptIn, todo = 0 }, ctx }) => {
  const on = activeTab(ctx.path.split('?')[0]!);
  return (
    <View style={s.row} accessibilityRole="tablist" accessibilityLabel="Field work" testID="field-tabs">
      {fieldTabs({ salesOptIn }).map((t) => {
        const here = on === t.icon;
        return (
          <Pressable key={t.href} accessibilityRole="tab" accessibilityState={{ selected: here }} accessibilityLabel={t.icon === 'today' && todo > 0 ? `${t.label}, ${todo} to do` : t.label}
            testID={`tab-${t.icon}`} onPress={() => { if (here) return; void Haptics.selectionAsync(); ctx.open(t.href); }}
            style={({ pressed }) => [s.tab, here && s.on, pressed && !here && { backgroundColor: color.field }]}>
            <View>
              <FdIcon name={t.icon} tint={here ? color.red : color.muted} />
              {t.icon === 'today' && todo > 0 ? <View style={s.dot}><Text style={s.dotN} numberOfLines={1}>{todo}</Text></View> : null}
            </View>
            <Text style={[s.label, here && { color: color.ink }]} numberOfLines={1}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
};

const FloatBar = floating(Bar);
// REQ-1132: the app's own tab bar carries these tabs (logic/roles.ts staffTabs), so the page's bar is not drawn a second time
export const FieldTabs: ClientComp<{ salesOptIn: boolean; todo?: number }> = () => null;

const s = StyleSheet.create({
  row: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, backgroundColor: color.white },
  spacer: { height: TOUCH + space.md },
  tab: { flex: 1, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: space.xs, borderTopWidth: 2, borderTopColor: 'transparent' },
  on: { borderTopColor: color.red },
  label: { ...type.small, color: color.muted, flexShrink: 1 },
  dot: { position: 'absolute', top: -6, right: -12, minWidth: 18, height: 18, borderRadius: radius.pill, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  dotN: { color: color.white, fontSize: 11, fontWeight: '700' }
});
