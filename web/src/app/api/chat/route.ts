import { after, NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { currentUser } from '@/server/portal/data';
import { answer, answerFailed, answerWaiting, chatTypes, personFirst, raiseCallback, staffNote, type VisitorMessageState } from '@/server/chat';
import { escalationFor } from '@/features/chat/guardrails';
import { contactIn } from '@/features/chat/rules';
import { pausedNote } from '@/features/chat/reply-path';
import { chatAutoReplyOn } from '@/server/auto-reply';
import { env } from '@/lib/env';
import { clientIp } from '@/lib/security/client-ip';
import { foreignOrigin } from '@/lib/security/same-origin';
import { storedPage } from '@/lib/track/shared';

// Live chat (migration 0060), the visitor's side: open or continue a conversation, send a message (the assistant
// answers while no person has the chat), ask for a person, leave contact details, end the chat. The conversation's
// secret (token) lives in the visitor's browser; the database checks it, rate-limits and records everything. Reading
// new messages and the typing signal go straight from the browser to the database (public.chat_poll); the app polls
// through action 'poll'.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
const H = { 'cache-control': 'no-store' };
const UUID = /^[0-9a-f-]{36}$/;
type Body = { action?: string; token?: string; body?: string; sid?: string; vid?: string; page?: string; slug?: string; greeting?: boolean; greeting_page?: string; greeting_step?: number; greeting_back?: boolean; device?: string;
  name?: string; email?: string; phone?: string; transcript?: boolean; after?: number; liked?: boolean | null };
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : undefined);

export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  if (foreignOrigin(origin, req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false }, { status: 403, headers: H });
  const b = (await req.json().catch(() => null)) as Body | null;
  if (!b || typeof b.action !== 'string') return NextResponse.json({ ok: false, error: 'bad request' }, { status: 400, headers: H });
  const token = typeof b.token === 'string' && /^[0-9a-f]{64}$/.test(b.token) ? b.token : null;
  try {
    switch (b.action) {
      case 'open': {
        if (!b.vid || !UUID.test(b.vid)) return NextResponse.json({ ok: false, error: 'bad ids' }, { status: 400, headers: H });
        const user = await currentUser().catch(() => null);
        const p = { vid: b.vid, sid: b.sid && UUID.test(b.sid) ? b.sid : null, page: storedPage(b.page), slug: str(b.slug, 120), token, greeting: b.greeting ? 'true' : 'false', greeting_page: b.greeting ? storedPage(b.greeting_page) : undefined,
          greeting_step: b.greeting && typeof b.greeting_step === 'number' ? String(b.greeting_step) : undefined, greeting_back: b.greeting && b.greeting_back === true ? 'true' : undefined,
          device: str(b.device, 10), city: req.headers.get('cf-ipcity'), region: req.headers.get('cf-region-code'), country: req.headers.get('cf-ipcountry') };
        const r = (await rpc('server_chat_open', { p: p as unknown as Json, p_user: user?.id }, SR)) as unknown as Record<string, unknown>;
        return NextResponse.json({ ...r, types: await chatTypes() }, { headers: H });
      }
      case 'send': {
        if (!token) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 400, headers: H });
        const text = str(b.body, 2000)?.trim() ?? '';
        if (!text) return NextResponse.json({ ok: false, error: 'empty' }, { status: 400, headers: H });
        const st = (await rpc('server_chat_visitor_message', { p_token: token, p_body: text }, SR)) as unknown as VisitorMessageState;
        if (!st.ok) return NextResponse.json(st, { headers: H });
        // REQ-1316: "call me" is a To do for Sales at once, whoever has the chat; a number typed after it goes with it
        const call = escalationFor(text) === 'callback';
        if (call || contactIn(text).phone) st.on_file = (await raiseCallback(token, call, clientIp((n) => req.headers.get(n), env().APP_ENV !== 'local'))).phone;
        // REQ-668 (5585): the database decides who answers (a person who wrote in the last 15 minutes, an escalation, or
        // the assistant). Program settings > AI auto-replies > chat off: a person answers every chat.
        if (st.ai && !(await chatAutoReplyOn())) {
          await rpc('server_chat_handoff', { p_token: token, p_reason: 'AI auto-replies are off for the live chat', p_escalate: true }, SR);
        } else if (st.ai) {
          // the server's model can take minutes: the reply is written after the response, and the visitor's poll
          // shows it (the widget says the assistant is writing). 0370: a failure is recorded and shown to staff.
          after(async () => {
            try { await answer(token, st, text); }
            catch (e) { await answerFailed(token, st, e).catch(() => undefined); }
          });
        } else if (st.facts_only && (await chatAutoReplyOn())) {
          after(async () => { await answerWaiting(token, st, text).catch((e: unknown) => console.error('chat waiting answer', e instanceof Error ? e.message : e)); });
        } else if (st.status === 'ai' && st.ai_reason === 'off') {
          await staffNote(token, pausedNote(st.reason ?? 'the AI assistant is turned off'));
          await rpc('server_chat_handoff', { p_token: token, p_reason: st.reason ?? 'the AI assistant is turned off' }, SR);
        }
        return NextResponse.json(await rpc('chat_poll', { p_token: token, p_after: Math.max(0, Number(b.after) || 0) }, SR), { headers: H });
      }
      // REQ-844: the app reads new messages here (the website reads public.chat_poll straight from the browser)
      case 'poll': {
        if (!token) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 400, headers: H });
        return NextResponse.json(await rpc('chat_poll', { p_token: token, p_after: Math.max(0, Number(b.after) || 0) }, SR), { headers: H });
      }
      case 'person': {
        if (!token) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 400, headers: H });
        // REQ-1158: the assistant (the model) tries first; only when it cannot, or already tried, does the chat go to a person
        const solved = (await chatAutoReplyOn().catch(() => false)) && (await personFirst(token).catch(() => false));
        if (!solved) await rpc('server_chat_handoff', { p_token: token, p_reason: 'asked for a person', p_escalate: true }, SR);
        return NextResponse.json(await rpc('chat_poll', { p_token: token, p_after: Math.max(0, Number(b.after) || 0) }, SR), { headers: H });
      }
      case 'contact': {
        if (!token) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 400, headers: H });
        const r = await rpc('server_chat_contact', { p_token: token, p: { name: str(b.name, 120), email: str(b.email, 200), phone: str(b.phone, 40), transcript: Boolean(b.transcript) } as unknown as Json }, SR);
        if (b.phone) await raiseCallback(token, false, clientIp((n) => req.headers.get(n), env().APP_ENV !== 'local'));
        return NextResponse.json(r, { headers: H });
      }
      // REQ-1429: "I like it", "Not for me" (liked false) or taken back (liked null); no slug reads what was picked
      case 'taste': {
        if (!token) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 400, headers: H });
        const slug = str(b.slug, 120);
        const r = slug
          ? await rpc('server_chat_taste', { p_token: token, p_slug: slug, p_liked: (typeof b.liked === 'boolean' ? b.liked : null) as boolean }, SR)
          : await rpc('server_chat_picks', { p_token: token }, SR);
        return NextResponse.json(r, { headers: H });
      }
      case 'end': {
        if (!token) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 400, headers: H });
        return NextResponse.json(await rpc('server_chat_end', { p_token: token }, SR), { headers: H });
      }
      default:
        return NextResponse.json({ ok: false, error: 'unknown action' }, { status: 400, headers: H });
    }
  } catch (e) {
    console.error('chat route', e instanceof Error ? e.message.slice(0, 300) : e);
    return NextResponse.json({ ok: false, error: 'unavailable' }, { status: 500, headers: H });
  }
}
