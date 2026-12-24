import { Fragment, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FadeRow } from '@/ui/fade-row';
import { Animated, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Button, useReducedMotion } from '@/ui/kit';
import { getFlag, setFlag, API_URL } from '@/native';
import type { ClientComp } from '../types';
import { activeRange, afterReset, QUICK_RANGES, rangeFor, rangeHref, RESET, SORT_LABEL, sortItems, span, splitPath, waitWords, withQuery, withSort, type SortKey, type SortValues } from './rules';
import { SortCtx, useSortOf, type SortOf } from '@/ui/screen/sorts';
import { useCarKeeps } from './car-filter';
import { FormCtx, Picker, type FormValues } from './parts';

// ---------------------------------------------------------------- features/admin/SortTable.tsx
// The sort of every portal list: the address, then the person's saved choice (src/ui/screen/sorts.ts); the rows come from the server.
export interface SortItem { k: string; v: SortValues; node: ReactNode }
export const SortedBody: ClientComp<{ items: SortItem[]; cars?: Array<string | null> | null } & SortOf> = ({ p, ctx }) => {
  const sort = useSortOf(ctx.path)(p);
  const keeps = useCarKeeps(ctx.path, p.cars ?? null);
  return <>{sortItems(p.items.filter((_, i) => keeps(i)), sort, (i) => i.v).map((i) => <Fragment key={i.k}>{i.node}</Fragment>)}</>;
};

export const SortSelect: ClientComp<{ label?: string } & SortOf> = ({ p, ctx }) => {
  const { options, list, label = 'Sort' } = p;
  const value = useSortOf(ctx.path)(p);
  const { keep } = useContext(SortCtx);
  if (!options.length) return null;
  const change = (v: SortKey) => { keep(list, v); const { path, q } = splitPath(ctx.path); q.set('sort', withSort(q.get('sort'), list, v)); q.delete('page'); ctx.open(withQuery(path, q)); };
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[type.small, { marginBottom: space.xs }]}>{label}</Text>
      <Picker label={label} value={value} options={options.map((o) => [o, SORT_LABEL[o]])} onChange={(v) => change(v as SortKey)} testID="sort-select" compact />
    </View>
  );
};

// ---------------------------------------------------------------- features/admin/FocusRow.tsx
// The website scrolls to the row an alert opened ([data-focus-row]). The screen renderer marks and scrolls to that row
// (it owns the scroll view); this counterpart draws nothing, as the website's.
export const FocusRow: ClientComp = () => null;

// ---------------------------------------------------------------- components/QuickRange.tsx
export const QuickRange: ClientComp<{ base: string; keep?: Record<string, string | undefined>; from?: string | null; to?: string | null; today: string; customId?: string; label?: string; keys?: { from: string; to: string } }> = ({ p, ctx }) => {
  const on = activeRange(p.from, p.to, p.today);
  const chip = (key: string, label: string, onPress?: () => void) => (
    <Pressable key={key} accessibilityRole={onPress ? 'button' : 'text'} accessibilityLabel={label} accessibilityState={{ selected: on === key }} onPress={onPress} disabled={!onPress} testID={`qr-${key}`} style={[s.qr, on === key && s.qrOn]}>
      <Text style={[type.label, { color: on === key ? color.white : color.body }]}>{label}</Text>
    </Pressable>
  );
  return (
    <FadeRow accessibilityLabel={p.label ?? 'Dates'} testID="quick-range" style={{ marginBottom: space.md, flexGrow: 0 }} contentContainerStyle={s.qrBar}>
      {QUICK_RANGES.map((r) => chip(r.key, r.label, () => ctx.open(rangeHref(p.base, p.keep ?? {}, rangeFor(r.days, p.today), p.keys))))}
      {/* Custom: the website moves the focus to the page's own From field; here it marks custom dates, the field is below */}
      {chip('custom', 'Custom')}
    </FadeRow>
  );
};

// ---------------------------------------------------------------- components/GetForm.tsx
// A filter form: its fields give their values by name (FormCtx); Submit builds the query, empty fields left out, and opens it.
export const GetForm: ClientComp<{ action: string }> = ({ p, kids, ctx }) => {
  const vals = useRef(new Map<string, string>());
  const value = useMemo<FormValues>(() => ({
    set: (name, v) => { vals.current.set(name, v); },
    submit: () => {
      const q = new URLSearchParams();
      for (const [k, v] of vals.current) if (v !== '') q.append(k, v);
      ctx.open(`${p.action}${q.toString() ? `?${q}` : ''}`);
    }
  }), [p.action, ctx]);
  return <FormCtx.Provider value={value}><View style={{ gap: space.sm, marginBottom: space.md }}>{kids}</View></FormCtx.Provider>;
};

// ---------------------------------------------------------------- features/list-filters/RememberFilters.tsx
// The last filters of a list are kept for this person on this phone (the website keeps them in the browser). Opening the
// list with no filter brings them back; Clear (?clear=1) forgets them; a default chip (?reset=name) forgets that one.
export const RememberFilters: ClientComp<{ id: string; names: string[]; kept?: string[] }> = ({ p, ctx }) => {
  const { id, names, kept = [] } = p;
  useEffect(() => {
    const key = `lf.${id.replace(/[^\w.-]/g, '_')}`;
    const { path, q } = splitPath(ctx.path);
    let live = true;
    void (async () => {
      if (q.get('clear') === '1') {
        await setFlag(key, null);
        q.delete('clear'); for (const n of names) q.delete(n);
        if (live) ctx.open(withQuery(path, q));
        return;
      }
      const reset = q.get(RESET);
      if (reset) {
        const left = afterReset(JSON.parse((await getFlag(key)) ?? 'null') as Record<string, string> | null, reset);
        await setFlag(key, left ? JSON.stringify(left) : null);
        q.delete(RESET);
        if (live) ctx.open(withQuery(path, q));
        return;
      }
      const mine = names.filter((n) => q.get(n) && !kept.includes(n));
      if (mine.length) { await setFlag(key, JSON.stringify(Object.fromEntries(mine.map((n) => [n, q.get(n)])))); return; }
      try {
        const saved = JSON.parse((await getFlag(key)) ?? 'null') as Record<string, string> | null;
        if (saved && Object.keys(saved).length && live) {
          for (const [k, v] of Object.entries(saved)) if (names.includes(k) && !kept.includes(k) && v) q.set(k, v);
          ctx.open(withQuery(path, q));
        }
      } catch { /* a broken saved value: the list works without it */ }
    })();
    return () => { live = false; };
  }, [id, names, kept, ctx]);
  return null;
};

