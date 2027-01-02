import { isValidElement, useMemo, useState, type ReactNode } from 'react';
import { FadeRow } from '@/ui/fade-row';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from '@/ui/icons';
import { IconTile, RAISED } from '@/ui/look';
import { LineCtx } from '../phone/work';
import { rowLook, useButtonPlace } from '@/ui/screen/place';
import { color, font, space, textSize } from '@/theme';
import { Appear, Button } from '@/ui/kit';
import type { ClientComp } from '../types';
import { CarFilterBar, useCarKeeps } from '../common/car-filter';
import { AREA_SHOWS, linesShown, summaryOf } from '../../../../../../web/src/features/admin/todo/shows.ts';
import { CountChip, kitVariant, Sheet } from './parts';

// Admin > To do in areas (REQ-817; web features/admin/todo/TodoAreas.tsx): a filter by urgency with counts, then one
// folding section per area. The most urgent area starts open; the rest start closed with their counts on the heading.
// The lines come from the server already drawn, so every button keeps working as on the site.
type When = 1 | 2 | 3;
interface AreaSection { area: string; label: string; counts: Record<When, number>; summary: string; open: boolean; shows?: number; lines: Array<{ key: string; when: When; cars?: string[]; node: ReactNode }> }
const WHEN_LABEL: Array<['all' | When, string]> = [['all', 'All'], [1, 'Now'], [2, 'Today'], [3, 'When you can']];
const AREA_ICON: Record<string, IconName> = { bookings: 'calendar', chats: 'chat', money: 'money', cars: 'car', staff: 'users', site: 'shield', other: 'list' };
const drawn = (n: unknown): ReactNode => (isValidElement(n) || typeof n === 'string' || typeof n === 'number' || Array.isArray(n) ? (n as ReactNode) : null);

/** The reason a drawn line gives (PhoneLine's row), looked up through what draws it. */
function whyOf(n: unknown): string | null {
  if (!isValidElement(n)) return null;
  const nodes = (n.props as { nodes?: Array<{ p?: { row?: { note?: string | null } } }> }).nodes;
  return nodes?.[0]?.p?.row?.note ?? null;
}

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
  const [all, setAll] = useState<Record<string, boolean>>({});
  const total = (w: 'all' | When) => sections.reduce((n, s) => n + (w === 'all' ? s.lines.length : (s.counts[w] ?? 0)), 0);
  const shown = sections.map((s) => ({ ...s, lines: s.lines.filter((l) => when === 'all' || l.when === when) })).filter((s) => s.lines.length > 0);
  // the first thing a person waits for is shown large, above its area; a reason said on the row above is not said again
  const first = when === 'all' ? shown[0]?.lines[0] : undefined;
  const lead = first?.when === 1 ? first : undefined;
  return (
    <View style={{ gap: 12 }} testID="todo-areas">
      <CarFilterBar p={{ refs }} ctx={ctx} kids={kids} />
      <FadeRow contentContainerStyle={st.filter} accessibilityRole="radiogroup" accessibilityLabel="Show by urgency" testID="todo-filter">
        {WHEN_LABEL.map(([w, l]) => <CountChip key={String(w)} label={l} n={total(w)} on={when === w} disabled={w !== 'all' && total(w) === 0} onPress={() => setWhen(w)} />)}
      </FadeRow>
      {lead ? <LineCtx.Provider value={{ lead: true }}>{drawn(lead.node)}</LineCtx.Provider> : null}
      {shown.map((s) => {
        const isOpen = open[s.area] ?? (s.open || when !== 'all');
        const lines = s.lines.filter((l) => l !== lead);
        if (!lines.length) return null;
        const some = linesShown(lines, s.shows ?? AREA_SHOWS, !!all[s.area]);
        return (
          <View key={s.area} style={[RAISED, { paddingHorizontal: 14 }]} testID={`todo-area-${s.area}`}>
            <Pressable onPress={() => setOpen((x) => ({ ...x, [s.area]: !isOpen }))} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
              accessibilityLabel={`${s.label}, ${s.lines.length}. ${summaryOf(s.lines)}`} style={({ pressed }) => [st.head, pressed && { opacity: 0.6 }]}>
              <IconTile icon={AREA_ICON[s.area] ?? 'list'} size={36} tint={s.counts[1] ? color.red : undefined} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.name}>{s.label}</Text>
                <Text style={st.sum}>{summaryOf(s.lines)}</Text>
              </View>
              <Text style={[st.n, s.counts[1] ? { color: color.red } : null]}>{s.lines.length}</Text>
              <View style={{ transform: [{ rotate: isOpen ? '180deg' : '0deg' }] }}><Icon name="down" size={16} tint={color.groupedMark} /></View>
            </Pressable>
            {isOpen ? <Appear>{some.map((l, i) => <View key={l.key} style={st.hair}><LineCtx.Provider value={{ hideNote: i > 0 && whyOf(l.node) === whyOf(lines[i - 1]!.node) }}>{drawn(l.node)}</LineCtx.Provider></View>)}
              {some.length < lines.length ? <View style={st.hair}><Button label={`Show ${lines.length - some.length} more`} variant="text" flat onPress={() => setAll((x) => ({ ...x, [s.area]: true }))} testID={`todo-more-${s.area}`} /></View> : null}</Appear> : null}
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
      {place === 'row' || place === 'hero' ? <Button label={label} {...rowLook(place, variant === 'primary')} size="sm" flat onPress={() => setOpen(true)} hint="Opens a pop-up" testID={testId} /> : place === 'card' ? <Button label={label} variant="text" flat onPress={() => setOpen(true)} hint="Opens a pop-up" testID={testId} />
        : <Button label={label} variant={kitVariant(variant)} flat={!!place} onPress={() => setOpen(true)} hint="Opens a pop-up" testID={testId} />}
      <Sheet open={open} onClose={() => setOpen(false)} title={title} testID={testId ? `${testId}-dialog` : undefined}>{children}</Sheet>
    </>
  );
}

export const Pop: ClientComp<{ label: string; title: string; variant?: 'primary' | 'ghost'; testId?: string }> = ({ p, kids }) =>
  <PopBox label={p.label} title={p.title} variant={p.variant} testId={p.testId}>{kids}</PopBox>;

const st = StyleSheet.create({
  filter: { flexDirection: 'row', gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
  name: { fontFamily: font.display, fontSize: textSize.lead, lineHeight: 22, color: color.ink }, sum: { fontFamily: font.text, fontSize: textSize.sm, lineHeight: 19, color: color.groupedText },
  n: { fontFamily: font.display, fontSize: textSize.d4, lineHeight: 22, color: color.ink, fontVariant: ['tabular-nums'] },
  hair: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.fillLine }
});
