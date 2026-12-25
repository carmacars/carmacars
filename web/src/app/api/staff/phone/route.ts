import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { door, rolesOf, sessionAal } from '@/server/door';
import { staffCompose, staffDoor, staffDraft, staffReply } from '@/server/phone';
import { rpc } from '@/lib/db/repo';
import { failedText, staffSteps } from '@/features/phone/self-check-view';
import type { Json } from '@/lib/db/types';
import { viewAs } from '@/server/view-as';
import { startBrowserCall, startStaffCall, twilioState, voicePresence, voiceSelfCheck, voiceSettings, voiceToken } from '@/server/twilio-call';
import { foreignOrigin } from '@/lib/security/same-origin';

// Texts and calls for staff (migration 0085): the inbox and threads poll this; replies are sent through Quo from the
// CarmaCars number; AI suggestions only fill the reply box. Admins, customer service and Sales; the database checks it
// again (app.assert_live_staff). r27 consolidation (0500): the Call and Text buttons of every staff page (fleet, finance and
// field staff too, for the people of their work): phone_buttons (is Quo on, our number), phone_compose (a text sent at once
// from the CarmaCars number, kept in the conversation) and phone_call_log (a call started from the site).
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
// r34 (0800): caller_live (the caller pop-up of Admins and customer service) and the renter notes; the database decides who
// r42 (2670): call_helper (the Call helper inside the caller pop-up: the greetings, the situations and the quick answers)
const READS = new Set(['phone_inbox', 'phone_thread', 'phone_timeline', 'phone_renter_search', 'phone_buttons', 'caller_live', 'renter_notes', 'call_helper', 'voice_token', 'voice_contacts',
  // 7521 (REQ-1324): the phone's Insurance tab and the claims card opened by hand
  'insurer_desk', 'insurer_card']);
const ACTS = new Set(['phone_read', 'phone_reply', 'phone_link', 'phone_create_lead', 'phone_opt_out', 'phone_draft', 'phone_compose', 'phone_call_log',
  'renter_note_add', 'renter_note_remove', 'insurer_note_add', 'insurer_caller_save', 'caller_open', 'phone_call', 'phone_my_number', 'voice_presence']);
// the buttons are for every staff member; the inbox stays Admins', customer service's and Sales's (the database decides)
// r44 (2790): voice_token and voice_presence, the browser's phone (every staff member may call; the database says who rings)
const BUTTONS = new Set(['phone_buttons', 'phone_compose', 'phone_call_log', 'phone_call', 'phone_my_number', 'voice_token', 'voice_presence', 'voice_contacts']);
// r35 (0970): Sales is shown masked numbers ("(647) •••-••00"); the buttons send the masked number and the server finds
// the real one (app.server_phone_unmask: only numbers this person was shown), so it never reaches the browser
const MASKED = /\u2022/;
async function realNumber(userId: string, n: string, p: Record<string, unknown>): Promise<string> {
  if (!MASKED.test(n)) return n;
  // r50 (BR-4, 4700): the record the button sits on (a lead, a renter) finds the number when the masked digits are shared
  const ref = (k: string) => (typeof p[k] === 'string' && /^[0-9a-f-]{36}$/i.test(p[k] as string) ? p[k] : null);
  return (await rpc('server_phone_unmask', { p_user: userId, p: { masked: n, booking: typeof p.booking_number === 'string' ? p.booking_number : null, name: typeof p.name === 'string' ? p.name : null,
    lead: ref('lead'), renter: ref('renter') } as unknown as Json },
    { role: 'service_role' })) as unknown as string;
}
const msg = (e: unknown) => (e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '').slice(0, 200) : 'Something went wrong');
// r27b: a busy server (a gateway's "error code: 504", a call that gave up) is never shown raw: a sentence and 503
// REQ-561, REQ-715: no free database connection ("Timed out acquiring connection", "The system was busy") is the same
// busy server: it was a 400 or 403 with the raw text; now a 503 with slow: true, which the call screen tries once more
const SLOW = /^error code: 5\d\d|<html|<!doctype|gave up|statement timeout|did not answer in time|too slow to confirm|acquiring connection|system was busy|busy right now/i;
const BUSY_WORDS = 'The server is busy right now and the call did not start. Try again in a moment.';
/** A call or token answer that failed on a busy server says so plainly and carries slow: true (the browser tries once more). */
// only a refusal before anything ran (no free connection) is safe to try again: a timeout may have kept the call
const NOT_RUN = /acquiring connection|system was busy/i;
const plain = <T extends { ok: boolean; message?: string }>(r: T): T & { slow?: boolean } =>
  (r.ok || !SLOW.test(r.message ?? '') ? r : { ...r, message: BUSY_WORDS, ...(NOT_RUN.test(r.message ?? '') ? { slow: true } : {}) });
const fail = (e: unknown, status = 400) => {
  const m = msg(e);
  return SLOW.test(m)
    ? NextResponse.json({ error: 'The server was too slow to confirm it. It was not done twice: try again in a moment.', slow: true }, { status: 503, headers: H })
    : NextResponse.json({ error: m }, { status, headers: H });
};

