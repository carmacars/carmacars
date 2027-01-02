import 'server-only';
import type { MESSAGES } from '@/features/mobile-api/routes/messages';
import type { Side } from '@/features/messenger/model';
import type { AreaHandlers } from '../routes';
import { fail, ok } from '../util';
import { codeOf } from '@/features/mobile-api/respond';

// Handlers for the routes in src/features/mobile-api/routes/messages.ts (REQ-982). The same calls as the website's
// /api/messages (server/messenger.ts): the database decides who may open and answer each conversation.
const words = (e: unknown) => (e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '').slice(0, 200) : 'Something went wrong');
const who = async (side: Side) => (await import('@/server/messenger')).msgWho(side);
const noOne = () => fail('auth', 'Sign in first.', 401);

export const MESSAGES_H: AreaHandlers<keyof typeof MESSAGES> = {
  'msg.read': async ({ body }) => {
    const w = await who(body.side);
    if (!w) return noOne();
    try { return ok(await (await import('@/server/messenger')).msgRead(w, body.what, body.p ?? {})); } catch (e) { return fail('refused', words(e), 403); }
  },
  'msg.do': async ({ body }) => {
    const w = await who(body.side);
    if (!w) return noOne();
    // REQ-1370: a message sent again by the app's queue after a lost answer (its `once` key) goes out once
    const { once, ...p } = body.p ?? {};
    try { return await (await import('@/server/once')).onceFor(w.id, once, async () => ok(await (await import('@/server/messenger')).msgDo(w, body.action, p))); } catch (e) { return fail('refused', words(e), 400); }
  },
  'msg.upload': async ({ req }) => {
    const { POST } = await import('@/app/api/messages/file/route');
    const res = await POST(req);
    const j = (await res.json().catch(() => ({}))) as { id?: string; kind?: string; error?: string };
    return res.ok && j.id ? ok({ id: j.id, kind: j.kind }) : fail(codeOf(res.status), j.error ?? 'Not sent. Try again.', res.status >= 400 ? res.status : 400);
  },
  'msg.voice': async ({ req }) => {
    const { POST } = await import('@/app/api/bug-report/transcribe/route');
    const res = await POST(req);
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; text?: string; message?: string };
    return res.ok && j.ok ? ok({ text: j.text ?? '' }) : fail('refused', j.message ?? 'The words could not be made. Type it.', res.status >= 400 ? res.status : 400);
  },
  'msg.fileUrl': async ({ body }) => {
    const w = await who(body.side);
    if (!w) return noOne();
    const f = await (await import('@/server/messenger')).msgFile(w, body.key, body.id).catch(() => null);
    if (!f) return fail('not_found', 'This file could not be found.', 404);
    const [{ storage }, { env }] = await Promise.all([import('@/integrations/storage'), import('@/lib/env')]);
    const url = await (await storage()).signedDownloadUrl('documents', f.path, 300, f.name);
    return ok({ url: url.startsWith('/') ? `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}${url}` : url, type: f.type, name: f.name });
  }
};
