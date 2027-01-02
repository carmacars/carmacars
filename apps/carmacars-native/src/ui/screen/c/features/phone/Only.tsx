import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SNode } from '../../../../../shared.ts';
import { color, font, textSize } from '@/theme';
import { Icon, type IconName } from '@/ui/icons';
import { IconTile, RAISED } from '@/ui/look';
import { useAnchor } from '../../../anchors';
import { classes, registerClient, textOf, type ClientProps } from '../../../registry';
import { Nodes } from '../../../render';

// REQ-1323: web/src/features/phone/Only.tsx in the app. A long page (a booking had thirty white cards, one under the other)
// shows its cards as rows in one group, each with an icon and its name; a tap opens the card in place.
const W = 'features/phone/Only.tsx';
const WORDS: Array<[RegExp, IconName]> = [[/accident|claim|damage|incident/i, 'alert'], [/agreement|document|licen|upload|letter|statement|signature|version|request/i, 'file'], [/countdown|schedule|period|billing/i, 'calendar'], [/deposit|protect|coverage|insur/i, 'shield'],
  [/price|payment|money|charge|fee|refund|bill|invoice|partner pay|deduct/i, 'wallet'], [/where the car|location|map/i, 'pin'], [/car\b|cars\b|vehicle/i, 'car'], [/handover|pickup|pick-up|check-in|check-out|return|key/i, 'key'], [/add-on|winter|equipment/i, 'plus'],
  [/message|email|chat|conversation/i, 'chat'], [/history|activity|log/i, 'clock'], [/task|to do|step/i, 'check'], [/owner|renter|driver|contact|who|partner/i, 'user'], [/photo|picture/i, 'camera'], [/review/i, 'star'], [/toll|ticket/i, 'tag'], [/edit|change/i, 'gear']];
export const wordIcon = (title: string): IconName => WORDS.find(([re]) => re.test(title))?.[1] ?? 'list';

type El = Extract<SNode, { t: 'el' }>;
type Item = { title: string; hint: string | null; open: boolean; body: SNode[]; ids: string[]; node: El };
const isEl = (n: SNode): n is El => n.t === 'el';
const words = (n: SNode) => n.t !== 'text' || !!n.v.trim();
const idsIn = (ns: SNode[]): string[] => ns.flatMap((n) => (n.t === 'text' ? [] : [...(n.t === 'el' && typeof n.a?.id === 'string' && n.a.id ? [n.a.id] : []), ...idsIn(n.kids ?? [])]));
/** A card with a title, or a <details>, as one row and what is inside it; null for anything else. */
function foldOf(n: El): Item | null {
  const c = classes(n), kids = n.kids.filter(words);
  if (n.tag === 'details') {
    const sum = kids.find((k) => isEl(k) && k.tag === 'summary');
    const [title, hint] = splitTitle(textOf(sum ? [sum] : []));
    return title ? { title, hint, open: !!n.a?.open, body: kids.filter((k) => k !== sum), ids: idsIn([n]), node: n } : null;
  }
  if (!c.includes('adm-card') && !c.includes('pt-card')) return null;
  const head = kids.find((k): k is El => isEl(k) && classes(k).includes('pt-card__head'));
  const h = head?.kids.find((k): k is El => isEl(k) && /^h[1-6]$/.test(k.tag));
  if (!head || !h) return null;
  const aside = head.kids.filter((k) => k !== h && words(k));
  const say = aside.length && aside.every((k) => isEl(k) && k.tag === 'span') ? textOf(aside) : '';
  const [title, hint] = splitTitle(textOf(h.kids));
  return { title, hint: say && say.length <= 60 ? say : hint, open: false, body: [...kids.filter((k) => k !== head), ...(say && say.length <= 60 ? [] : aside)], ids: idsIn([n]), node: n };
}
/** "Price lines (the Money tab has the payments)": the name, then the rest as a quiet line. */
function splitTitle(t: string): [string, string | null] {
  const m = /^(.*?)\s*(?:\((.+)\)|: (.+))$/.exec(t);
  return m && m[1] ? [m[1], m[2] ?? m[3] ?? null] : [t, null];
}
const PLAIN = new Set(['adm-cols', 'adm-cols--2', 'stack', 'adm-stack']);
/** The page's parts in order: wrappers that only lay cards out are opened, cards become rows, the rest stays as it is. */
function parts(ns: SNode[]): Array<SNode | Item> {
  return ns.filter(words).flatMap((n): Array<SNode | Item> => {
    if (!isEl(n)) return [n];
    const f = foldOf(n);
    if (f) return [f];
    const c = classes(n);
    if (n.tag === 'div' && (c.every((x) => PLAIN.has(x)) || c.length === 0) && n.kids.some((k) => isEl(k) && (foldOf(k) || k.tag === 'div'))) {
      const id = typeof n.a?.id === 'string' ? n.a.id : null, inside = parts(n.kids);
      if (id && inside[0] && 'body' in inside[0]) inside[0].ids.push(id);
      return inside;
    }
    return [n];
  });
}
const Mark = ({ id, show }: { id: string; show: () => void }) => <View ref={useAnchor(id, show)} collapsable={false} style={s.mark} />;

