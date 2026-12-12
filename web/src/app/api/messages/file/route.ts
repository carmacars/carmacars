import { NextResponse } from 'next/server';
import { storage } from '@/integrations/storage';
import { foreignOrigin } from '@/lib/security/same-origin';
import { fileKind, MAX_FILE_BYTES, type Side } from '@/features/messenger/model';
import { msgFile, msgFileAdd, msgWho } from '@/server/messenger';

// Messages files (REQ-982, migration 6490): a photo, a PDF or a voice note, read from its own bytes, kept in the private
// documents bucket and given back only after the conversation's own check. Never served as a page: images and audio
// inline, everything else as a download, no sniffing.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
const KEY = /^[rolpcg]:[0-9a-f-]{36}$/;
const UUID = /^[0-9a-f-]{36}$/i;
const side = (v: unknown): Side | null => (v === 'staff' || v === 'renter' || v === 'owner' ? v : null);

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ error: 'Not permitted' }, { status: 403, headers: H });
  const form = await req.formData().catch(() => null);
  const s = side(form?.get('side'));
  if (!form || !s) return NextResponse.json({ error: 'Not permitted' }, { status: 400, headers: H });
  const w = await msgWho(s);
  if (!w) return NextResponse.json({ error: 'Sign in first' }, { status: 401, headers: H });
  const key = String(form.get('key') ?? '');
  if (s === 'staff' && !KEY.test(key)) return NextResponse.json({ error: 'Choose a conversation' }, { status: 400, headers: H });
  const file = form.get('file');
  if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: 'Choose a file' }, { status: 400, headers: H });
  if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: 'Each file must be under 20 MB.' }, { status: 400, headers: H });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const k = fileKind(bytes);
  if (!k) return NextResponse.json({ error: 'Send a photo (JPEG, PNG or WebP), a PDF or a voice note.' }, { status: 400, headers: H });
  const name = String((file as File).name || `${k.kind}.${k.ext}`).replace(/[^\w .()-]/g, '_').slice(0, 120);
  const path = `messages/${s}/${w.id}/${crypto.randomUUID()}.${k.ext}`;
  try {
    await (await storage()).put('documents', path, bytes, k.type);
    const id = await msgFileAdd(w, { key, path, name, type: k.type, bytes: bytes.length, kind: k.kind });
    return NextResponse.json({ ok: true, id, kind: k.kind }, { headers: H });
  } catch (e) {
    await (await storage()).remove('documents', path).catch(() => undefined);
    return NextResponse.json({ error: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '').slice(0, 200) : 'Not sent' }, { status: 403, headers: H });
  }
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const s = side(u.searchParams.get('side'));
  const key = u.searchParams.get('key') ?? '';
  const id = u.searchParams.get('id') ?? '';
  if (!s || !UUID.test(id) || (s === 'staff' && !KEY.test(key))) return new Response('Not found', { status: 404 });
  const w = await msgWho(s);
  if (!w) return new Response('Not found', { status: 404 });
  const f = await msgFile(w, key, id).catch(() => null);
  if (!f) return new Response('Not found', { status: 404 });
  const bytes = await (await storage()).get('documents', f.path);
  if (!bytes) return new Response('Not found', { status: 404 });
  const inline = /^(image|audio)\//.test(f.type);
  return new Response(bytes as unknown as BodyInit, { headers: {
    'content-type': f.type, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=300',
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${f.name.replace(/"/g, '')}"` } });
}
