// Mirrors features/academy/LessonVideo.tsx: LessonPlayer (the lesson's stored video, played with expo-video from a short
// signed link, people.lessonVideo; the slides while there is none or when asked for) and RenderAllVideos.
import { useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Button, Card, H3, Row, Small } from '@/ui/kit';
import { color, radius, space } from '@/theme';
import type { ClientComp } from '../types';
import { siteUrl, usePeopleFn } from './bits';
import { ScenePlayer } from './ScenePlayer';
import type { Lesson, Scene } from './rules';

type Video = { id: string; mime: string; seconds: number; bytes: number; at: string } | null;
type Row = { lesson: string; title: string; scenes: Scene[]; video: Video };
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;

/** The lesson as its stored video; watched counts once it played to its end with most of it seen (features/academy/video.ts
 *  playedEnough: seeking to the end does not count). */
export function LessonPlayer({ lesson, onDone, testId = 'lesson-video', admin = false }: { lesson: Lesson; onDone?: () => void; testId?: string; admin?: boolean }) {
  const fn = usePeopleFn();
  const [video, setVideo] = useState<Video | undefined>(undefined);
  const [url, setUrl] = useState<string | null>(null);
  const [slides, setSlides] = useState(false);
  useEffect(() => {
    let live = true;
    void fn<{ lessons: Row[] }>('academyVideos', { lesson: lesson.id }).then(async (r) => {
      const v = r.ok ? r.data.lessons[0]?.video ?? null : null;
      if (!live) return;
      if (!v) { setVideo(null); return; }
      const u = await fn<{ url: string }>('lessonVideo', { lesson: lesson.id });
      if (!live) return;
      setUrl(u.ok ? siteUrl(u.data.url) : null); setVideo(u.ok ? v : null);
    });
    return () => { live = false; };
  }, [lesson.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // the slideshow at once while the read runs or when there is no video; the stored video replaces it once found
  if (!video || !url || slides) return (
    <View>
      <ScenePlayer lesson={lesson} onDone={onDone} testId={testId.replace('lesson-video', 'player')} admin={admin} />
      {video && url ? <Button label="Back to the video" variant="ghost" onPress={() => setSlides(false)} testID={`${testId}-back`} /> : null}
    </View>);
  return (
    <View testID={testId}>
      <Played url={url} label={`Lesson video: ${lesson.title}`} testID={`${testId}-player`} onDone={onDone} />
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Play as slides" variant="outline" onPress={() => setSlides(true)} testID={`${testId}-slides`} />
        <Button label={`Download (${mb(video.bytes)})`} variant="outline" onPress={() => void Linking.openURL(url)} testID={`${testId}-download`} />
      </Row>
    </View>
  );
}

/** A video with the phone's own controls; onDone once it reached its end with 80% of it played. */
export function Played({ url, label, testID, onDone, autoPlay = false, onEnd }: { url: string; label: string; testID?: string; onDone?: () => void; autoPlay?: boolean; onEnd?: () => void }) {
  const seen = useRef(0);
  const last = useRef<number | null>(null);
  const cb = useRef({ onDone, onEnd });
  cb.current = { onDone, onEnd };
  const player = useVideoPlayer(url, (pl) => { pl.timeUpdateEventInterval = 0.5; if (autoPlay) pl.play(); });
  useEffect(() => {
    seen.current = 0; last.current = null;
    const t = player.addListener('timeUpdate', ({ currentTime }) => {
      const d = last.current === null ? 0 : currentTime - last.current;
      if (d > 0 && d < 1.5) seen.current += d;
      last.current = currentTime;
    });
    const e = player.addListener('playToEnd', () => {
      if (player.duration > 0 && seen.current >= 0.8 * player.duration) cb.current.onDone?.();
      cb.current.onEnd?.();
    });
    return () => { t.remove(); e.remove(); };
  }, [player]);
  return <VideoView player={player} nativeControls fullscreenOptions={{ enable: true }} contentFit="contain" accessibilityLabel={label} testID={testID}
    style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: color.black, borderRadius: radius.sm, marginBottom: space.sm }} />;
}

const sceneSeconds = (scenes: Scene[]) => scenes.reduce((s, x) => s + Math.max(3, ((x.say ?? x.caption).split(/\s+/).length / 2.6) + 1.2), 0);
export const RenderAllVideos: ClientComp = () => {
  const fn = usePeopleFn();
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => { void fn<{ lessons: Row[] }>('academyVideos', {}).then((r) => { if (r.ok) setRows(r.data.lessons); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows) return null;
  const missing = rows.filter((r) => !r.video);
  const seconds = rows.reduce((s, r) => s + (r.video?.seconds ?? sceneSeconds(r.scenes)), 0);
  return (
    <Card testID="render-videos">
      <H3>Lesson videos</H3>
      <Small>{rows.length - missing.length} of {rows.length} lessons have their video: the CarmaCars intro, the brand and the voice reading every scene (about {Math.ceil(seconds / 60)} minutes in all, downloadable from each lesson).
        {missing.length > 0 ? ` The other ${missing.length} are made on the server by themselves within a few hours; until then the lesson plays as slides with the browser's voice.` : ''}</Small>
    </Card>
  );
};
