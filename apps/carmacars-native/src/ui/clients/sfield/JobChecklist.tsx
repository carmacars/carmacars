import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { color, motion, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, Card, Field, Notice, Small, useReducedMotion } from '@/ui/kit';
import { Nodes } from '@/ui/screen/render';
import { nodesOf } from '@/ui/screen/registry';
import type { ClientComp } from '../types';
import { useJobPhotos } from '@/photo-queue';
import { FdIcon, failed, PhotosWaiting, useField, useJobPhoto } from './parts';

// web/src/features/field/JobChecklist.tsx: the checklist of a detail, photo shoot, tracker install or removal, registry run,
// recovery, other job, or a re-shoot. One card per step, each answer saved to the server as it is given (a phone that dies
// loses nothing), photos to the job's report as they are taken. Done is refused until every required step is answered; a
// Problem becomes a task for Fleet.
interface Step { key: string; type: 'tick' | 'rules' | 'choice' | 'text' | 'number' | 'serial' | 'photos' | 'shots' | 'listing' | 'reshoot'; label: string; help?: string; text?: string; required?: boolean; min?: number; stop?: boolean; options?: Array<[string, string]> }
interface Answer { v?: string; note?: string; photos?: string[] }
interface Checklist { steps: Step[]; answers: Record<string, Answer>; missing: string[]; reshoot: { shots: Array<{ seq: number; shot: string; guide: string | null; done: boolean }> } | null }
interface Job { job: { id: string }; shots: Array<{ seq: number; shot: string }>; report: { photos: Array<{ shot: string }> } | null; checklist: Checklist }
const nice = (s: string) => s.replace(/_/g, ' ');

