'use client';
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { staffRead } from '@/server/actions/staff-tools';
import { ScenePlayer } from './ScenePlayer';
import type { Lesson, Scene } from './model';
import { playedEnough, timeline } from './video';

// Release 37 (2301): an academy lesson as a real video file (MP4 or WebM), stored once for everyone. Since r50 hotfix 2
// (5260, REQ-154) the academy-videos job renders every lesson without a current video on the server (a new or changed
// lesson), and the lesson page plays it (LessonPlayer). REQ-154 (Nov 29): every video has the CarmaCars intro card and the
// voice, so the browser no longer records them (a browser recording has no sound); Admin sees how many are ready.
type Video = { id: string; mime: string; seconds: number; bytes: number; at: string } | null;
type Row = { lesson: string; title: string; scenes: Scene[]; video: Video };
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;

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
        <button type="button" className="link" onClick={() => setSlides(true)} data-testid={`${testId}-slides`}>Play as slides</button>
        <a className="link" href={`${src}&download=1`} download data-testid={`${testId}-download`}>Download ({mb(video.bytes)})</a>
      </p>
    </div>
  );
}

/** Admin > Academy: how many lessons have their narrated video; the job makes the rest by itself. */
export function RenderAllVideos() {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => { void staffRead<{ lessons: Row[] }>('academy_videos', {}).then((r) => { if (r.ok) setRows(r.data.lessons); }); }, []);
  if (!rows) return null;
  const missing = rows.filter((r) => !r.video);
  const seconds = rows.reduce((s, r) => s + (r.video?.seconds ?? timeline(r.scenes).total), 0);
  return (
    <section className="pt-card adm-card stack" aria-labelledby="rv-h" data-testid="render-videos">
      <h2 className="d4" id="rv-h">Lesson videos</h2>
      <p className="small">{rows.length - missing.length} of {rows.length} lessons have their video: the CarmaCars intro, the brand and the voice reading every scene (about {Math.ceil(seconds / 60)} minutes in all, downloadable from each lesson).
        {missing.length > 0 && <> The other {missing.length} are made on the server by themselves within a few hours; until then the lesson plays as slides with the browser&apos;s voice.</>}</p>
    </section>
  );
}
