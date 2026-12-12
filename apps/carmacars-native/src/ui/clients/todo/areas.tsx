import { Fragment, isValidElement, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/icons';
import { useButtonPlace } from '@/ui/screen/place';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button } from '@/ui/kit';
import type { ClientComp } from '../types';
import { CountChip, kitVariant, Sheet } from './parts';

// Admin > To do in areas (REQ-817; web features/admin/todo/TodoAreas.tsx): a filter by urgency with counts, then one
// folding section per area. The most urgent area starts open; the rest start closed with their counts on the heading.
// The lines come from the server already drawn, so every button keeps working as on the site.
type When = 1 | 2 | 3;
interface AreaSection { area: string; label: string; counts: Record<When, number>; summary: string; open: boolean; lines: Array<{ key: string; when: When; node: ReactNode }> }
const WHEN_LABEL: Array<['all' | When, string]> = [['all', 'All'], [1, 'Now'], [2, 'Today'], [3, 'When you can']];
const drawn = (n: unknown): ReactNode => (isValidElement(n) || typeof n === 'string' || typeof n === 'number' || Array.isArray(n) ? (n as ReactNode) : null);

export const TodoAreas: ClientComp<{ sections: AreaSection[] }> = ({ p }) => {
  const sections = p.sections ?? [];
  const [when, setWhen] = useState<'all' | When>('all');
  const [open, setOpen] = useState<Record<string, boolean>>(() => Object.fromEntries(sections.filter((s) => s.open).map((s) => [s.area, true])));
  const total = (w: 'all' | When) => sections.reduce((n, s) => n + (w === 'all' ? s.lines.length : (s.counts[w] ?? 0)), 0);
  const shown = sections.map((s) => ({ ...s, lines: s.lines.filter((l) => when === 'all' || l.when === when) })).filter((s) => s.lines.length > 0);
  return (
    <View style={{ gap: space.md }} testID="todo-areas">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.filter} accessibilityRole="radiogroup" accessibilityLabel="Show by urgency" testID="todo-filter">
        {WHEN_LABEL.map(([w, l]) => <CountChip key={String(w)} label={l} n={total(w)} on={when === w} disabled={w !== 'all' && total(w) === 0} onPress={() => setWhen(w)} testID={`todo-filter-${w}`} />)}
      </ScrollView>
      {shown.map((s) => {
        const isOpen = !!open[s.area] || when !== 'all';
        return (
          <View key={s.area} style={st.area} testID={`todo-area-${s.area}`}>
            <Pressable onPress={() => { if (when === 'all') setOpen((x) => ({ ...x, [s.area]: !x[s.area] })); }} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
              accessibilityLabel={`${s.label}, ${s.lines.length}. ${s.summary}`} style={[st.head, isOpen && st.headOpen]}>
              <View style={{ flex: 1, flexShrink: 1 }}>
                <Text style={[type.body, { fontFamily: font.displayHeavy, color: color.ink }]}>{s.label}</Text>
                <Text style={type.small}>{s.summary}</Text>
              </View>
              <Text style={[type.body, { color: s.counts[1] ? color.red : '#6E6E73', fontVariant: ['tabular-nums'] }]}>{s.lines.length}</Text>
              <View style={{ transform: [{ rotate: isOpen ? '90deg' : '0deg' }] }}><Icon name="next" size={16} tint="#C4C4C7" /></View>
            </Pressable>
            {isOpen ? <Appear>{s.lines.map((l) => <Fragment key={l.key}>{drawn(l.node)}</Fragment>)}</Appear> : null}
          </View>
        );
      })}
    </View>
  );
};

/** A button and its pop-up, for content that is a form of its own (web features/admin/todo/Pop.tsx). */
export function PopBox({ label, title, children, variant = 'primary', testId }: { label: string; title: string; children: ReactNode; variant?: 'primary' | 'ghost'; testId?: string }) {
  const [open, setOpen] = useState(false);
  const place = useButtonPlace();
  return (
    <>
      {place === 'card' ? <Button label={label} variant="text" flat onPress={() => setOpen(true)} hint="Opens a pop-up" testID={testId} />
        : <Button label={label} variant={kitVariant(variant)} flat={!!place} onPress={() => setOpen(true)} hint="Opens a pop-up" testID={testId} />}
      <Sheet open={open} onClose={() => setOpen(false)} title={title} testID={testId ? `${testId}-dialog` : undefined}>{children}</Sheet>
    </>
  );
}

export const Pop: ClientComp<{ label: string; title: string; variant?: 'primary' | 'ghost'; testId?: string }> = ({ p, kids }) =>
  <PopBox label={p.label} title={p.title} variant={p.variant} testId={p.testId}>{kids}</PopBox>;

const st = StyleSheet.create({
  // one row of chips that scrolls; each area a white group with hairline rows (REQ-998 design pass)
  filter: { flexDirection: 'row', gap: space.sm },
  area: { borderRadius: 12, backgroundColor: color.field, paddingHorizontal: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: TOUCH, paddingVertical: space.md },
  headOpen: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  count: { minWidth: 32, paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: color.track, alignItems: 'center' }
});
