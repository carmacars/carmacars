'use client';
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { staffRead } from '@/server/actions/staff-tools';
import { ScenePlayer } from './ScenePlayer';
import type { Lesson, Scene } from './model';
import { LESSON_BITRATE, LESSON_FPS, LESSON_H, LESSON_MAX_BYTES, LESSON_FONTS, LESSON_W, drawLesson, lessonImages, pickMime, playedEnough, timeline } from './video';

// Release 37 (2301): an academy lesson as a real video file (MP4 or WebM), stored once for everyone. Since r50 hotfix 2
// (5260, REQ-154) the academy-videos job renders every lesson without a current video on the server (a new or changed
// lesson), and the lesson page plays it (LessonPlayer). An Admin can still render the missing ones in this browser now
// (RenderAllVideos) instead of waiting for the job.
type Video = { id: string; mime: string; seconds: number; bytes: number; at: string } | null;
type Row = { lesson: string; title: string; scenes: Scene[]; video: Video };
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;

/** 2990: the lesson's guide screenshots, loaded before recording (one that fails to load is left out: the scene keeps its words). */
async function loadImages(scenes: Scene[]): Promise<Map<string, HTMLImageElement>> {
  const out = new Map<string, HTMLImageElement>();
  await Promise.all(lessonImages(scenes).map((src) => new Promise<void>((res) => {
    const im = new Image();
    im.onload = () => { out.set(src, im); res(); };
    im.onerror = () => res();
    im.src = src;
  })));
  return out;
}

/** Records a lesson on the given canvas (shown while it records) and saves it; resolves with the saved video list. */
async function recordAndSave(canvas: HTMLCanvasElement, row: { lesson: string; title: string; scenes: Scene[] }, onProgress: (p: number) => void): Promise<void> {
  const mime = pickMime((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t));
  if (!mime) throw new Error('This browser cannot record video: use Chrome, Edge or Safari on a computer.');
  canvas.width = LESSON_W; canvas.height = LESSON_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the video.');
  const tl = timeline(row.scenes);
  const images = await loadImages(row.scenes);
  // REQ-154: the brand's fonts as the page serves them (next/font names them), loaded before drawing
  const css = getComputedStyle(document.documentElement);
  const fonts = { display: css.getPropertyValue('--font-display').trim() || LESSON_FONTS.display, text: css.getPropertyValue('--font-text').trim() || LESSON_FONTS.text };
  await document.fonts.ready;
  drawLesson(ctx, row.title, row.scenes, tl, 0, images, fonts);
  const stream = canvas.captureStream(LESSON_FPS);
  const rec = new MediaRecorder(stream, { mimeType: mime.mime, videoBitsPerSecond: LESSON_BITRATE });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });
  rec.start(1000);
  const t0 = performance.now();
  await new Promise<void>((res) => {
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      drawLesson(ctx, row.title, row.scenes, tl, Math.min(t, tl.total - 0.001), images, fonts);
      onProgress(Math.min(1, t / tl.total));
      if (t >= tl.total) { res(); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  rec.stop();
  await stopped;
  stream.getTracks().forEach((t) => t.stop());
  const blob = new Blob(chunks, { type: mime.type });
  if (blob.size > LESSON_MAX_BYTES) throw new Error(`The video is ${mb(blob.size)}, over the 80 MB the site keeps.`);
  const fd = new FormData();
  fd.set('lesson', row.lesson); fd.set('seconds', String(tl.total)); fd.set('file', new File([blob], `lesson.${mime.ext}`, { type: mime.type }));
  const r = await fetch('/api/academy/video', { method: 'POST', body: fd });
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string };
  if (!r.ok || !j.ok) throw new Error(j.message ?? 'The video was not saved.');
}

/** r50 hotfix 2 (REQ-154): the lesson as its stored video, the same file for every staff member; the slideshow player
 *  shows at once, and stays while the lesson has no current video (the academy-videos job makes it) or when asked for.
 *  Watched counts once the video has played to its end with most of it seen (seeking to the end does not count). */
export function LessonPlayer({ lesson, onDone, testId = 'lesson-video', admin = false }: { lesson: Lesson; onDone?: () => void; testId?: string; admin?: boolean }) {
  const [video, setVideo] = useState<Video | undefined>(undefined);
  const [slides, setSlides] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => {
    void staffRead<{ lessons: Row[] }>('academy_videos', { lesson: lesson.id }).then((r) => { if (alive.current) setVideo(r.ok ? r.data.lessons[0]?.video ?? null : null); });
  }, [lesson.id]);
  // the slideshow at once while the read runs or when there is no video; the stored video replaces it once found
  if (!video || slides) return (
    <div className="stack">
      <ScenePlayer lesson={lesson} onDone={onDone} testId={testId.replace('lesson-video', 'player')} admin={admin} />
      {video && <p className="small"><button type="button" className="link" onClick={() => setSlides(false)} data-testid={`${testId}-back`}>Back to the video</button></p>}
    </div>);
  const src = `/api/academy/video?lesson=${lesson.id}`;
  const ended = (e: SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    const ranges = Array.from({ length: v.played.length }, (_, i) => [v.played.start(i), v.played.end(i)] as const);
    if (playedEnough(ranges, v.duration)) onDone?.();
  };
  return (
    <div className="stack" data-testid={testId}>
      <video src={src} controls playsInline preload="metadata" onEnded={ended} style={{ inlineSize: '100%', background: 'var(--black)', borderRadius: 'var(--r-2)' }} aria-label={`Lesson video: ${lesson.title}`} data-testid={`${testId}-player`} />
      <p className="row small" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
        <button type="button" className="link" onClick={() => setSlides(true)} data-testid={`${testId}-slides`}>Play as slides with voice</button>
        <a className="link" href={`${src}&download=1`} download data-testid={`${testId}-download`}>Download ({mb(video.bytes)})</a>
      </p>
    </div>
  );
}

