// Mirrors web/src/components/DateRangePicker.tsx: one date range field with quick ranges; a bottom sheet on the phone.
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { color, radius, space, type } from '@/theme';
import { Button, Row, Wrap, Chip } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp } from '../types';
import { QUICK_RANGES, activeRange, rangeFor, torontoToday } from './web';

type P = { id?: string; label: string; fromName?: string; toName?: string; from?: string; to?: string; min?: string; max?: string; quick?: boolean; autoSubmit?: boolean };
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };

/** The page's address with the two dates set (or dropped), the other parameters kept, the cursor dropped: what the form's GET does. */
function hrefWith(path: string, fromName: string, toName: string, v: { from: string; to: string }): string {
  const [base, query = ''] = path.split('?');
  const keep = query.split('&').filter((x) => x && !/^(cursor)=/.test(x) && x.split('=')[0] !== fromName && x.split('=')[0] !== toName);
  if (v.from) keep.push(`${fromName}=${encodeURIComponent(v.from)}`);
  if (v.to) keep.push(`${toName}=${encodeURIComponent(v.to)}`);
  return keep.length ? `${base}?${keep.join('&')}` : base!;
}

export const DateRangePicker: ClientComp<P> = ({ p, ctx }) => {
  const { label, fromName = 'from', toName = 'to', min, max, quick = true, autoSubmit = true } = p;
  const [v, setV] = useState({ from: p.from ?? '', to: p.to ?? '' });
  const [seen, setSeen] = useState(`${p.from ?? ''}|${p.to ?? ''}`);
  if (seen !== `${p.from ?? ''}|${p.to ?? ''}`) { setSeen(`${p.from ?? ''}|${p.to ?? ''}`); setV({ from: p.from ?? '', to: p.to ?? '' }); }
  const [open, setOpen] = useState(false);
  const today = torontoToday();
  const on = v.from && v.to ? activeRange(v.from, v.to, today) : '';
  const words = v.from && v.to ? `${short(v.from)} to ${short(v.to)}` : v.from ? `${short(v.from)} to ...` : 'Any dates';
  const send = (n: { from: string; to: string }) => { if (autoSubmit) ctx.open(hrefWith(ctx.path, fromName, toName, n)); };
  const set = (n: { from: string; to: string }, done: boolean) => {
    setV(n);
    if (done && n.from && n.to) { send(n); setOpen(false); }
  };
  return (
    <View style={{ marginBottom: space.md }} testID={p.id}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${words}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(true)}
        style={{ minHeight: 48, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, paddingHorizontal: space.md, justifyContent: 'center' }}>
        <Text style={[type.body, { color: v.from ? color.ink : color.muted }]}>{words}</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: color.scrim }} onPress={() => setOpen(false)} accessibilityLabel="Close" />
        <View accessibilityViewIsModal style={{ backgroundColor: color.white, padding: space.lg, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg }}>
          <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.md }]}>{`Choose ${label.toLowerCase()}`}</Text>
          {/* list: quick range buttons, not a drop-down */}
          {quick ? <Wrap style={{ marginBottom: space.md }}>{QUICK_RANGES.map((r) => <Chip key={r.key} label={r.label} on={on === r.key} testID={`dpr-${r.key}`} onPress={() => set(rangeFor(r.days, today), true)} />)}</Wrap> : null}
          <Row>
            <WhenField label="From" mode="date" value={v.from} min={min} onChange={(d) => setV((x) => ({ from: d, to: x.to && x.to < d ? d : x.to }))} testID="dpr-from" />
            <WhenField label="To" mode="date" value={v.to} min={v.from || min} onChange={(d) => set({ from: v.from || d, to: d }, !!(v.from || d))} testID="dpr-to" />
          </Row>
          {max ? <Text style={type.small}>{`Up to ${short(max)}`}</Text> : null}
          <Row style={{ justifyContent: 'flex-end', marginTop: space.md }}>
            <Button label="Clear" variant="ghost" onPress={() => { set({ from: '', to: '' }, false); send({ from: '', to: '' }); setOpen(false); }} />
            <Button label="Done" onPress={() => { if (v.from && v.to) send(v); setOpen(false); }} />
          </Row>
        </View>
      </Modal>
    </View>
  );
};