async function who() {
  const user = await currentUser();
  if (!user) return null;
  const roles = await rolesOf(user.id);
  if (!roles.admin && !roles.va && !roles.field) return null;
  return { user, admin: roles.admin, va: !!roles.va, aal: await sessionAal() };
}

export async function GET(req: Request) {
  const w = await who();
  if (!w) return NextResponse.json({ error: 'Sign in first' }, { status: 401, headers: H });
  const u = new URL(req.url);
  const what = u.searchParams.get('what') ?? '';
  // r35 (0970): an Admin reveals a number masked for Sales (viewing as a Sales rep, or on their screen); audited. A read, so it
  // works in "view as" too, made as the Admin themself
  if (what === 'phone_reveal') {
    const v = await viewAs();
    const adminId = v ? v.admin.id : w.admin ? w.user.id : null;
    if (!adminId) return NextResponse.json({ error: 'Only an Admin reveals a hidden number' }, { status: 403, headers: H });
    try {
      return NextResponse.json(await door(adminId, 'admin_do', 'phone_reveal', { masked: u.searchParams.get('masked') ?? '', booking: u.searchParams.get('booking'), name: u.searchParams.get('name') }), { headers: H });
    } catch (e) { return fail(e, 403); }
  }
  // r48 CM: Test call (Admin, Settings > Calls): every step of a browser call, and a test token for the real test call
  if (what === 'voice_selfcheck') {
    if ((!w.admin && !w.va) || (await viewAs())) return NextResponse.json({ error: 'Only staff run Test call, as themself' }, { status: 403, headers: H });
    const full = await voiceSelfCheck(w.user.id);
    if (w.admin) return NextResponse.json(full, { headers: H });
    // REQ-1172: a staff member sees which step works; the server keys and fixes stay with the Admin, in the error log
    const text = failedText(full.steps);
    if (text) await rpc('server_client_error', { p: { message: text, path: '/staff/call-check' } as unknown as Json }, { role: 'service_role' }).catch(() => null);
    return NextResponse.json({ ok: full.ok, steps: staffSteps(full.steps), test: full.test }, { headers: H });
  }
  if (!READS.has(what) || (!w.admin && !w.va && !BUTTONS.has(what))) return NextResponse.json({ error: 'Unknown read' }, { status: 400, headers: H });
  // r44 (2790): the browser's phone. Never while viewing as someone else: the token would be theirs
  if (what === 'voice_token') {
    if (await viewAs()) return NextResponse.json({ ok: false, message: 'Viewing as someone else: calls are not made or taken from this view.' }, { headers: H });
    return NextResponse.json(plain(await voiceToken(w.user.id, ((p) => (p === 'ios' || p === 'android' ? p : null))(u.searchParams.get('push')))), { headers: H });
  }
  // r50 hotfix 2 (5092): the call screen's contacts (Sales: their own leads, masked; the call goes by the record)
  if (what === 'voice_contacts') {
    if (await viewAs()) return NextResponse.json([], { headers: H });
    try {
      return NextResponse.json(await rpc('server_voice_contacts', { p_user: w.user.id, p: { q: (u.searchParams.get('q') ?? '').slice(0, 60) } as unknown as Json }, { role: 'service_role' }), { headers: H });
    } catch (e) { return fail(e, 403); }
  }
  const p: Record<string, unknown> = {};
  for (const k of ['id', 'view', 'q', 'booking_id', 'renter_id', 'owner_id', 'lead_id', 'staff_id', 'insurer_id', 'adjuster_id']) { const v = u.searchParams.get(k); if (v) p[k] = v; }
  try {
    // r35 (0970): whether the Call button calls through Twilio (and why not), and whether this viewer may reveal a masked number.
    // r44 (2790): browser: calls are placed in the browser (the default); twilio: the old "ring my mobile" way, only when
    // Program settings turn it on (phone_call_own_mobile)
    if (what === 'phone_buttons') {
      const [r, v, va] = await Promise.all([door<Record<string, unknown>>(w.user.id, w.admin ? 'admin_read' : w.va ? 'va_read' : 'field_read', what, p, w.aal), voiceSettings(), viewAs()]);
      const t = twilioState();
      const browser = t.ready && v.calls && !va;
      return NextResponse.json({ ...r, browser, twilio: t.ready && !browser && v.own_mobile, twilio_why: t.ready ? (browser || v.own_mobile ? null : 'Calls from the site are off (Program settings).') : t.why,
        can_reveal: w.admin || !!va }, { headers: H });
    }
    const r = await door<Record<string, unknown>>(w.user.id, w.admin ? 'admin_read' : w.va ? 'va_read' : 'field_read', what, p, w.aal);
    return NextResponse.json(r, { headers: H });
  } catch (e) { return fail(e, 403); }
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  if (foreignOrigin(origin, req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ error: 'Not permitted' }, { status: 403, headers: H });
  const w = await who();
  if (!w) return NextResponse.json({ error: 'Sign in first' }, { status: 401, headers: H });
  const b = (await req.json().catch(() => null)) as ({ action?: string } & Record<string, unknown>) | null;
  // R51 (5200, REQ-132): a staff member's own line. An Admin only, as themself: the price first, then the purchase they confirmed
  if (b?.action === 'line_quote' || b?.action === 'line_buy' || b?.action === 'line_release') {
    if (!w.admin || (await viewAs())) return NextResponse.json({ error: 'Only an Admin, as themself, manages staff lines' }, { status: 403, headers: H });
    const who = String(b.user_id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(who)) return NextResponse.json({ error: 'Choose a staff member' }, { status: 400, headers: H });
    const { lineBuy, lineQuote, lineRelease } = await import('@/server/staff-lines');
    const r = b.action === 'line_quote' ? await lineQuote(w.user.id, who) : b.action === 'line_buy' ? await lineBuy(w.user.id, who, { monthly: String(b.confirm ?? ''), currency: String(b.currency ?? '') }) : await lineRelease(w.user.id, who);
    return NextResponse.json(r, { headers: H });
  }
  if (!b?.action || !ACTS.has(b.action) || (!w.admin && !w.va && !BUTTONS.has(b.action))) return NextResponse.json({ error: 'Unknown action' }, { status: 400, headers: H });
  const { action, ...p } = b;
  const d = staffDoor(w.user.id, w.admin, w.aal);
  const call = w.va ? 'va_do' : 'field_do';
  try {
    if (action === 'phone_my_number') {
      // r40 (2460): the caller's own mobile from the Call button's pop-up, saved without a texted code (the call rings it)
      if (await viewAs()) return NextResponse.json({ error: 'Viewing as someone else: their number is not changed from this view.' }, { status: 403, headers: H });
      return NextResponse.json(await rpc('server_staff_set_call_phone', { p_user: w.user.id, p_phone: String(p.phone ?? '').slice(0, 40) }, { role: 'service_role' }), { headers: H });
    }
    if (action === 'voice_presence') {
      if (await viewAs()) return NextResponse.json({ ok: false }, { headers: H });
      return NextResponse.json(await voicePresence(w.user.id, p.online !== false), { headers: H });
    }
    if (action === 'phone_call' && p.via === 'browser') {
      // r44 (2790): a call placed in the browser. The server finds the real number (masked for Sales) and keeps the call;
      // the browser gets only the call's id and our token for it
      if (await viewAs()) return NextResponse.json({ ok: false, message: 'Viewing as someone else: calls are not made from this view.' }, { headers: H });
      const n = await realNumber(w.user.id, String(p.number ?? ''), p);
      const r = plain(await startBrowserCall(w.user.id, n, typeof p.booking_number === 'string' ? p.booking_number : null));
      if (r.ok) void d(call, 'phone_call_log', { number: n, ...(typeof p.booking_number === 'string' ? { booking_number: p.booking_number } : {}) }).catch(() => undefined);
      return NextResponse.json(r, { headers: H });
    }
    if (action === 'phone_call') {
      // r35 (0970): the outbound Call button through Twilio (the staff member's own cell rings first); never as someone else
      if (await viewAs()) return NextResponse.json({ ok: false, fallback: null, message: 'Viewing as someone else: calls are not made from this view.' }, { headers: H });
      const n = await realNumber(w.user.id, String(p.number ?? ''), p);
      const r = await startStaffCall(w.user.id, n, typeof p.booking_number === 'string' ? p.booking_number : null);
      if (r.ok) void d(call, 'phone_call_log', { number: n, ...(typeof p.booking_number === 'string' ? { booking_number: p.booking_number } : {}) }).catch(() => undefined);
      return NextResponse.json(r, { headers: H });
    }
    if (typeof p.number === 'string' && MASKED.test(p.number)) p.number = await realNumber(w.user.id, p.number, p);
    if (action === 'phone_compose') {
      const r = await staffCompose(d, call, { number: String(p.number ?? ''), body: String(p.body ?? ''), ...(typeof p.booking_number === 'string' ? { booking_number: p.booking_number } : {}),
        ...(typeof p.key === 'string' ? { key: p.key.slice(0, 64) } : {}) });
      return NextResponse.json(r, { status: r.ok ? 200 : 502, headers: H });
    }
    if (action === 'phone_call_log') return NextResponse.json(await d(call, action, { number: String(p.number ?? ''), ...(typeof p.booking_number === 'string' ? { booking_number: p.booking_number } : {}) }), { headers: H });
    if (action === 'phone_reply') {
      const r = await staffReply(d, String(p.id ?? ''), String(p.body ?? ''));
      return NextResponse.json(r, { status: r.ok ? 200 : 502, headers: H });
    }
    if (action === 'phone_draft') {
      const r = await staffDraft(d, String(p.id ?? ''));
      return NextResponse.json(r, { headers: H });
    }
    return NextResponse.json(await d('va_do', action, p), { headers: H });
  } catch (e) { return fail(e); }
}
