// Mirrors features/academy/LessonPreview.tsx: the editor's preview of a lesson, nothing recorded.
import type { ClientComp } from '../types';
import { Disclosure } from './bits';
import { ScenePlayer } from './ScenePlayer';
import type { Lesson } from './rules';

export const LessonPreview: ClientComp<{ lesson: Lesson }> = ({ p: { lesson } }) => (
  <Disclosure title={`Preview (${lesson.scenes.length} scenes)`}><ScenePlayer lesson={lesson} testId={`preview-${lesson.id.slice(0, 8)}`} admin /></Disclosure>
);
