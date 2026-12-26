import { File, Paths } from 'expo-file-system';
import { draftsFor, isDraft } from '@/logic/drafts';
import { getFlag, setFlag } from '@/native';

const WHO = 'drafts.who';
export function wipeDrafts(): void {
  try { for (const f of Paths.document.list()) if (f instanceof File && isDraft(f.name)) f.delete(); } catch { /* nothing kept */ }
  void setFlag(WHO, null);
}
/** Called with the person the app now belongs to, before their first screen. */
export async function draftsAs(id: string | null): Promise<void> {
  const d = draftsFor(await getFlag(WHO), id);
  if (d.clear) wipeDrafts();
  if (id) await setFlag(WHO, d.who);
}
