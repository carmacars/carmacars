import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { color, font, motion, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, Small, useReducedMotion } from '@/ui/kit';
import { getFlag, setFlag } from '@/native';
import type { ClientComp } from '../types';
import { guideListeners, guideListenersChanged } from '../common/misc';
import { Sheet } from '../common/parts';
import { DarkButton, HeadButton, HeadCompact, Icon, useFn } from './parts';
import { FLOWS, baseOf, currentStep, flowById, flowsFor, guideBack, onPage, pageFirst, progress, routeMatches, startFor, startRun, type Flow, type GuidePortal, type Run, type Step } from './web';
import { Icon as LineIcon } from '@/ui/icons';

// features/guide-me/GuideMe.tsx: the walkthrough coach. The website rings the element of each step and moves on by itself
// when the page says the step is done. The app cannot point at a part of a drawn page or read its fields, so it shows the
// same workflows, steps, words and progress in a card at the top of every page of the run: the person does the step, then
// presses Next (a step done by opening its page moves on by itself). The run is kept on this phone and on the server
// (/api/guide-me through sframe.guideState and sframe.guideDo), so it resumes on another device, as on the website.
// "Guide me through this" links (GuideMeLink, common/misc.tsx) and the Stuck? prompt start a workflow here.
const LOCAL = 'guide-me.run';
const GUIDE_HREF: Record<string, string> = { admin: '/admin/guide', va: '/staff/guide', field: '/staff/field/guide', owner: '/owner/guide', renter: '/account/guide', investor: '/investor/guide' };
type View_ = { flow: Flow; run: Run } | null;