export const JobChecklist: ClientComp<{ j: Job; listing?: unknown }> = ({ p: { j, listing }, ctx }) => {
  const c = j.checklist;
  const jobId = j.job.id;
  const { act } = useField();
  const shoot = useJobPhoto();
  const q = useJobPhotos(jobId);
  const reduce = useReducedMotion();
  const [a, show] = useState<Record<string, Answer>>(c.answers ?? {});
  // the newest answers, also for a photo that took a while to arrive
  const latest = useRef(a);
  const setA = (next: Record<string, Answer>) => { latest.current = next; show(next); };
  const fromServer = JSON.stringify(c.answers ?? {});
  useEffect(() => { setA({ ...latest.current, ...(JSON.parse(fromServer) as Record<string, Answer>) }); }, [fromServer]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const save = async (key: string, v: Answer) => {
    const next = { ...latest.current, [key]: { ...latest.current[key], ...v } };
    setA(next);
    const r = await act('checklist_save', { job: jobId, answers: { [key]: next[key] } });
    if (!r.ok) setMsg({ ok: false, text: failed(r) });
  };
  const addPhoto = async (s: Step) => {
    setBusy(s.key);
    const r = await shoot(jobId, { seq: 500, shot: s.key, mode: 'raw' });
    setBusy(null);
    if (!r.ok) { if (r.message) setMsg({ ok: false, text: r.message }); return; }
    await save(s.key, { photos: [...(latest.current[s.key]?.photos ?? []), r.key] });
  };
  const shot = async (seq: number, name: string, reshoot: boolean) => {
    setBusy(name);
    const r = await shoot(jobId, { seq: reshoot ? 600 + seq : seq, shot: name, mode: reshoot ? 'raw' : 'photo' });
    if (!r.ok) { setBusy(null); if (r.message) setMsg({ ok: false, text: r.message }); return; }
    if (reshoot) {
      const x = await act('reshoot_photo', { job: jobId, shot: name, bucket: 'condition-photos', path: r.key });
      setBusy(null);
      if (!x.ok) { setMsg({ ok: false, text: failed(x) }); return; }
      ctx.reload();
    } else setBusy(null);
  };
  const done = async () => {
    setMsg(null);
    const left = q.waiting.length;
    if (busy || left) { setMsg({ ok: false, text: `Wait for the photos to finish sending (${left || 1} left).` }); return; }
    setPending(true);
    const r = await act<{ problems: number }>('complete_job', { job: jobId });
    setPending(false);
    if (!r.ok) { setMsg({ ok: false, text: failed(r) }); return; }
    setMsg({ ok: true, text: r.data.problems ? 'Done. Fleet has your problem notes.' : 'Done.' });
    ctx.reload();
  };

  const isAnswered = (s: Step) => Boolean(a[s.key]?.v || a[s.key]?.photos?.length);
  const answered = c.steps.filter(isAnswered).length;
  const pct = Math.round((answered / Math.max(1, c.steps.length)) * 100);
  const bar = useRef(new Animated.Value(pct)).current;
  useEffect(() => { if (reduce) { bar.setValue(pct); return; } Animated.timing(bar, { toValue: pct, duration: motion.slow, useNativeDriver: false }).start(); }, [pct, reduce, bar]);

  const pick = (s: Step, v: string, label: string, tid: string, danger = false) => (
    <Button key={v} label={label} variant={a[s.key]?.v === v ? (danger ? 'dark' : 'primary') : 'outline'} onPress={() => void save(s.key, { v })} testID={tid} />);
  const typed = (s: Step, label: string, multiline: boolean, keyboard: 'default' | 'number-pad') => (
    <Field label={label} value={drafts[s.key] ?? a[s.key]?.v ?? ''} multiline={multiline} keyboardType={keyboard} autoCapitalize={s.type === 'text' ? 'sentences' : 'characters'} testID={`ck-${s.key}`}
      onChangeText={(x) => setDrafts((d) => ({ ...d, [s.key]: x }))} onBlur={() => { const x = drafts[s.key]; if (x !== undefined) void save(s.key, { v: s.type === 'text' ? x : x.trim() }); }} />);
  const shotRow = (key: string, words: string, has: boolean, guide: string | null, onPress: () => void, tid: string, sending: boolean) => (
    <View key={key} style={st.shot}>
      <Text style={[type.body, { flex: 1 }]}>{has ? '✓ ' : ''}{words}{guide ? <Text style={type.small}> · {guide}</Text> : null}</Text>
      <Button label={sending ? 'Sending' : has ? 'Retake' : 'Take'} variant="outline" busy={sending} onPress={onPress} testID={tid} style={{ marginBottom: 0, minHeight: TOUCH }} />
    </View>);

  const body = (s: Step) => {
    const v = a[s.key] ?? {};
    switch (s.type) {
      case 'tick': case 'rules':
        return (<>
          {s.text ? <Small style={{ marginBottom: space.sm }}>{s.text}</Small> : null}
          <View accessibilityRole="radiogroup" accessibilityLabel={s.label}>
            {pick(s, 'ok', s.type === 'rules' ? 'I have read this' : 'OK', `ck-${s.key}-ok`)}
            {s.type === 'tick' ? pick(s, 'problem', 'Problem', `ck-${s.key}-problem`, true) : null}
          </View>
          {v.v === 'problem' ? <Field label={`What is wrong${s.stop ? ' (tell Fleet before you go on)' : ''}`} defaultValue={v.note ?? ''} onEndEditing={(e) => void save(s.key, { note: e.nativeEvent.text })} /> : null}
        </>);
      case 'choice':
        return <View accessibilityRole="radiogroup" accessibilityLabel={s.label}>{(s.options ?? []).map(([k, l]) => pick(s, k, l, `ck-${s.key}-${k}`))}</View>;
      case 'text': return typed(s, 'Your note', true, 'default');
      case 'serial': return typed(s, 'Serial number', false, 'default');
      case 'number': return typed(s, 'Value', false, 'number-pad');
      case 'photos':
        return (<>
          <Small>{(v.photos ?? []).length} photo(s) sent{s.min ? `; at least ${s.min}` : ''}.</Small>
          <Button label={busy === s.key ? 'Sending' : 'Take a photo'} variant="outline" busy={busy === s.key} onPress={() => void addPhoto(s)} testID={`ck-${s.key}-photo`} />
        </>);
      case 'shots':
        return <View>{j.shots.map((x) => shotRow(x.shot, nice(x.shot), (j.report?.photos ?? []).some((ph) => ph.shot === x.shot) || q.has(x.shot, x.seq), null, () => void shot(x.seq, x.shot, false), `ck-shot-${x.shot}`, busy === x.shot))}</View>;
      case 'reshoot':
        return <View>{(c.reshoot?.shots ?? []).map((x) => shotRow(x.shot, nice(x.shot), x.done, x.guide, () => void shot(x.seq, x.shot, true), `ck-reshoot-${x.shot}`, busy === x.shot))}</View>;
      case 'listing':
        return listing ? <Nodes nodes={nodesOf(listing)} /> : null;
      default:
        return null;
    }
  };

  return (
    <View testID="job-checklist">
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={st.track}><Animated.View style={[st.fill, { width: bar.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }) }]} /></View>
      <Text style={[type.small, { marginBottom: space.md }]}>{answered} of {c.steps.length} steps answered</Text>
      {c.steps.map((s, i) => (
        <Card key={s.key} style={isAnswered(s) ? { borderColor: color.ok } : undefined}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            {isAnswered(s) ? <View style={st.ok}><FdIcon name="check" size={14} tint={color.white} /></View> : null}
            <Text style={type.label}>Step {i + 1} of {c.steps.length}{s.required ? '' : ', optional'}</Text>
          </View>
          <Text accessibilityRole="header" style={[type.h3, { marginVertical: space.xs }]}>{s.label}</Text>
          {s.help ? <Small style={{ marginBottom: space.sm }}>{s.help}</Small> : null}
          {body(s)}
        </Card>))}
      <PhotosWaiting job={jobId} />
      {c.missing.length > 0 ? <Small>Still to do: {c.missing.join('; ')}.</Small> : null}
      {msg ? <Appear><Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice></Appear> : null}
      <Button label={pending ? 'Finishing' : 'Done: complete the job'} busy={pending} onPress={() => void done()} testID="job-complete" />
    </View>
  );
};

const st = StyleSheet.create({
  track: { height: 8, borderRadius: radius.pill, backgroundColor: color.track, overflow: 'hidden', marginBottom: space.xs },
  fill: { height: 8, borderRadius: radius.pill, backgroundColor: color.ok },
  ok: { width: 20, height: 20, borderRadius: 10, backgroundColor: color.ok, alignItems: 'center', justifyContent: 'center' },
  shot: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: TOUCH, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, paddingVertical: space.xs }
});