/** Admin > Academy: render every lesson without a current video, one after the other, on this page. */
export function RenderAllVideos() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [at, setAt] = useState<{ i: number; p: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const load = useCallback(() => staffRead<{ lessons: Row[] }>('academy_videos', {}).then((r) => { if (r.ok) setRows(r.data.lessons); }), []);
  useEffect(() => { void load(); }, [load]);
  if (!rows) return null;
  const missing = rows.filter((r) => !r.video);
  const run = async () => {
    setMsg(null);
    let done = 0;
    for (let i = 0; i < missing.length; i++) {
      setAt({ i, p: 0 });
      await new Promise((r) => requestAnimationFrame(r));
      try {
        if (!canvas.current) throw new Error('The video could not be drawn.');
        await recordAndSave(canvas.current, missing[i]!, (p) => setAt({ i, p }));
        done++;
      } catch (e) { setMsg({ ok: false, text: `${missing[i]!.title}: ${e instanceof Error ? e.message : 'not made'}` }); break; }
    }
    setAt(null);
    if (done) setMsg((m) => m ?? { ok: true, text: `${done} lesson video${done === 1 ? '' : 's'} made and saved.` });
    await load();
  };
  const seconds = missing.reduce((s, r) => s + timeline(r.scenes).total, 0);
  return (
    <section className="pt-card ad-card stack" aria-labelledby="rv-h" data-testid="render-videos">
      <h2 className="d4" id="rv-h">Lesson videos</h2>
      <p className="small">{rows.length - missing.length} of {rows.length} lessons have a current video (MP4 or WebM, downloadable from each lesson). {missing.length > 0 && <>The other {missing.length} render on the server by themselves within a few hours. To make them now instead, render them here (about {Math.ceil(seconds / 60)} minutes, this tab in front).</>}</p>
      {missing.length > 0 && !at && <p><button type="button" className="btn btn--primary btn--sm" onClick={() => void run()} data-testid="render-videos-run">Render now in this browser</button></p>}
      {at && <><p className="small" role="status">Making {at.i + 1} of {missing.length}: {missing[at.i]?.title} ({Math.round(at.p * 100)}%). Keep this tab open and in front.</p>
        <canvas ref={canvas} width={LESSON_W} height={LESSON_H} style={{ inlineSize: '100%', maxInlineSize: '640px', background: 'var(--black)', borderRadius: 'var(--r-2)' }} aria-label="The lesson video being made" /></>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
    </section>
  );
}