// one run for every page drawn (each page has its own frame): kept here and shared by every GuideMe on screen
const store = { view: null as View_, on: false, done: null as string | null, loaded: false, offered: new Set<string>(), seen: 0 };
const subs = new Set<() => void>();
const changed = () => { store.seen++; for (const f of subs) f(); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const save = (v: View_) => { store.view = v; void setFlag(LOCAL, v ? JSON.stringify(v.run) : null); changed(); };

/** The first workflow of the page shown that this person may run (the Stuck? prompt offers it: Guide me through it). */
export const guideHere: { flow: string | null } = { flow: null };

const split = (path: string) => { const [p, q] = path.split('?'); return { path: p ?? '', search: q ? `?${q}` : '' }; };
const probeOf = (path: string) => { const x = split(path); return { ...x, exists: () => false, value: () => null, checked: () => false, attr: () => null, clicked: () => false }; };
/** A step opened by reaching a page ({ route }) is the one condition the app can check itself. */
const routeDone = (s: Step | null, path: string, base: string) => { const d = s?.done as { route?: string } | undefined; const x = split(path); return !!d?.route && routeMatches(d.route, x.path, x.search, base); };

export const GuideMe: ClientComp<{ portal: GuidePortal; admin?: boolean; functions?: string[] }> = ({ p, ctx }) => {
  const { portal, admin = false } = p;
  const fnKey = (p.functions ?? []).join(' ');
  const mine = useMemo(() => flowsFor(FLOWS, { admin, functions: fnKey ? fnKey.split(' ') : [], portal }), [admin, fnKey, portal]);
  useSyncExternalStore(subscribe, () => store.seen);
  const fn = useFn();
  const fnRef = useRef(fn); fnRef.current = fn;
  const post = useCallback((body: Record<string, unknown>) => fnRef.current<{ ok?: boolean; id?: string }>('guideDo', body).then((r) => (r.ok ? r.data : null)), []);
  const [menu, setMenu] = useState(false);
  const mode = useContext(HeadCompact);
  const { path, search } = split(ctx.path);
  const base = baseOf(path) ?? (portal === 'admin' ? '/admin' : '/staff');

  // the run kept on this phone, else the one on the server (started on another device), and the Keep on preference
  useEffect(() => {
    if (store.loaded) return;
    store.loaded = true;
    void (async () => {
      let local: Run | null = null;
      try { local = JSON.parse((await getFlag(LOCAL)) ?? 'null') as Run | null; } catch { local = null; }
      const lf = local ? flowById(local.flow) : undefined;
      if (local && lf && local.portal === portal && Array.isArray(local.steps)) store.view = { flow: lf, run: local };
      const r = await fnRef.current<{ on?: boolean; run?: { id: string; flow: string; portal: GuidePortal; index: number; skipped: string[]; started_at: string } | null }>('guideState');
      if (r.ok) {
        store.on = !!r.data.on;
        const sr = r.data.run;
        const f = sr ? flowById(sr.flow) : undefined;
        if (!store.view && sr && f && sr.portal === portal) { const run = startRun(f, portal, base, Date.parse(sr.started_at) || Date.now()); store.view = { flow: f, run: { ...run, id: sr.id, index: Math.min(sr.index, run.steps.length - 1), skipped: sr.skipped ?? [] } }; }
      }
      changed();
    })();
  }, [portal, base]);

  const finish = useCallback((status: 'completed' | 'exited') => {
    const v = store.view;
    if (!v) return;
    void post({ op: 'end', run: v.run.id, status, index: v.run.index, step: v.run.steps[v.run.index] ?? null, skipped: v.run.skipped });
    store.done = status === 'completed' ? v.flow.title : null;
    save(null);
    if (store.done) setTimeout(() => { store.done = null; changed(); }, 6000);
  }, [post]);

  const moveTo = useCallback((v: NonNullable<View_>, run: Run) => {
    if (run.index >= run.steps.length) { save({ flow: v.flow, run }); finish('completed'); return; }
    save({ flow: v.flow, run });
    void post({ op: 'step', run: run.id, index: run.index, step: run.steps[run.index] ?? null, skipped: run.skipped });
  }, [post, finish]);

  const start = useCallback((id: string) => {
    const f = flowById(id);
    if (!f || !mine.includes(f)) return;
    const run = startRun(f, portal, base, Date.now());
    setMenu(false); store.done = null;
    save({ flow: f, run });
    void post({ op: 'start', flow: f.id, portal, total: run.steps.length, step: run.steps[0] ?? null }).then((x) => {
      const v = store.view;
      if (x?.id && v && v.run.startedAt === run.startedAt) save({ flow: v.flow, run: { ...v.run, id: x.id } });
    });
    const s = currentStep(f, run);
    const here = startFor(f, portal, base);
    if (s && !onPage(s, probeOf(ctx.path), base) && !routeMatches(here.split('?')[0]!, path, '', base)) ctx.open(here);
  }, [mine, portal, base, post, ctx, path]);

  // "Guide me through this" links and the Stuck? prompt
  useEffect(() => { if (mode === 'row') return; const l = (id: string) => start(id); guideListeners.add(l); guideListenersChanged(); return () => { guideListeners.delete(l); guideListenersChanged(); }; }, [start, mode]);
  // the page's first workflow, for the Stuck? prompt
  useEffect(() => { guideHere.flow = pageFirst(mine, portal, path, search).here[0]?.id ?? null; }, [mine, portal, path, search]);

  // a step done by reaching its page moves on by itself
  const view = store.view;
  const step = view ? currentStep(view.flow, view.run) : null;
  useEffect(() => {
    const v = store.view;
    if (mode === 'row' || !v || v.run.held) return;
    const s = currentStep(v.flow, v.run);
    if (s && routeDone(s, ctx.path, v.run.base)) moveTo(v, { ...v.run, index: v.run.index + 1, openedDone: false, held: false });
  }, [ctx.path, step?.id, moveTo, mode]);

  const act = (what: 'next' | 'back' | 'skip') => {
    const v = store.view; if (!v) return;
    if (what === 'back') { save({ flow: v.flow, run: guideBack(v.flow, v.run, probeOf(ctx.path)) }); return; }
    const s = currentStep(v.flow, v.run);
    moveTo(v, { ...v.run, index: v.run.index + 1, openedDone: false, held: false, skipped: what === 'skip' && s ? [...v.run.skipped, s.id] : v.run.skipped });
  };
  const keepOn = (on: boolean) => { store.on = on; changed(); void post({ op: 'pref', on }); };

  // one Guide button (REQ-797): with no workflow for this person it is the plain guide link
  const guideHref = GUIDE_HREF[portal];
  if (!mine.length) return guideHref ? <HeadButton g="book" label="Guide" onPress={() => ctx.open(guideHref)} testID="guide-link" /> : null;

  const offer = store.on && !view ? mine.find((x) => !store.offered.has(x.id) && routeMatches(startFor(x, portal, base), path, '', base)) ?? null : null;
  const groups = menu ? pageFirst(mine, portal, path, search) : { here: [], rest: [] };
  const item = (f: Flow) => (
    <Pressable key={f.id} accessibilityRole="button" accessibilityLabel={`${f.title}. ${f.summary}`} onPress={() => start(f.id)} testID={`guide-me-start-${f.id}`} style={({ pressed }) => [s.flow, pressed && { backgroundColor: color.field }]}>
      <Text style={[type.body, { fontFamily: font.semi }]}>{f.title}</Text>
      <Small>{f.summary}</Small>
    </Pressable>
  );
  // a row of More opens the menu; the coach, the offer and the done note show on the page (the 'quiet' copy there)
  const onPageToo = mode !== 'row';
  return (
    <View style={{ alignSelf: 'stretch' }}>
      <HeadButton g="guide" label="Guide me" on={store.on || !!view} expanded={menu} onPress={() => setMenu(true)} testID="guide-me-open" />
      {onPageToo && view && step ? <Coach view={view} step={step} base={view.run.base} path={ctx.path} onAct={act} onExit={() => finish('exited')} onOpen={ctx.open} portal={portal} /> : null}
      {onPageToo && offer ? (
        <Appear><View style={s.card} testID="guide-me-offer" accessibilityLabel="Guide me">
          <Text style={[type.body, { fontFamily: font.semi, color: color.white }]}>Guide me through {offer.title.charAt(0).toLowerCase() + offer.title.slice(1)}?</Text>
          <View style={s.acts}>
            <Button label="Start" onPress={() => start(offer.id)} testID="guide-me-offer-start" style={s.btn} />
            <DarkButton label="Not now" onPress={() => { store.offered.add(offer.id); changed(); }} testID="guide-me-offer-no" />
          </View>
        </View></Appear>
      ) : null}
      {onPageToo && store.done ? <View style={s.card} accessibilityRole="alert" testID="guide-me-done"><Text style={[type.body, { color: color.white }]}>✓ {store.done}: all done.</Text></View> : null}
      <Sheet open={menu} title="Guide me" onClose={() => setMenu(false)} testID="guide-me-menu">
        {guideHref ? <Button label="Read the guide" variant="outline" onPress={() => { setMenu(false); ctx.open(guideHref); }} testID="guide-link" /> : null}
        <View style={s.keep}>
          <View style={{ flex: 1, flexShrink: 1 }}>
            <Text style={[type.body, { fontFamily: font.semi }]}>Keep Guide me on</Text>
            <Small>On the first page of a workflow, it offers to walk you through it.</Small>
          </View>
          <Switch value={store.on} onValueChange={keepOn} accessibilityLabel="Keep Guide me on" trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} testID="guide-me-keep" />
        </View>
        {groups.here.length ? <><Text style={s.h}>On this page</Text><View testID="guide-me-here">{groups.here.map(item)}</View></> : null}
        {groups.rest.length ? <><Text style={s.h}>{groups.here.length ? 'Everything else' : 'Walk me through'}</Text><View testID="guide-me-all">{groups.rest.map(item)}</View></> : null}
        {view ? <Button label="Stop the guide" variant="outline" onPress={() => { setMenu(false); finish('exited'); }} testID="guide-me-stop" /> : null}
      </Sheet>
    </View>
  );
};

