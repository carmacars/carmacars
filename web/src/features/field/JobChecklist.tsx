'use client';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { fieldAct } from '@/server/actions/field';
import { preparePhoto } from './queue';
import { outbox, sendPhotos, useOutbox } from '@/features/uploads/outbox';
import type { Answer, FieldJob, JobChecklistData, Step } from './types';
import { FdIcon } from './icons';
import { SpeakButton } from '@/features/dictation/SpeakButton';

// The checklist of a detail, photo shoot, tracker install or removal, registry run, recovery, other job, or
// a re-shoot (06-field.md section 7; migration 0033): one card per step, each answer saved to the server as
// it is given (a phone that dies loses nothing), photos through the same upload queue as the handover. Done
// is refused until every required step is answered; a Problem becomes a task for Fleet.
const nice = (s: string) => s.replace(/_/g, ' ');

export function JobChecklist({ j, listing }: { j: FieldJob; listing?: ReactNode }) {
  const c = j.checklist as JobChecklistData;
  const jobId = j.job.id;
  const router = useRouter();
  // REQ-1370: every photo is sent in the background (features/uploads); a step and Done wait for them, never the person
  const box = useOutbox();
  const group = `job:${jobId}`;
  const jobs = box.group(group);
  const onWay = jobs.filter((x) => x.state !== 'done' && !(x.state === 'failed' && !x.retry));
  const refused = jobs.find((x) => x.state === 'failed' && !x.retry);
  // photos still being made ready on this phone: Done waits that moment
  const [preparing, setPreparing] = useState(0);
  const tagged = (tag: string) => jobs.filter((x) => x.args.tag === tag && !(x.state === 'failed' && !x.retry));
  const [a, setA] = useState<Record<string, Answer>>(c.answers ?? {});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  // what the server holds, once the page is read again (a photo that arrived is written on its step)
  const fromServer = JSON.stringify(c.answers ?? {});
  const [seenServer, setSeenServer] = useState(fromServer);
  if (seenServer !== fromServer) { setSeenServer(fromServer); setA((x) => ({ ...x, ...(JSON.parse(fromServer) as Record<string, Answer>) })); }
  const later = (answers: Record<string, Answer>, done: boolean) => {
    // Done already pressed stays pressed when another photo is added
    const pressed = done || (outbox.waiting(group)?.args as { done?: boolean } | undefined)?.done === true;
    return outbox.finishWhenSent({ group, kind: 'job-photos', args: { job: jobId, done: pressed, answers }, label: pressed ? 'The job' : 'The job\'s photos', href: window.location.pathname });
  };
  const save = async (key: string, v: Answer) => {
    const next = { ...a, [key]: { ...a[key], ...v } };
    setA(next);
    const r = await fieldAct('checklist_save', { job: jobId, answers: { [key]: next[key] } });
    if (!r.ok) setMsg({ ok: false, text: r.message });
  };
  const put = async (tag: string, files: File[], fields: (p: { width: number; height: number; flags: string[] }) => Record<string, string>) => {
    setPreparing((n) => n + 1);
    for (const f of files) {
      const p = await preparePhoto(f);
      sendPhotos(group, [new File([p.blob], f.name || 'photo.jpg', { type: p.blob.type || 'image/jpeg' })], '/api/field/upload',
        { job: jobId, tag, ready: '1', taken_at: new Date().toISOString(), width: String(p.width), height: String(p.height), flags: JSON.stringify(p.flags), ...fields(p) });
    }
    await later(a, false);
    setPreparing((n) => n - 1);
  };
  const addPhotos = (s: Step, files: FileList | null) => {
    const all = Array.from(files ?? []);
    if (all.length) void put(`step:${s.key}`, all, () => ({ seq: '500', shot: s.key, mode: 'raw' }));
  };
  const shot = (seq: number, name: string, file: File | undefined, reshoot: boolean) => {
    if (!file) return;
    const tag = `${reshoot ? 'reshoot' : 'shot'}:${name}`;
    // taken again: the earlier one leaves the queue
    for (const x of jobs) if (x.args.tag === tag && x.state !== 'sending') void box.remove(x.id);
    void put(tag, [file], () => ({ seq: String(reshoot ? 600 + seq : seq), shot: name, mode: reshoot ? 'raw' : 'photo' }));
  };
  const done = () => start(async () => {
    setMsg(null);
    if (outbox.unsent(group) || outbox.waiting(group)) {
      await later(a, true);
      setMsg({ ok: true, text: 'This is marked done by itself when the photos arrive. Keep the site open; you can go on.' });
      return;
    }
    const r = await fieldAct<{ problems: number }>('complete_job', { job: jobId });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    await outbox.clear(group);
    setMsg({ ok: true, text: r.data.problems ? 'Done. Fleet has your problem notes.' : 'Done.' });
    router.refresh();
  });

  // a step counts as answered once it has a value or a photo (the server decides what is still missing)
  const isAnswered = (s: Step) => Boolean(a[s.key]?.v || a[s.key]?.photos?.length || tagged(`step:${s.key}`).length);
  const answered = c.steps.filter(isAnswered).length;
  const body = (s: Step) => {
    const v = a[s.key] ?? {};
    switch (s.type) {
      case 'tick': case 'rules':
        return (<>
          {s.text && <p className="pt-note small">{s.text}</p>}
          <div className="fd-pick" role="radiogroup" aria-label={s.label}>
            <button type="button" className={`btn ${v.v === 'ok' ? 'btn--primary' : 'btn--ghost'}`} aria-pressed={v.v === 'ok'} onClick={() => void save(s.key, { v: 'ok' })} data-testid={`ck-${s.key}-ok`}>{s.type === 'rules' ? 'I have read this' : 'OK'}</button>
            {s.type === 'tick' && <button type="button" className={`btn ${v.v === 'problem' ? 'btn--primary adm-btn--danger' : 'btn--ghost'}`} aria-pressed={v.v === 'problem'} onClick={() => void save(s.key, { v: 'problem' })} data-testid={`ck-${s.key}-problem`}>Problem</button>}
          </div>
          {v.v === 'problem' && <label className="field"><span className="label">What is wrong{s.stop ? ' (tell Fleet before you go on)' : ''}</span>
            <SpokenNote k={`${s.key}-note`} init={v.note ?? ''} save={(t) => void save(s.key, { note: t })} line /></label>}
        </>);
      case 'choice':
        return <div className="fd-pick fd-pick--stack" role="radiogroup" aria-label={s.label}>{(s.options ?? []).map(([k, l]) => (
          <button key={k} type="button" className={`btn ${v.v === k ? 'btn--primary' : 'btn--ghost'}`} aria-pressed={v.v === k} onClick={() => void save(s.key, { v: k })} data-testid={`ck-${s.key}-${k}`}>{l}</button>))}</div>;
      case 'text': case 'serial': case 'number':
        return <label className="field"><span className="label">{s.type === 'serial' ? 'Serial number' : s.type === 'number' ? 'Value' : 'Your note'}</span>
          {s.type === 'text' ? <SpokenNote k={s.key} init={v.v ?? ''} save={(t) => void save(s.key, { v: t })} />
            : <input className="input fd-big" inputMode={s.type === 'number' ? 'numeric' : undefined} autoCapitalize="characters" defaultValue={v.v ?? ''} onBlur={(e) => void save(s.key, { v: e.target.value.trim() })} data-testid={`ck-${s.key}`} />}</label>;
      case 'photos':
        return (<>
          <p className="small">{(v.photos ?? []).length} photo(s) sent{tagged(`step:${s.key}`).some((x) => x.state !== 'done') ? `, ${tagged(`step:${s.key}`).filter((x) => x.state !== 'done').length} sending` : ''}{s.min ? `; at least ${s.min}` : ''}.</p>
          <label className="btn btn--ghost fd-wide">Add photos
            <input className="vh" type="file" accept={PHOTO_ACCEPT} multiple data-testid={`ck-${s.key}-photo`} onChange={(e) => { addPhotos(s, e.target.files); e.target.value = ''; }} /></label>
        </>);
      case 'shots':
        return <ul className="fd-shots">{j.shots.map((x) => {
          const have = (j.report?.photos ?? []).some((p) => p.shot === x.shot) || tagged(`shot:${x.shot}`).length > 0;
          return <li key={x.shot}><span>{have ? '✓ ' : ''}{nice(x.shot)}</span>
            <label className="btn btn--ghost btn--sm">{have ? 'Retake' : 'Take'}<input className="vh" type="file" accept={PHOTO_ACCEPT} data-testid={`ck-shot-${x.shot}`} onChange={(e) => { shot(x.seq, x.shot, e.target.files?.[0], false); e.target.value = ''; }} /></label></li>;
        })}</ul>;
      case 'reshoot':
        return <ul className="fd-shots">{(c.reshoot?.shots ?? []).map((x) => (
          <li key={x.shot}><span>{x.done ? '✓ ' : ''}{nice(x.shot)}{x.guide ? <span className="xs muted"> · {x.guide}</span> : null}</span>
            <label className="btn btn--ghost btn--sm">{tagged(`reshoot:${x.shot}`).length ? 'Sending' : x.done ? 'Retake' : 'Take'}<input className="vh" type="file" accept={PHOTO_ACCEPT} data-testid={`ck-reshoot-${x.shot}`} onChange={(e) => { shot(x.seq, x.shot, e.target.files?.[0], true); e.target.value = ''; }} /></label></li>))}</ul>;
      case 'listing':
        return listing ?? null;
      default:
        return null;
    }
  };

  return (
    <div className="stack" data-testid="job-checklist">
      <div className="fd-upload" aria-hidden="true"><div className="fd-meter"><span style={{ width: `${Math.round((answered / Math.max(1, c.steps.length)) * 100)}%` }} /></div></div>
      <p className="fd-upload__line">{answered} of {c.steps.length} steps answered</p>
      {c.steps.map((s, i) => (
        <section key={s.key} className={`fd-card fd-ckstep${isAnswered(s) ? ' is-done' : ''}`} aria-labelledby={`ck-${s.key}-t`}>
          <p className="fd-ckstep__n">{isAnswered(s) ? <span className="fd-shot__ok" aria-hidden="true"><FdIcon name="check" /></span> : null}Step {i + 1} of {c.steps.length}{s.required ? '' : ', optional'}</p>
          <h2 className="fd-ckstep__h" id={`ck-${s.key}-t`}>{s.label}</h2>
          {s.help && <p className="small muted">{s.help}</p>}
          {body(s)}
        </section>
      ))}
      {onWay.length > 0 && <p className="small" role="status">{onWay.length} photo(s) sending: carry on.</p>}
      {refused && <p className="alert alert--error small" role="alert"><span>{refused.error} Take it again, or remove it at the bottom of the screen.</span></p>}
      {c.missing.length > 0 && <p className="small muted">Still to do: {c.missing.join('; ')}.</p>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <button type="button" className="btn btn--primary fd-wide fd-sticky" disabled={pending || preparing > 0} onClick={done} data-testid="job-complete">{pending ? 'Finishing' : 'Done: complete the job'}</button>
    </div>
  );
}

/** REQ-884: a checklist note typed or spoken (the voice button adds the words and saves them, as leaving the box does). */
function SpokenNote({ k, init, save, line = false }: { k: string; init: string; save: (t: string) => void; line?: boolean }) {
  const [t, setT] = useState(init);
  return (<>
    {line ? <input className="input" value={t} onChange={(e) => setT(e.target.value)} onBlur={() => save(t)} data-testid={`ck-${k}`} />
      : <textarea className="textarea" value={t} onChange={(e) => setT(e.target.value)} onBlur={() => save(t)} data-testid={`ck-${k}`} />}
    <SpeakButton value={t} onText={(x) => { setT(x); save(x); }} max={2000} testId={`ck-${k}-speak`} />
  </>);
}
