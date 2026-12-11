'use client';
import type { Side } from './model';

// Messages (REQ-982): the website's calls to /api/messages (the app calls the same reads and actions through its own
// mobile actions, apps/carmacars-native/src/ui/clients/msg).
export async function msgRead<T>(side: Side, what: string, p: Record<string, string | number | undefined> = {}): Promise<T> {
  const q = new URLSearchParams({ side, what });
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== '') q.set(k, String(v));
  const r = await fetch(`/api/messages?${q}`, { cache: 'no-store', credentials: 'same-origin' });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? 'Could not load');
  return j;
}
export async function msgDo<T = { ok: boolean }>(side: Side, action: string, p: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch('/api/messages', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ side, action, ...p }) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? 'That did not work');
  return j;
}
export async function msgUpload(side: Side, key: string, file: Blob, name: string): Promise<{ id: string; kind: string }> {
  const f = new FormData();
  f.set('side', side); f.set('key', key); f.set('file', file, name);
  const r = await fetch('/api/messages/file', { method: 'POST', body: f, credentials: 'same-origin' });
  const j = (await r.json().catch(() => ({}))) as { id?: string; kind?: string; error?: string };
  if (!r.ok || !j.id) throw new Error(j.error ?? 'The file was not sent');
  return { id: j.id, kind: j.kind ?? 'file' };
}
export const fileUrl = (side: Side, key: string, id: string) => `/api/messages/file?${new URLSearchParams({ side, key, id })}`;
