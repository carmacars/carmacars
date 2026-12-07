// Mirrors features/academy/LessonVideo.tsx: LessonPlayer (the stored video, else the slides) and RenderAllVideos.
// A stored video needs expo-video, which the app does not have: the slides play in its place.
import { useEffect, useState } from 'react';
import { Card, H3, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { usePeopleFn } from './bits';
import { ScenePlayer } from './ScenePlayer';
import type { Lesson, Scene } from './rules';

type Row = { lesson: string; title: string; scenes: Scene[]; video: { id: string; mime: string; seconds: number; bytes: number; at: string } | null };
export function LessonPlayer({ lesson, onDone, testId = 'lesson-video', admin = false }: { lesson: Lesson; onDone?: () => void; testId?: string; admin?: boolean }) {
  return <ScenePlayer lesson={lesson} onDone={onDone} testId={testId.replace('lesson-video', 'player')} admin={admin} />;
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