export function FoldRow({ icon, title, hint, open: start = false, ids = [], inside = [], line, children }: { icon: IconName; title: string; hint?: string | null; open?: boolean; ids?: string[]; /** the ids of its parts, which carry their own marks once it is open */ inside?: string[]; line: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(start);
  const show = useCallback(() => setOpen(true), []);
  // a link of the page asks for it after it is drawn (Edit on a booking: ?edit=1#booking-edit)
  useEffect(() => { if (start) setOpen(true); }, [start]);
  return (
    <View style={line && s.hair}>
      {(open ? ids.filter((id) => !inside.includes(id)) : ids).map((id) => <Mark key={id} id={id} show={show} />)}
      <Pressable accessibilityRole="button" accessibilityLabel={[title, hint].filter(Boolean).join(', ')} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={({ pressed }) => [s.row, pressed && { backgroundColor: color.field }]}>
        <IconTile icon={icon} size={34} />
        <View style={{ flex: 1, minWidth: 0 }}><Text style={s.title}>{title}</Text>{hint ? <Text style={s.hint}>{hint}</Text> : null}</View>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}><Icon name="down" size={16} tint={color.groupedMark} /></View>
      </Pressable>
      {open ? <View style={s.body}>{children}</View> : null}
    </View>
  );
}

function PhoneFolds({ p, kids }: ClientProps) {
  const list = parts(kids ?? []);
  let first = p.first === true;
  const out: ReactNode[] = [];
  let group: Item[] = [];
  const flush = () => { if (!group.length) return; const g = group; group = []; out.push(<View key={`g${out.length}`} style={[RAISED, { overflow: 'hidden' }]}>{g.map((x, i) => (
    <FoldRow key={x.title + i} icon={wordIcon(x.title)} title={x.title} hint={x.hint} open={x.open} ids={x.ids} inside={idsIn(x.body)} line={i > 0}><Nodes nodes={[{ t: 'el', tag: 'div', a: { className: 'adm-card px-fold' }, kids: x.body }]} /></FoldRow>))}</View>); };
  for (const x of list) {
    if ('body' in x) {
      if (first) { first = false; flush(); out.push(<Fragment key={`f${out.length}`}><Nodes nodes={[x.node]} /></Fragment>); } else group.push(x);
      continue;
    }
    flush();
    if (x.t === 'c') first = false; // a native part is the page's job already
    out.push(<Fragment key={`n${out.length}`}><Nodes nodes={[x]} /></Fragment>);
  }
  flush();
  return <View style={{ gap: 14 }}>{out}</View>;
}
registerClient(`${W}#PhoneOnly`, ({ kids }: ClientProps) => <Nodes nodes={kids} />);
registerClient(`${W}#PhoneHide`, () => null);
registerClient(`${W}#PhoneFolds`, PhoneFolds);

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 14, paddingVertical: 10 },
  hair: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.fillLine },
  title: { fontFamily: font.semi, fontSize: textSize.body, lineHeight: 21, color: color.ink }, hint: { fontFamily: font.text, fontSize: textSize.sm, lineHeight: 19, color: color.groupedText },
  body: { paddingHorizontal: 14, paddingBottom: 14 }, mark: { height: 0 }
});
