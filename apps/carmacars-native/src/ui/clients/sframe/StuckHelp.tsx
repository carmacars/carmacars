import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, radius, space, type } from '@/theme';
import { Button, Small, useReducedMotion } from '@/ui/kit';
import { getFlag, setFlag } from '@/native';
import type { ClientComp } from '../types';
import { guideListeners } from '../common/misc';
import { Sheet } from '../common/parts';
import { DarkButton, HtmlText, useFn } from './parts';
import { guideHere } from './GuideMe';
import { StuckDetector, stuckOptions, type StuckTrigger } from './web';

// features/help/StuckHelp.tsx: "Need a hand?" when someone works on a page without getting anywhere. The help map (which
// guide chapter and Academy section explain this page) is the website's (sframe.helpFor); the settings, the chapter and
// the log are its /api/help (sframe.helpRead, sframe.helpLog). The detector is the website's StuckDetector, fed with what
// the app can see: typing (the keyboard opening), and the page's tabs and steps (its address). A new page starts it over.
// The website also counts the page's error messages and its saved forms; the app cannot read those from a drawn page.
// The prompt sits at the bottom, above the phone dock (as on the website on a phone); the chapter opens in a bottom sheet.
type HelpPortal = 'admin' | 'va' | 'field' | 'owner' | 'renter' | 'investor';
type Help = { portal: HelpPortal; guide: string; pattern: string; guideHref: string; lessonHref: string | null };
type Settings = { on?: boolean; idle_minutes?: number; errors?: number };
type Section = { slug: string; title: string; blurb: string | null; html: string };
const SNOOZE_MS = 24 * 3600_000;
/** The phone dock's height (the website's --dock-h on a phone: the Call button pinned at the bottom). */
const DOCK = 64;
let settingsOnce: Settings | null = null;
const snoozeKey = (pattern: string) => `stuck.snooze.${pattern.replace(/[^\w.-]/g, '_')}`.slice(0, 120);
const query = (path: string) => new URLSearchParams(path.split('?')[1] ?? '');
const tabOf = (path: string) => { const q = query(path); return q.get('tab') ?? q.get('view') ?? null; };

