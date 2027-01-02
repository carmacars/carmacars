// Small pieces the fleet counterparts share: a select, a disclosure (details/summary), an (i) help, money and Toronto times.
import { SearchList } from '@/ui/search-list';
import { useState, type ReactNode } from 'react';
import { Pressable, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { color, radius, space, type } from '@/theme';
import { Appear, Chip, Notice, Wrap } from '@/ui/kit';
import { Tip } from '../common/info-tip';
import { Icon } from '@/ui/icons';

/** $12.34 (with cents, as the website's money(c, { cents: true })) */
export const usd = (c: number | null | undefined) => `${(c ?? 0) < 0 ? '-' : ''}$${(Math.abs(c ?? 0) / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const TZ = 'America/Toronto';
export const dayWords = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ });
export const stamp = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ }) : 'never');
export const todayToronto = () => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(new Date());

/** details/summary: a pressable that opens its body (starts open when `open`) */
export function Disclose({ title, open = false, children, testID }: { title: string; open?: boolean; children: ReactNode; testID?: string }) {
  const [on, setOn] = useState(open);
  return (
    <View testID={testID} style={{ marginBottom: space.sm }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: on }} accessibilityLabel={title} onPress={() => setOn(!on)} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[type.label, { color: color.red }]}>{on ? '▾ ' : '▸ '}{title}</Text>
      </Pressable>
      {on ? <Appear><View style={{ gap: space.sm }}>{children}</View></Appear> : null}
    </View>
  );
}

/** The (i) beside a label: press it to read the help */
export function Info({ text, label = 'More information' }: { text: string; label?: string }) {
  return <Tip text={text} label={label} />;
}

/** A select: the chosen option shown; press to list the options as chips */
export function Select({ label, value, options, onChange, testID, help, aside, placeholder = 'Choose' }: { /** beside the label (an "i") */ aside?: ReactNode; label: string; value: string; options: Array<[string, string]>; onChange: (v: string) => void; testID?: string; help?: string; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const shown = options.find(([v]) => v === value)?.[1];
  return (
    <View style={{ marginBottom: space.md }}>
      {aside ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}><Text style={type.label}>{label}</Text>{aside}</View> : <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>}
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}: ${shown ?? placeholder}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
        style={{ minHeight: 48, borderRadius: radius.sm, borderWidth: 1.5, borderColor: open ? color.ink : color.line, backgroundColor: color.field, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text style={[type.body, { flex: 1, color: shown ? color.ink : color.muted }]}>{shown ?? placeholder}</Text>
        <Icon name="down" size={18} tint={color.ink} />
      </Pressable>
      {open ? (
        <Appear><View style={{ marginTop: space.sm }}>
          <SearchList items={options} find={([, l]) => l} frame={(rows) => <Wrap>{rows}</Wrap>}>{([v, l]) => <Chip label={l} on={v === value} testID={testID ? `${testID}-${v}` : undefined} onPress={() => { onChange(v); setOpen(false); }} />}</SearchList>
        </View></Appear>
      ) : null}
      {help ? <Small style={{ marginTop: space.xs }}>{help}</Small> : null}
    </View>
  );
}

/** A status line: green when ok, else the error tone */
export const Say = ({ ok, text, testID }: { ok: boolean; text: string; testID?: string }) => <View testID={testID}><Notice tone={ok ? 'ok' : 'bad'}>{text}</Notice></View>;

/** The kit's Small, taking a testID and a line limit */
export const Small = ({ children, style, testID, numberOfLines }: { children: ReactNode; style?: StyleProp<TextStyle>; testID?: string; numberOfLines?: number }) =>
  <Text testID={testID} numberOfLines={numberOfLines} style={style ? [type.small, style] : type.small}>{children}</Text>;
