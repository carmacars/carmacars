// Mirrors features/academy/ScenePlayer.tsx and Visuals.tsx: a lesson as scenes with captions, narrated by the phone's own
// English voice (expo-speech, the website's speechSynthesis). No English voice, or the voice turned off: captions only, each
// scene timed by its reading length.
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Speech from 'expo-speech';
import { Linking, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Appear, Badge, Button, Row, Small } from '@/ui/kit';
import { color, font, radius, space, type } from '@/theme';
import { Choice, siteUrl } from './bits';
import { guideHref, sceneMs, shotSrc, words, type Lesson, type Scene } from './rules';

const SPEEDS = [0.75, 1, 1.25, 1.5] as const;
/** academy/model.ts pickVoice: an English voice, Canadian first, then American, then British, else the first one. */
function pickVoice(voices: Speech.Voice[]): Speech.Voice | null {
  const en = voices.filter((v) => /^en([-_]|$)/i.test(v.language));
  if (!en.length) return null;
  const by = (lang: string) => en.find((v) => v.language.replace('_', '-').toLowerCase() === lang);
  return by('en-ca') ?? by('en-us') ?? by('en-gb') ?? en[0]!;
}
export function ScenePlayer({ lesson, onDone, testId = 'player', admin = false }: { lesson: Lesson; onDone?: () => void; testId?: string; admin?: boolean }) {
  const n = lesson.scenes.length;
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [done, setDone] = useState(false);
  const [within, setWithin] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [voiceOn, setVoiceOn] = useState(true);
  const [voice, setVoice] = useState<Speech.Voice | null>(null);
  const [voiceKnown, setVoiceKnown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tick = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const run = useRef(0);
  const fired = useRef(false);
  useEffect(() => {
    let live = true;
    void Speech.getAvailableVoicesAsync().then((v) => { if (live) { setVoice(pickVoice(v)); setVoiceKnown(true); } }).catch(() => { if (live) setVoiceKnown(true); });
    return () => { live = false; void Speech.stop(); };
  }, []);
  const stop = useCallback(() => { run.current += 1; if (timer.current) clearTimeout(timer.current); if (tick.current) clearInterval(tick.current); void Speech.stop(); }, []);
  useEffect(() => stop, [stop]);
  const finish = useCallback(() => { stop(); setPlaying(false); setDone(true); setWithin(1); if (!fired.current) { fired.current = true; onDone?.(); } }, [stop, onDone]);
  const playRef = useRef<(i: number) => void>(() => undefined);
  const play = useCallback((i: number) => {
    stop();
    const me = run.current;
    const scene = lesson.scenes[i];
    if (!scene) { finish(); return; }
    setIdx(i); setWithin(0); setPlaying(true); setStarted(true); setDone(false);
    const est = sceneMs(scene, speed);
    const t0 = Date.now();
    tick.current = setInterval(() => { if (run.current === me) setWithin(Math.min(0.98, (Date.now() - t0) / est)); }, 200);
    const next = () => { if (run.current !== me) return; if (i + 1 < n) playRef.current(i + 1); else finish(); };
    if (voiceOn && voice) {
      const after = () => { if (run.current === me) { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(next, 350); } };
      Speech.speak(words(scene), { voice: voice.identifier, language: voice.language, rate: speed, onDone: after, onError: after });
      // a voice that never ends: move on after twice the reading time
      timer.current = setTimeout(next, est * 2 + 2000);
    } else timer.current = setTimeout(next, est);
  }, [stop, finish, lesson.scenes, n, speed, voiceOn, voice]);
  // a new speed or the voice turned on or off restarts the scene playing, with the new setting
  const restart = useRef(-1);
  useEffect(() => {
    playRef.current = play;
    if (restart.current < 0) return;
    const i = restart.current; restart.current = -1;
    const t = setTimeout(() => playRef.current(i), 0);
    return () => clearTimeout(t);
  }, [play]);
  const pause = () => { stop(); setPlaying(false); };
  const toggle = () => (playing ? pause() : play(done ? 0 : idx));
  const go = (i: number) => { const j = Math.max(0, Math.min(n - 1, i)); if (playing) play(j); else { stop(); setIdx(j); setWithin(0); setStarted(true); setDone(false); } };
  const nextScene = () => { if (idx + 1 < n) go(idx + 1); else finish(); };
  const scene = lesson.scenes[idx]!;
  const pc = Math.round((done ? 1 : Math.min(1, (idx + within) / Math.max(1, n))) * 100);
  const label = playing ? 'Pause' : done ? 'Replay' : started ? 'Resume' : 'Play';
  return (
    <View testID={testId} accessibilityLabel={`Lesson video: ${lesson.title}`} style={{ marginBottom: space.md }}>
      <View style={{ backgroundColor: color.black, borderRadius: radius.md, padding: space.lg, minHeight: 220, justifyContent: 'center' }}>
        {!started ? (
          <View>
            <Text style={[type.eyebrow, { marginBottom: space.xs }]}>Lesson</Text>
            <Text style={[type.h2, { color: color.white, marginTop: 0 }]}>{lesson.title}</Text>
            <Text style={[type.small, { color: color.quiet, marginTop: space.xs }]}>{n} scenes · about {Math.max(1, Math.round(lesson.scenes.reduce((s, x) => s + sceneMs(x), 0) / 60000))} min</Text>
          </View>
        ) : <Appear key={`${idx}-${done}`}><SceneView scene={scene} admin={admin} /></Appear>}
      </View>
      <Text testID={`${testId}-caption`} style={[type.body, { marginTop: space.sm }]}>{started ? words(scene) : 'Press Play. The lesson is narrated by your phone\'s voice, with captions.'}</Text>
      <View accessibilityRole="progressbar" accessibilityLabel="Lesson progress" accessibilityValue={{ min: 0, max: 100, now: pc }} testID={`${testId}-progress`} style={{ height: 4, backgroundColor: color.track, borderRadius: 2, marginVertical: space.sm }}>
        <View style={{ width: `${pc}%`, height: 4, backgroundColor: color.red, borderRadius: 2 }} />
      </View>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label={label} onPress={toggle} testID={`${testId}-play`} />
        <Button label="Back" variant="ghost" onPress={() => go(idx - 1)} disabled={idx === 0} hint={idx === 0 ? 'This is the first step' : undefined} />
        <Button label="Next" variant="outline" onPress={nextScene} testID={`${testId}-next`} />
        <Button label="Replay" variant="outline" onPress={() => play(0)} testID={`${testId}-replay`} />
      </Row>
      <Choice label="Speed" value={speed} options={SPEEDS.map((s) => ({ v: s as number, l: `${s}x` }))} onChange={(s) => { if (playing) restart.current = idx; setSpeed(s); }} testID={`${testId}-speed`} />
      {voice ? <Button label={voiceOn ? 'Voice on' : 'Voice off'} variant="outline" onPress={() => { if (playing) restart.current = idx; setVoiceOn((v) => !v); }} /> : null}
      <View testID={`${testId}-scene`}><Small>Scene {idx + 1} of {n}{voiceKnown && (!voice || !voiceOn) ? ' · captions only' : ''}</Small></View>
    </View>
  );
}

const W = { color: color.white } as const;
function SceneView({ scene, admin }: { scene: Scene; admin: boolean }) {
  const v = scene.visual;
  const head = (t: string) => <Text style={[type.h3, W, { marginBottom: space.sm }]}>{t}</Text>;
  const item = (t: string, k: number, mark = '•') => <Text key={k} style={[type.body, W, { marginBottom: space.xs }]}>{mark} {t}</Text>;
  const img = (src: string, alt: string, w: number, h: number) => <Image source={{ uri: siteUrl(src) }} accessibilityLabel={alt} style={{ width: '100%', aspectRatio: w && h ? w / h : 1.6, borderRadius: radius.sm, backgroundColor: color.ink }} contentFit="contain" />;
  return (
    <View>
      <Text style={[type.eyebrow, { marginBottom: space.sm }]}>{scene.caption}</Text>
      {v.kind === 'title' && <><Text style={[type.h1, W]}>{v.heading}</Text>{v.text ? <Text style={[type.lead, { color: color.quiet }]}>{v.text}</Text> : null}</>}
      {v.kind === 'rule' && <View style={{ borderLeftWidth: 4, borderLeftColor: v.tone === 'warn' ? color.warnOnInk : color.okOnInk, paddingLeft: space.md }}>{head(v.heading)}<Text style={[type.body, W]}>{v.text}</Text></View>}
      {(v.kind === 'list' || v.kind === 'steps') && <>{head(v.heading)}{v.items.map((x, i) => item(x, i, v.kind === 'steps' ? `${i + 1}.` : '•'))}</>}
      {v.kind === 'money' && <>{head(v.heading)}{v.rows.map(([k, x], i) => <Row key={i} style={{ justifyContent: 'space-between' }}><Text style={[type.body, W]}>{k}</Text><Text style={[type.body, W]}>{x}</Text></Row>)}
        {v.total ? <Row style={{ justifyContent: 'space-between', marginTop: space.sm }}><Text style={[type.h3, W]}>{v.total[0]}</Text><Text style={[type.h3, W]}>{v.total[1]}</Text></Row> : null}</>}
      {v.kind === 'chat' && v.lines.map((l, i) => <Text key={i} style={[type.body, W, { marginBottom: space.xs }]}><Text style={{ fontFamily: font.semi }}>{l.who}: </Text>{l.text}</Text>)}
      {v.kind === 'shot' && <>{head(v.heading)}{v.img ? img(shotSrc(v.img), `${v.heading}: the screen in the guide`, 16, 10) : null}
        {v.text ? <Text style={[type.small, { color: color.quiet, marginTop: space.xs }]}>{v.text}</Text> : null}
        <Button label="Open this page of the guide" variant="outline" testID="scene-guide-link" onPress={() => void Linking.openURL(siteUrl(guideHref(v.guide, admin)))} /></>}
      {v.kind === 'pic' && <>{head(v.heading)}{img(v.src, v.alt, v.w, v.h)}{v.pins?.map((p) => <Text key={p.n} style={[type.small, { color: color.quiet }]}>{p.n}. {p.label}</Text>)}{v.text ? <Text style={[type.small, { color: color.quiet }]}>{v.text}</Text> : null}</>}
      {v.kind === 'compare' && <>{head(v.heading)}
        <Badge label="Good" tone="ok" />{img(v.good.src, v.alt, v.good.w, v.good.h)}<Text style={[type.small, { color: color.quiet, marginBottom: space.sm }]}>{v.good.text}</Text>
        <Badge label="Not good" tone="red" />{img(v.bad.src, v.alt, v.bad.w, v.bad.h)}<Text style={[type.small, { color: color.quiet }]}>{v.bad.text}</Text>
        <Text style={[type.small, { color: color.quiet, marginTop: space.xs }]}>Example pictures from the sample cars.</Text></>}
      {v.kind === 'flow' && <>{head(v.heading)}{v.steps.map((s, i) => <Text key={i} accessibilityLabel={`${i + 1}. ${s.label}`} style={[type.body, W, { marginBottom: space.xs }]}>{i > 0 ? '↓ ' : ''}{s.label}</Text>)}</>}
      {v.kind === 'dodont' && <>{head(v.heading)}{v.pairs.map((p, i) => <View key={i} style={{ marginBottom: space.sm }}><Text style={[type.body, { color: color.okOnInk }]}>✓ Do {p.do}</Text><Text style={[type.body, { color: color.redOnInk }]}>✗ Do not {p.dont}</Text></View>)}</>}
      {v.kind === 'icons' && <>{head(v.heading)}{v.items.map((x, i) => item(x.text, i, '✓'))}</>}
    </View>
  );
}
