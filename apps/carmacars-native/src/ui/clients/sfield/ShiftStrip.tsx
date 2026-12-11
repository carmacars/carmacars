import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { locate } from '@/native';
import { color, font, motion, radius, space, type } from '@/theme';
import { Appear, Button, Field, Notice, Small, useReducedMotion } from '@/ui/kit';
import { COLOR } from '@/shared';
import type { ClientComp } from '../types';
import { clockText, elapsedClock, type OpenMust, type Today } from './model';
import { NO_SIGNAL } from './parts';

// web/src/features/field-portal/ShiftStrip.tsx: the top of Today. The shift, one Clock in or Clock out, and how much of the
// day's must-dos is done. Clock out with must-dos still open asks a reason for each first (Fleet is told). The phone's
// location is read at the tap only. The same server action as the site (fieldClock, the app's field.clock route).
export const ShiftStrip: ClientComp<{ t: Today; open: OpenMust[] }> = ({ p: { t, open }, ctx }) => {
  const { api } = useApp();
  const reduce = useReducedMotion();
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [askWhy, setAskWhy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!t.clock) return; const x = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(x); }, [t.clock]);
  const pct = t.counts.must ? Math.round((t.counts.done / t.counts.must) * 100) : 0;
  const bar = useRef(new Animated.Value(pct)).current;
  useEffect(() => { if (reduce) { bar.setValue(pct); return; } Animated.timing(bar, { toValue: pct, duration: motion.slow, useNativeDriver: false }).start(); }, [pct, reduce, bar]);

  const go = async (what: 'in' | 'out') => {
    setMsg(null);
    if (what === 'out' && open.length > 0 && !closing) { setClosing(true); return; }
    setPending(true);
    const loc = await locate();
    const r = await api.call('field.clock', { body: { what, note: undefined, loc: loc ?? undefined, reason: why || undefined, openReasons: what === 'out' && open.length ? reasons : undefined } });
    setPending(false);
    if (!r.ok) { const m = r.code === 'offline' ? NO_SIGNAL : r.message; setMsg(m); if (/location is needed|clocking here/i.test(m)) setAskWhy(true); return; }
    setWhy(''); setAskWhy(false); setClosing(false); setReasons({});
    ctx.reload();
  };
  return (
    <View style={s.slab} testID="shift-strip">
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={s.label}>{t.shift ? 'Your shift today' : 'No shift today'}</Text>
          {t.shift ? <Text style={s.time}>{clockText(t.shift.starts_at)} to {clockText(t.shift.ends_at)}</Text> : <Small style={s.ink2}>Claim one on My shifts. Jobs go to people on a shift.</Small>}
        </View>
        {t.clock ? <View style={{ alignItems: 'flex-end' }}><Text style={s.label}>Clocked in</Text><Text style={s.clock} testID="clock-elapsed">{elapsedClock(t.clock.started_at, now)}</Text></View> : null}
      </View>
      {t.counts.must > 0 ? (
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Must-dos done" accessibilityValue={{ min: 0, max: 100, now: pct }} style={{ marginTop: space.md }}>
          <View style={s.row}><Small style={s.ink}>{t.counts.done} of {t.counts.must} done</Small><Small style={s.ink}>{pct}%</Small></View>
          <View style={s.track}><Animated.View style={[s.fill, { width: bar.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }) }]} /></View>
        </View>) : null}
      {askWhy ? <Field label="Why (your location is off, or you are away from the lot)" value={why} maxLength={300} onChangeText={setWhy} testID="clock-reason" /> : null}
      {closing ? (
        <Appear style={{ marginTop: space.md }}>
          <View testID="clock-open-items">
            <Text accessibilityRole="header" style={[type.h3, s.ink]}>Still open: give a reason for each</Text>
            <Small style={[s.ink2, { marginBottom: space.sm }]}>Fleet is told, so someone can cover them.</Small>
            {open.map((o) => <Field key={o.key} label={o.label} value={reasons[o.key] ?? ''} maxLength={300} onChangeText={(x) => setReasons({ ...reasons, [o.key]: x })} placeholder="For example: the renter is late, Fleet knows" />)}
            <Button label="Keep working" variant="outline" style={s.onSlab} textStyle={s.ink} disabled={pending} onPress={() => setClosing(false)} />
          </View>
        </Appear>) : null}
      <View style={{ marginTop: space.md }}>
        {t.clock
          ? <Button label={pending ? 'Working' : closing ? 'Clock out with these reasons' : 'Clock out'} variant={closing ? 'primary' : 'outline'} style={closing ? undefined : s.onSlab} textStyle={closing ? undefined : s.ink} busy={pending} onPress={() => void go('out')} testID="clock-out" />
          : <Button label={pending ? 'Working' : 'Clock in'} busy={pending} onPress={() => void go('in')} testID="clock-in" />}
      </View>
      {msg ? <Notice tone="bad">{msg}</Notice> : null}
    </View>
  );
};

// field-portal.css .fp-shift: the black slab with a red top edge (--fd-slab, --fd-slab-ink, --fd-slab-ink-2, --fd-slab-rule)
const s = StyleSheet.create({
  slab: { backgroundColor: color.black, borderTopWidth: 6, borderTopColor: color.red, borderRadius: radius.lg, padding: space.lg, marginBottom: space.lg, gap: space.xs },
  label: { fontSize: 12, fontFamily: font.semi, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, color: COLOR['grey-300'] },
  ink: { color: color.white },
  onSlab: { borderColor: color.white },
  ink2: { color: COLOR['grey-300'] },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.md },
  time: { fontFamily: font.displayHeavy, fontSize: 24, color: color.white, marginTop: 2, fontVariant: ['tabular-nums'] },
  clock: { fontFamily: font.displayHeavy, fontSize: 40, lineHeight: 42, color: color.white, fontVariant: ['tabular-nums'] },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: COLOR['grey-700'], overflow: 'hidden', marginTop: space.xs },
  fill: { height: 8, borderRadius: radius.pill, backgroundColor: color.ok }
});