// ---------------------------------------------------------------- features/admin/shell/LiveWait.tsx
// How long something has waited: the server's figure, then one more minute each minute. Past the target it turns red,
// says so to VoiceOver, and its dot blinks three times (still with Reduce Motion).
export const LiveWait: ClientComp<{ minutes: number; target?: number; testId?: string; prefix?: string }> = ({ p }) => {
  const [m, setM] = useState(Math.max(0, Math.round(p.minutes)));
  useEffect(() => {
    const t0 = Date.now(), base = Math.max(0, Math.round(p.minutes));
    setM(base);
    const t = setInterval(() => setM(base + Math.floor((Date.now() - t0) / 60_000)), 15_000);
    return () => clearInterval(t);
  }, [p.minutes]);
  const over = p.target !== undefined && m > p.target;
  const reduce = useReducedMotion();
  const dot = useRef(new Animated.Value(0.6)).current;
  useEffect(() => {
    if (!over || reduce) return;
    const blink = Animated.timing(dot, { toValue: 0.1, duration: 150, useNativeDriver: true });
    const back = Animated.timing(dot, { toValue: 0.6, duration: 150, useNativeDriver: true });
    Animated.sequence([blink, back, blink, back, blink, back]).start();
  }, [over, reduce, dot]);
  const tone = over ? color.redPressed : color.ink;
  return (
    <View style={s.wait} testID={p.testId} accessible accessibilityLabel={`${p.prefix ?? ''}${waitWords(m)}${over ? ', past the reply target' : ''}`}>
      <Animated.View style={[s.dot, { backgroundColor: tone, opacity: dot }]} />
      <Text style={[type.body, { color: tone, fontFamily: font.semi, fontVariant: ['tabular-nums'] }]}>{p.prefix ?? ''}{waitWords(m)}</Text>
    </View>
  );
};

// ---------------------------------------------------------------- features/bookings-now/Countdown.tsx
// "1h 28m left", then "12m over" in red once the time has passed; moves every 30 seconds from the page's own clock.
export const Countdown: ClientComp<{ to: string; at: number; left?: string; over?: string; testId?: string }> = ({ p }) => {
  const [now, setNow] = useState(p.at);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const ms = new Date(p.to).getTime() - now;
  const tone = ms < 0 ? color.redPressed : ms < 30 * 60_000 ? color.warn : color.ink;
  return <Text testID={p.testId} style={[type.body, { color: tone, fontFamily: font.semi, fontVariant: ['tabular-nums'] }]}>{span(ms)} {ms < 0 ? (p.over ?? 'over') : (p.left ?? 'left')}</Text>;
};

// ---------------------------------------------------------------- features/guide-me/GuideMeLink.tsx
// "Guide me through this": starts the workflow's walkthrough. The website's coach (GuideMe) points at page elements; the
// app's coach listens here. With no coach listening the link is not drawn (never a button that does nothing).
type GuideListener = (flow: string) => void;
export const guideListeners = new Set<GuideListener>();
// the coach mounts after the page's links have drawn: the links draw again when it starts listening or stops
const linkWatchers = new Set<() => void>();
export function guideListenersChanged() { for (const f of linkWatchers) f(); }
export const GuideMeLink: ClientComp<{ flow: string; label?: string }> = ({ p }) => {
  const [, redraw] = useState(0);
  useEffect(() => { const f = () => redraw((n) => n + 1); linkWatchers.add(f); return () => { linkWatchers.delete(f); }; }, []);
  if (!guideListeners.size) return null;
  const label = p.label ?? 'Guide me through this';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { for (const f of guideListeners) f(p.flow); }} testID={`guide-me-link-${p.flow}`} style={s.gm}>
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color.ink} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><Circle cx={12} cy={12} r={8.5} /><Path d="M15.5 8.5l-2 5-5 2 2-5z" /></Svg>
      <Text style={[type.small, { color: color.ink, textDecorationLine: 'underline' }]}>{label}</Text>
    </Pressable>
  );
};

// ---------------------------------------------------------------- features/incident-cards/PrintButton.tsx
// The website prints the page. The app has no printing module (expo-print is not a dependency): the button opens the
// phone's share sheet with the page's address, where Print, AirDrop or Mail take it.
export const PrintButton: ClientComp<{ label: string; testId?: string }> = ({ p, ctx }) =>
  <Button label={p.label} onPress={() => void Share.share({ url: `${API_URL}${ctx.path}`, message: `${API_URL}${ctx.path}` }).catch(() => undefined)} testID={p.testId} />;

const s = StyleSheet.create({
  qrBar: { gap: 4, padding: 4, backgroundColor: color.track, borderRadius: radius.pill },
  qr: { minHeight: TOUCH, paddingHorizontal: 14, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  qrOn: { backgroundColor: color.black, borderBottomWidth: 2, borderBottomColor: color.red },
  wait: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  gm: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: TOUCH, alignSelf: 'flex-start' }
});
