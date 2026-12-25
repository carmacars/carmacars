import { Fragment, isValidElement, useMemo, useState, type ReactNode } from 'react';
import { FadeRow } from '@/ui/fade-row';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/icons';
import { useButtonPlace } from '@/ui/screen/place';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button } from '@/ui/kit';
import type { ClientComp } from '../types';
import { CarFilterBar, useCarKeeps } from '../common/car-filter';
import { CountChip, kitVariant, Sheet } from './parts';

// Admin > To do in areas (REQ-817; web features/admin/todo/TodoAreas.tsx): a filter by urgency with counts, then one
// folding section per area. The most urgent area starts open; the rest start closed with their counts on the heading.
// The lines come from the server already drawn, so every button keeps working as on the site.
type When = 1 | 2 | 3;
interface AreaSection { area: string; label: string; counts: Record<When, number>; summary: string; open: boolean; lines: Array<{ key: string; when: When; cars?: string[]; node: ReactNode }> }
const WHEN_LABEL: Array<['all' | When, string]> = [['all', 'All'], [1, 'Now'], [2, 'Today'], [3, 'When you can']];
const drawn = (n: unknown): ReactNode => (isValidElement(n) || typeof n === 'string' || typeof n === 'number' || Array.isArray(n) ? (n as ReactNode) : null);

export const TodoAreas: ClientComp<{ sections: AreaSection[] }> = ({ p, ctx, kids }) => {
  // REQ-1356: with cars chosen, a line stays when one of its cars passes; the counts follow
  const refs = useMemo(() => (p.sections ?? []).flatMap((s) => s.lines.flatMap((l) => l.cars ?? [])), [p.sections]);
  const keeps = useCarKeeps(ctx.path, refs);
  const sections = useMemo(() => { let n = 0; return (p.sections ?? []).map((s) => {
    const lines = s.lines.filter((l) => { const from = n, cars = l.cars ?? []; n += cars.length; return cars.length ? cars.some((_, i) => keeps(from + i)) : keeps(-1); });
    const count = (w: When) => lines.filter((l) => l.when === w).length;
    return lines.length === s.lines.length ? s : { ...s, lines, counts: { 1: count(1), 2: count(2), 3: count(3) } };
  }); }, [p.sections, keeps]);
  const [when, setWhen] = useState<'all' | When>('all');
  // REQ-1039 tap test: a lane's head always opens or closes it (filtered by urgency it did nothing)
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const total = (w: 'all' | When) => sections.reduce((n, s) => n + (w === 'all' ? s.lines.length : (s.counts[w] ?? 0)), 0);
  const shown = sections.map((s) => ({ ...s, lines: s.lines.filter((l) => when === 'all' || l.when === when) })).filter((s) => s.lines.length > 0);
  return (
    <View style={{ gap: space.md }} testID="todo-areas">
      <CarFilterBar p={{ refs }} ctx={ctx} kids={kids} />
      <FadeRow contentContainerStyle={st.filter} accessibilityRole="radiogroup" accessibilityLabel="Show by urgency" testID="todo-filter">
        {WHEN_LABEL.map(([w, l]) => <CountChip key={String(w)} label={l} n={total(w)} on={when === w} disabled={w !== 'all' && total(w) === 0} onPress={() => setWhen(w)} />)}
      </FadeRow>
      {shown.map((s) => {
        const isOpen = open[s.area] ?? (s.open || when !== 'all');
        return (
          <View key={s.area} style={st.area} testID={`todo-area-${s.area}`}>
            <Pressable onPress={() => setOpen((x) => ({ ...x, [s.area]: !isOpen }))} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
              accessibilityLabel={`${s.label}, ${s.lines.length}. ${s.summary}`} style={[st.head, isOpen && st.headOpen]}>
              <View style={{ flex: 1, flexShrink: 1 }}>
                <Text style={[type.body, { fontFamily: font.displayHeavy, color: color.ink }]}>{s.label}</Text>
                <Text style={type.small}>{s.summary}</Text>
              </View>
              <Text style={[type.body, { color: s.counts[1] ? color.red : color.groupedText, fontVariant: ['tabular-nums'] }]}>{s.lines.length}</Text>
              <View style={{ transform: [{ rotate: isOpen ? '90deg' : '0deg' }] }}><Icon name="next" size={16} tint={color.groupedMark} /></View>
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
