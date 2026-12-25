import { View } from 'react-native';
import type { SNode } from '../../../../../shared.ts';
import { useWindow } from '@/ui/layout';
import { registerClient, type ClientProps } from '../../../registry';
import { Nodes } from '../../../render';

// REQ-1323: the parts of a work page in the order a phone shows them (web/src/features/phone/Work.tsx: PhoneOrder and its
// PhoneSlots, which may stand in the site's own columns). A wide screen shows the `side` ones beside the rest.
const W = 'features/phone/Work.tsx';
type Slot = { at: number; side: boolean; kids: SNode[] };
/** A part with nothing to show takes no room. */
const blank = (n: SNode): boolean => (n.t === 'text' ? !n.v.trim() : n.t === 'c' && n.c === `${W}#PhoneWork` ? !(n.p.rows as unknown[] | undefined)?.length && !n.p.empty : n.t === 'el' && !n.kids.length && n.tag !== 'img' && n.tag !== 'input');
const find = (ns: SNode[] | undefined): Slot[] => (ns ?? []).flatMap((n) => (n.t === 'text' ? [] : n.t === 'c' && n.c === `${W}#PhoneSlot`
  ? [{ at: Number(n.p.at) || 0, side: n.p.side === true, kids: (n.kids ?? []).filter((k) => !blank(k)) }] : find(n.kids)));

function PhoneOrder({ kids }: ClientProps) {
  const { width } = useWindow();
  const slots = find(kids).filter((x) => x.kids.length).map((x, i) => [x, i] as const).sort(([a, i], [b, j]) => a.at - b.at || i - j).map(([x]) => x);
  const col = (list: Slot[]) => list.map((x, i) => <View key={`${x.at}-${i}`} style={{ gap: 12 }}>{x.kids.map((k, j) => <Nodes key={j} nodes={[k]} />)}</View>);
  const side = width >= 900 ? slots.filter((x) => x.side) : [];
  if (!side.length) return <View style={{ gap: 14 }}>{col(slots)}</View>;
  return (
    <View style={{ gap: 14 }}>
      {col(slots.filter((x) => x.at <= 1))}
      <View style={{ flexDirection: 'row', gap: 20, alignItems: 'flex-start' }}>
        <View style={{ flex: 3, minWidth: 0, gap: 14 }}>{col(slots.filter((x) => x.at > 1 && !x.side))}</View>
        <View style={{ flex: 2, minWidth: 0, gap: 14 }}>{col(side.filter((x) => x.at > 1))}</View>
      </View>
    </View>
  );
}
registerClient(`${W}#PhoneOrder`, PhoneOrder);