export const StuckHelp: ClientComp<{ portal: HelpPortal }> = ({ p, ctx }) => {
  const fn = useFn();
  const fnRef = useRef(fn); fnRef.current = fn;
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const page = ctx.path.split('?')[0] ?? '';
  const [help, setHelp] = useState<Help | null>(null);
  const [settings, setSettings] = useState<Settings | null>(settingsOnce);
  const [shown, setShown] = useState<{ trigger: StuckTrigger; walk: string | null } | null>(null);
  const [panel, setPanel] = useState<{ loading: boolean; section: Section | null } | null>(null);
  const det = useRef<StuckDetector | null>(null);
  const helpRef = useRef(help); helpRef.current = help;
  const pathRef = useRef(ctx.path); pathRef.current = ctx.path;

  const log = useCallback((action: string, trigger?: StuckTrigger) => {
    const h = helpRef.current;
    if (!h) return;
    void fnRef.current('helpLog', { portal: h.portal, route: h.pattern, tab: tabOf(pathRef.current), trigger: trigger ?? null, action });
  }, []);

  // the help of this page and tab (none on checkout, payment and signing steps)
  const tab = tabOf(ctx.path);
  useEffect(() => {
    let live = true;
    void fnRef.current<Help | null>('helpFor', { path: page, tab }).then((r) => { if (live) setHelp(r.ok ? r.data : null); });
    return () => { live = false; };
  }, [page, tab]);
  // the settings, once a session
  useEffect(() => {
    if (settings) return;
    let live = true;
    void fnRef.current<{ settings?: Settings | null }>('helpRead').then((r) => { if (!live || !r.ok) return; settingsOnce = r.data.settings ?? {}; setSettings(settingsOnce); });
    return () => { live = false; };
  }, [settings]);

  // the detector: one per page
  const pattern = help?.pattern ?? null;
  useEffect(() => {
    if (!settings || !pattern) return;
    const o = stuckOptions(settings, null);
    if (!o.on) return;
    let live = true;
    let tick: ReturnType<typeof setInterval> | null = null;
    const typing = Keyboard.addListener('keyboardDidShow', () => det.current?.activity(Date.now()));
    void getFlag(snoozeKey(pattern)).then((v) => {
      if (!live || Number(v ?? '0') > Date.now()) return;
      det.current = new StuckDetector(o, Date.now());
      tick = setInterval(() => {
        const t = det.current?.check(Date.now());
        if (t) { setShown({ trigger: t, walk: guideHere.flow }); log('shown', t); }
      }, Math.min(1000, Math.max(250, o.idleMs / 4)));
    });
    return () => { live = false; typing.remove(); if (tick) clearInterval(tick); det.current = null; };
  }, [settings, pattern, log]);
  // a new tab or step of the page (its address): counted for the back and forth sign
  useEffect(() => { det.current?.step(ctx.path.split('?')[1] ?? '', Date.now()); }, [ctx.path]);

  const openGuide = () => {
    const h = helpRef.current;
    if (!h) return;
    setShown(null);
    setPanel({ loading: true, section: null });
    log('guide');
    void fnRef.current<{ section?: Section | null }>('helpRead', { portal: h.portal, slug: h.guide })
      .then((r) => setPanel({ loading: false, section: r.ok ? r.data.section ?? null : null }));
  };
  const close = () => { setPanel(null); log('back'); };

  if (!help) return null;
  const walk = shown?.walk && guideListeners.size ? shown.walk : null;
  return (<>
    <Modal visible={!!shown && !panel} transparent animationType={reduce ? 'none' : 'fade'} onRequestClose={() => setShown(null)}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => setShown(null)} accessibilityRole="button" accessibilityLabel="Close" />
      <View style={[s.prompt, { bottom: insets.bottom + DOCK + space.sm }]} accessibilityLabel="Help with this page" testID="stuck-prompt">
        <Text style={[type.h3, { color: color.white }]}>Need a hand with this page?</Text>
        <View style={s.acts}>
          {walk ? <Button label="Guide me through it" onPress={() => { setShown(null); for (const f of guideListeners) f(walk); }} testID="stuck-guide-me" style={s.btn} /> : null}
          {walk ? <DarkButton label="Open the guide section" onPress={openGuide} testID="stuck-guide" /> : <Button label="Open the guide section" onPress={openGuide} testID="stuck-guide" style={s.btn} />}
          {help.lessonHref ? <DarkButton label="Open the Academy lesson" onPress={() => { log('lesson'); setShown(null); ctx.open(help.lessonHref!); }} testID="stuck-lesson" /> : null}
          <DarkButton label="Not now" testID="stuck-snooze" onPress={() => { void setFlag(snoozeKey(help.pattern), String(Date.now() + SNOOZE_MS)); log('snooze'); setShown(null); }} />
        </View>
      </View>
    </Modal>
    <Sheet open={!!panel} title={panel?.section?.title ?? 'The guide'} onClose={close} testID="stuck-panel">
      <Button label="Back to what I was doing" onPress={close} testID="stuck-back" />
      <Button label="Open the whole guide" variant="outline" onPress={() => { setPanel(null); ctx.open(help.guideHref); }} />
      {panel?.loading ? <Small>Opening the guide...</Small> : panel?.section ? (<>
        {panel.section.blurb ? <Small style={{ marginBottom: space.sm }}>{panel.section.blurb}</Small> : null}
        <HtmlText html={panel.section.html} />
      </>) : <Text style={type.small}>This chapter is not published yet. Open the whole guide.</Text>}
    </Sheet>
  </>);
};

const s = StyleSheet.create({
  prompt: { position: 'absolute', left: space.md, right: space.md, padding: space.md, gap: space.sm, backgroundColor: color.black, borderLeftWidth: 5, borderLeftColor: color.red, borderRadius: radius.md },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  btn: { flexGrow: 1, marginBottom: 0 }
});
