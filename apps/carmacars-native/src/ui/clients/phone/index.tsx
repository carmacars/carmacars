import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { NamedCtx } from '@/ui/screen/named';
import type { CarPic, PhonePill, PhoneRow, PhoneSort } from '../../../../../../web/src/features/phone/Phone.tsx';
import { color, font, textSize, type } from '@/theme';
import { IconFacts, type Fact } from '@/ui/book/facts';
import { CarStage, EDGE, Figures, GAP, IconTile, ItemRow, Pill, RAISED, carHeight } from '@/ui/look';
import { Columns, useWindow } from '@/ui/layout';
import { Icon, type IconName } from '@/ui/icons';
import { Button } from '@/ui/kit';
import type { ClientComp } from '../types';
import { CarThumb, PhoneLine, PhoneTop, PhoneWork, picOf } from './work';
import { CarPathBar, useCarKeeps } from '../common/car-filter';

// REQ-1323: the app's rows, folds and car head for the portal pages (web/src/features/phone/Phone.tsx says what each is on
// the website: nothing but its children). A car is always seen: its cutout on the stage, else its photo, else a line car.
export { CarThumb, picOf };

/** How many rows are drawn before "Show more": a fleet of a hundred cars opened slowly on a phone. */
const STEP = 24;
export function RowList({ rows: every, sorts, open, testID, cars = null, path = '' }: { rows: PhoneRow[]; sorts?: PhoneSort[]; open: (href: string) => void; testID?: string; /** REQ-1356: the car of each row and the page's address: the website's car filter */ cars?: Array<string | null> | null; path?: string }) {
  const keeps = useCarKeeps(path, cars);
  const rows = useMemo(() => (cars ? every.filter((_, i) => keeps(i)) : every), [every, cars, keeps]);
  const [n, setN] = useState(STEP);
  const [by, setBy] = useState(0);
  const [picking, setPicking] = useState(false);
  const list = useMemo(() => (!sorts?.length || by === 0 ? rows : [...rows].sort((a, b) => {
    const x = a.by?.[by] ?? null, y = b.by?.[by] ?? null;
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // an empty value stands last
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    return sorts[by]?.desc ? -c : c;
  })), [rows, sorts, by]);
  return (
    <View testID={testID}>
      <CarPathBar refs={cars} ctx={{ path, open }} />
      {sorts?.length && rows.length > 1 ? (
        <View style={{ marginBottom: 10 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Sort: ${sorts[by]!.label}`} accessibilityState={{ expanded: picking }} onPress={() => setPicking(!picking)} hitSlop={8} style={s.sort}>
            <Icon name="swap" size={16} tint={color.groupedText} /><Text style={s.sortT}>{sorts[by]!.label}</Text><Icon name="down" size={14} tint={color.groupedText} />
          </Pressable>
          {picking ? <View style={[RAISED, { marginTop: 6, overflow: 'hidden' }]}>{sorts.map((o, i) => (
            <Pressable key={o.label} accessibilityRole="button" accessibilityState={{ selected: i === by }} onPress={() => { setBy(i); setPicking(false); }} style={({ pressed }) => [s.pick, i > 0 && s.hair, pressed && { backgroundColor: color.field }]}>
              <Text style={[type.body, { flex: 1, color: color.ink }]}>{o.label}</Text>{i === by ? <Icon name="tick" size={18} tint={color.red} /> : null}
            </Pressable>))}</View> : null}
        </View>) : null}
      <Columns gap={0} colGap={GAP} least={420}>{list.slice(0, n).map((r) => <CarRowItem key={r.id} r={r} open={open} />)}</Columns>
      {list.length > n ? <Button label={`Show more (${list.length - n})`} variant="outline" onPress={() => setN(n + STEP * 2)} style={{ marginTop: 4 }} testID={testID ? `${testID}-more` : undefined} /> : null}
    </View>
  );
}
function CarRowItem({ r, open }: { r: PhoneRow; open: (href: string) => void }) {
  const big = useWindow().fontScale > 1.3;
  return <ItemRow testID={r.testId} title={r.title} sub={[r.sub, r.note].filter(Boolean).join('\n') || null} right={r.right} rightSub={r.rightSub} onPress={() => open(r.href)}
    label={[r.title, r.sub, r.note, r.right && [r.right, r.rightSub].filter(Boolean).join(' '), ...(r.pills ?? []).map((p) => p.label)].filter(Boolean).join(', ')}
    lead={r.pic === undefined ? undefined : <CarThumb pic={r.pic} w={big ? 72 : 96} />} badge={r.pills?.length ? <Pills pills={r.pills} /> : undefined} />;
}
const Pills = ({ pills }: { pills: PhonePill[] }) => <>{pills.map((p) => <Pill key={p.label} label={p.label} tone={p.tone ?? 'grey'} />)}</>;

const PhoneRows: ClientComp<{ rows?: PhoneRow[]; sorts?: PhoneSort[]; cars?: Array<string | null> | null; testId?: string }> = ({ p, kids, ctx }) => (p.rows?.length ? <RowList rows={p.rows} sorts={p.sorts} open={ctx.open} testID={p.testId} cars={p.cars} path={ctx.path} /> : <>{kids}</>);

/** One raised row that opens in place. Opened with children of its own, the card itself carries the title, so the row goes. */
const PhoneFold: ClientComp<{ title: string; hint?: string | null; count?: number | null; icon?: string; urgent?: boolean; open?: boolean; rows?: PhoneRow[]; testId?: string }> = ({ p, kids, ctx }) => {
  const [open, setOpen] = useState(!!p.open);
  if (open && !p.rows) return (
    <View testID={p.testId}>{kids}
      <Pressable accessibilityRole="button" accessibilityLabel={`Close ${p.title}`} onPress={() => setOpen(false)} hitSlop={8} style={s.shut}><Text style={s.shutT}>Close</Text></Pressable>
    </View>);
  return (
    <View testID={p.testId}>
      <Pressable accessibilityRole="button" accessibilityLabel={[p.title, p.count, p.hint].filter((x) => x !== null && x !== undefined).join(', ')} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
        style={({ pressed }) => [RAISED, s.fold, pressed && { backgroundColor: color.field }]}>
        <IconTile icon={(p.icon ?? 'list') as IconName} size={36} tone={p.urgent ? 'red' : 'light'} />
        <View style={{ flex: 1, minWidth: 0 }}><Text style={s.foldT}>{p.title}</Text>{p.hint ? <Text style={s.foldH} numberOfLines={2}>{p.hint}</Text> : null}</View>
        {typeof p.count === 'number' ? <Text style={s.foldN}>{p.count}</Text> : null}
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}><Icon name="down" size={16} tint={color.groupedMark} /></View>
      </Pressable>
      {open && p.rows ? <View style={{ marginTop: 10 }}><RowList rows={p.rows} open={ctx.open} /></View> : null}
    </View>
  );
};

const PhoneCar: ClientComp<{ name: string; sub?: string | null; pic?: CarPic | null; pills?: PhonePill[]; facts?: Fact[] }> = ({ p, kids }) => (
  <CarHead name={p.name} sub={p.sub} pic={p.pic} pills={p.pills} facts={p.facts}><NamedCtx.Provider value={p.name}>{kids}</NamedCtx.Provider></CarHead>
);
export function CarHead({ name, sub, pic, pills, facts, children }: { name: string; sub?: string | null; pic?: CarPic | null; pills?: PhonePill[]; facts?: Fact[]; children?: ReactNode }) {
  const { width } = useWindow();
  return (
    <View style={[RAISED, { overflow: 'hidden' }]} testID="car-head">
      <CarStage {...picOf(pic)} alt={name} style={{ height: carHeight(width - EDGE * 2), borderRadius: 0 }} icon={64} />
      <View style={{ padding: 16, gap: 10 }}>
        <View style={{ gap: 3 }}><Text accessibilityRole="header" style={type.h2}>{name}</Text>{sub ? <Text style={[type.small, { fontSize: textSize.sub, lineHeight: 20 }]}>{sub}</Text> : null}</View>
        {pills?.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}><Pills pills={pills} /></View> : null}
        {facts?.length ? <IconFacts facts={facts} /> : null}
        {children}
      </View>
    </View>
  );
}

const PhoneFigures: ClientComp<{ items: Array<{ key: string; icon: string; value: string | number; label: string; urgent?: boolean; href?: string }> }> = ({ p, ctx }) => (
  <Figures items={p.items.map((x) => ({ ...x, icon: x.icon as IconName, onPress: x.href ? () => ctx.open(x.href!) : undefined }))} />
);

const M = 'features/phone/Phone.tsx', W = 'features/phone/Work.tsx';
export const CLIENTS: Record<string, ClientComp> = { [`${M}#PhoneRows`]: PhoneRows, [`${M}#PhoneFold`]: PhoneFold, [`${M}#PhoneCar`]: PhoneCar,
  [`${W}#PhoneTop`]: PhoneTop, [`${W}#PhoneWork`]: PhoneWork, [`${W}#PhoneLine`]: PhoneLine, [`${M}#PhoneFigures`]: PhoneFigures };

const s = StyleSheet.create({
  sort: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 32 },
  sortT: { fontFamily: font.semi, fontSize: textSize.sm, color: color.nightLine },
  pick: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  hair: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hair },
  fold: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, minHeight: 60 },
  foldT: { fontFamily: font.semi, fontSize: textSize.body, lineHeight: 21, color: color.ink }, foldH: { fontFamily: font.text, fontSize: textSize.sm, lineHeight: 19, color: color.groupedText },
  foldN: { fontFamily: font.display, fontSize: textSize.d4, color: color.ink, fontVariant: ['tabular-nums'] },
  shut: { alignSelf: 'flex-end', minHeight: 36, justifyContent: 'center', paddingHorizontal: 4, marginTop: -8 }, shutT: { fontFamily: font.semi, fontSize: textSize.sub, color: color.red }
});
