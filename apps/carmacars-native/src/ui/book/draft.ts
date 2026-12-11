import { File, Paths } from 'expo-file-system';
import type { RequestForm } from '@/logic/book/form';

// The request form kept on this phone as it is filled (the website keeps it in localStorage, cc.request.v2): the answers,
// the step and the request's key, so a closed app, a sign-in or a lost connection loses nothing. Cleared once sent.
export interface StoredRequest { data: RequestForm; step: number; key: string; at: number }
const file = () => new File(Paths.document, 'request-draft.json');
export async function readDraft(): Promise<StoredRequest | null> {
  try { const f = file(); return f.exists ? (JSON.parse(await f.text()) as StoredRequest) : null; } catch { return null; }
}
export async function writeDraft(s: StoredRequest): Promise<void> {
  try { const f = file(); if (!f.exists) f.create(); await f.write(JSON.stringify(s)); } catch { /* storage full: the server copy stays */ }
}
export function clearDraft(): void {
  try { const f = file(); if (f.exists) f.delete(); } catch { /* nothing kept */ }
}
