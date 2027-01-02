import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { color, motion, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, Card, Field, Notice, Small, useReducedMotion } from '@/ui/kit';
import { Nodes } from '@/ui/screen/render';
import { nodesOf } from '@/ui/screen/registry';
import type { ClientComp } from '../types';
import { finishWhenSent, forgetGroup, NOT_KEPT, picking, queueFile, queuePhoto, saveOf, useGroup, useSaved } from '@/photo-queue';
import type { UploadFile } from '@/api/client';
import { photoProblem, takePhoto } from '@/native';
import { pickMedia } from '@/ui/account/media';
import { FdIcon, failed, PhotosWaiting, useField } from './parts';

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
  const group = useGroup(jobId);
  const reduce = useReducedMotion();
  const [a, show] = useState<Record<string, Answer>>(c.answers ?? {});
  // the newest answers, also for a photo that took a while to arrive
  const latest = useRef(a);
  const setA = (next: Record<string, Answer>) => { latest.current = next; show(next); };
  const fromServer = JSON.stringify(c.answers ?? {});
  useEffect(() => { setA({ ...latest.current, ...(JSON.parse(fromServer) as Record<string, Answer>) }); }, [fromServer]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const save = async (key: string, v: Answer) => {
    const next = { ...latest.current, [key]: { ...latest.current[key], ...v } };
    setA(next);
    const r = await act('checklist_save', { job: jobId, answers: { [key]: next[key] } });
    if (!r.ok) setMsg({ ok: false, text: failed(r) });
  };
  // REQ-1370: every photo is kept at once and sent in the background (src/photo-queue.ts); a step and Done wait for them
  const tagged = (tag: string) => [...group.waiting, ...group.refused].filter((x) => x.fields.tag === tag && !x.error);
  // Done already pressed stays pressed when more photos are added
  const later = (done: boolean) => finishWhenSent(jobId, 'job-photos', { job: jobId, done: done || saveOf(jobId)?.args.done === true, answers: latest.current }, 'The job');
  useSaved(jobId, (f) => { setMsg({ ok: true, text: f.args.done ? 'Done.' : 'Photos saved.' }); ctx.reload(); });
  const keep = async (tag: string, seq: number, name: string, mode: 'raw' | 'photo', f: UploadFile, fields: Record<string, string> = {}) => {
    const p = { job: jobId, seq, shot: name, fields: { tag, ...(mode === 'raw' ? { as: 'raw' } : {}), ...fields } };
    // a step takes several; a retake of a shot takes the earlier one's place
    const ok = tag.startsWith('step:') ? await queueFile(p, f) : await queuePhoto(p, f);
    if (!ok) setMsg({ ok: false, text: NOT_KEPT });
    return ok;
  };
  const addPhoto = async (s: Step, library?: boolean) => {
    let files: UploadFile[] = [];
    if (library) { const r = await pickMedia(20, false); if (!r.ok) { if (r.message) setMsg({ ok: false, text: r.message }); return; } files = r.files; }
    else { const r = await takePhoto(); if (!r.ok) { const why = photoProblem(r); if (why) setMsg({ ok: false, text: why }); return; } files = [r.shot]; }
    await picking(jobId, async () => {
      let some = false;
      for (const f of files) { if (!(await keep(`step:${s.key}`, 500, s.key, 'raw', f))) break; some = true; }
      // also when one could not be kept: those before it go on their step
      if (some) later(false);
    });
  };
  const shot = async (seq: number, name: string, reshoot: boolean) => {
    const r = await takePhoto();
    if (!r.ok) { const why = photoProblem(r); if (why) setMsg({ ok: false, text: why }); return; }
    await picking(jobId, async () => { if (await keep(`${reshoot ? 'reshoot' : 'shot'}:${name}`, reshoot ? 600 + seq : seq, name, reshoot ? 'raw' : 'photo', r.shot,
      { taken_at: r.shot.takenAt, width: String(r.shot.width), height: String(r.shot.height) })) later(false); });
  };
  const done = async () => {
    setMsg(null);
    if (group.waiting.length || group.save) { later(true); setMsg({ ok: true, text: 'This is marked done by itself when the photos arrive. Keep the app open; you can go on.' }); return; }
    setPending(true);
    const r = await act<{ problems: number }>('complete_job', { job: jobId });
    setPending(false);
    if (!r.ok) { setMsg({ ok: false, text: failed(r) }); return; }
    forgetGroup(jobId);
    setMsg({ ok: true, text: r.data.problems ? 'Done. Fleet has your problem notes.' : 'Done.' });
    ctx.reload();
  };

  const isAnswered = (s: Step) => Boolean(a[s.key]?.v || a[s.key]?.photos?.length || tagged(`step:${s.key}`).length);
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
          <Small>{(v.photos ?? []).length} photo(s) sent{tagged(`step:${s.key}`).some((x) => group.waiting.includes(x)) ? ', more sending' : ''}{s.min ? `; at least ${s.min}` : ''}.</Small>
          <Button label="Take a photo" variant="outline" onPress={() => void addPhoto(s)} testID={`ck-${s.key}-photo`} />
          <Button label="From your photos" variant="outline" onPress={() => void addPhoto(s, true)} testID={`ck-${s.key}-pick`} />
        </>);
      case 'shots':
        return <View>{j.shots.map((x) => shotRow(x.shot, nice(x.shot), (j.report?.photos ?? []).some((ph) => ph.shot === x.shot) || group.has(x.shot, x.seq), null, () => void shot(x.seq, x.shot, false), `ck-shot-${x.shot}`, false))}</View>;
      case 'reshoot':
        return <View>{(c.reshoot?.shots ?? []).map((x) => shotRow(x.shot, nice(x.shot), x.done, x.guide, () => void shot(x.seq, x.shot, true), `ck-reshoot-${x.shot}`, tagged(`reshoot:${x.shot}`).length > 0))}</View>;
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
      <Button label={pending ? 'Finishing' : 'Done: complete the job'} busy={pending} disabled={group.adding} onPress={() => void done()} testID="job-complete" />
    </View>
  );
};

const st = StyleSheet.create({
  track: { height: 8, borderRadius: radius.pill, backgroundColor: color.track, overflow: 'hidden', marginBottom: space.xs },
  fill: { height: 8, borderRadius: radius.pill, backgroundColor: color.ok },
  ok: { width: 20, height: 20, borderRadius: 10, backgroundColor: color.ok, alignItems: 'center', justifyContent: 'center' },
  shot: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: TOUCH, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, paddingVertical: space.xs }
});