/** The coach card: the workflow, Step X of Y with its bar, the step's words, and Back, Skip, Next (or Finish). */
function Coach({ view, step, base, path, onAct, onExit, onOpen, portal }: { view: NonNullable<View_>; step: Step; base: string; path: string; onAct: (w: 'next' | 'back' | 'skip') => void; onExit: () => void; onOpen: (h: string) => void; portal: GuidePortal }) {
  const pg = progress(view.run);
  const reduce = useReducedMotion();
  const w = useRef(new Animated.Value(pg.at / pg.of)).current;
  useEffect(() => { const to = pg.at / pg.of; if (reduce) w.setValue(to); else Animated.timing(w, { toValue: to, duration: motion.base, useNativeDriver: false }).start(); }, [pg.at, pg.of, reduce, w]);
  const here = onPage(step, probeOf(path), base);
  const href = step.href ? step.href.replace('{base}', view.run.base) : null;
  const g = view.flow.guide;
  const chapter = g && GUIDE_HREF[g.portal] && g.portal === portal ? `${GUIDE_HREF[portal]}#${g.slug}` : null;
  const last = view.run.index + 1 >= view.run.steps.length;
  return (
    <Appear><View style={s.card} testID="guide-me-card" accessibilityLabel={`${view.flow.title}, step ${pg.at} of ${pg.of}`}>
      <View style={s.top}>
        <Text style={[type.small, { color: color.white, fontFamily: font.semi, flex: 1, flexShrink: 1 }]} numberOfLines={2}>{view.flow.title}</Text>
        <Text style={[type.small, { color: color.white }]} testID="guide-me-progress">Step {pg.at} of {pg.of}</Text>
        <Pressable onPress={onExit} accessibilityRole="button" accessibilityLabel="Exit the guide" hitSlop={8} style={s.x} testID="guide-me-exit"><LineIcon name="close" size={18} tint={color.white} /></Pressable>
      </View>
      <View style={s.bar}><Animated.View style={[s.fill, { width: w.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} /></View>
      <Text style={[type.body, { color: color.white }]} accessibilityLiveRegion="polite" testID="guide-me-text">{step.text}</Text>
      {!here && href ? <Pressable accessibilityRole="link" onPress={() => onOpen(href)} style={s.link} testID="guide-me-go"><Text style={[type.small, { color: color.white, textDecorationLine: 'underline' }]}>Go to the page</Text></Pressable> : null}
      <View style={s.acts}>
        <DarkButton label="Back" disabled={view.run.index === 0} hint={view.run.index === 0 ? 'This is the first step' : undefined} onPress={() => onAct('back')} testID="guide-me-back" />
        <DarkButton label="Skip" onPress={() => onAct('skip')} testID="guide-me-skip" />
        <Button label={last ? 'Finish' : 'Next'} onPress={() => onAct('next')} testID="guide-me-next" style={s.btn} />
      </View>
      {chapter ? <Pressable accessibilityRole="link" onPress={() => onOpen(chapter)} style={s.link}><Icon g="book" size={14} tint={color.white} /><Text style={[type.small, { color: color.white, textDecorationLine: 'underline' }]}>Read the guide chapter</Text></Pressable> : null}
    </View></Appear>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: color.black, borderLeftWidth: 5, borderLeftColor: color.red, borderRadius: radius.md, padding: space.md, gap: space.sm, marginVertical: space.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  x: { minWidth: TOUCH, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center', marginRight: -space.sm },
  bar: { height: 4, borderRadius: 2, backgroundColor: color.ink, overflow: 'hidden' },
  fill: { height: 4, backgroundColor: color.red },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  btn: { flexGrow: 1, marginBottom: 0 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: TOUCH },
  keep: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: TOUCH, paddingVertical: space.sm },
  h: { ...type.label, marginTop: space.md, marginBottom: space.xs },
  flow: { minHeight: TOUCH, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, gap: 2 }
});
