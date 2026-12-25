import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { door, rolesOf } from '@/server/door';
import { env } from '@/lib/env';
import { torontoInstant } from '@/lib/dates';
import { ask, type AssistantModel, type Deps, type Details, type Out, type Turn } from '@/features/assistant/agent';
import { apiModel, fakeModel } from '@/features/assistant/models';
import { TOOLS, type Portal, type VaFn, type Who } from '@/features/assistant/tools';
import { asksChange } from '@/features/assistant/route';
import type { FieldList } from '@/features/field/types';
import type { Todo } from '@/features/admin/todo/types';
import { needCount, ownLines, teamLine } from '@/features/admin/todo/need';
import { groupPrompts } from '@/features/admin/todo/group';

// The staff assistant as the site runs it (migration 0080). Every read and every change goes through the door as the
// signed-in person, with their session's assurance level: the database decides what they may see and do, exactly as
// for the screens. The model's own use is recorded for the usage guard (the only call made as the service role).
const SR = { role: 'service_role' as const };

/** REQ-836: the assistant runs on the paid AI API (AI_API_KEY); a person's request goes first in the lane. The stub serves
 *  local work and the tests. */
export async function aiAssistant(): Promise<AssistantModel> {
  if (env().LLM_PROVIDER === 'fake' || process.env.ASSISTANT_PROVIDER === 'fake') return fakeModel();
  const { apiConf } = await import('@/integrations/ai/links');
  const a = apiConf();
  return a ? apiModel(a) : fakeModel();
}

const todayToronto = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const time = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

/** What needs doing today, read the way each portal's home page reads it. */
async function todo(userId: string, aal: 'aal1' | 'aal2' | null, who: Who, extra: Record<string, unknown>): Promise<Out[]> {
  if (who.portal === 'admin') {
    const d = await door<Pick<Todo, 'items' | 'prompts' | 'need' | 'teams'> & { pickups: Array<{ booking_number: string; at: string; vehicle: string; renter: string }>; returns: Array<{ booking_number: string; at: string; vehicle: string; renter: string; late: boolean }> }>(userId, 'ops_read', 'admin_todo', {}, aal);
    // 0320: the same count as the home page (lines, not records; a team's work on its own line, never counted)
    const need = needCount(d);
    const own = ownLines(d.items);
    const lines = groupPrompts((d.prompts ?? []).filter((p) => !(p.kind === 'task' && p.from_queue)));
    return [
      { type: 'results', title: need ? `${need} thing${need === 1 ? '' : 's'} need${need === 1 ? 's' : ''} you` : 'Nothing needs you right now',
        rows: [...lines.slice(0, 8).map((l) => ('one' in l ? { title: l.one.title, href: '/admin' } : { title: l.title, href: '/admin' })),
          ...own.map((i) => ({ title: `${i.count} · ${i.label}`, href: i.href }))], empty: 'All clear.' },
      ...((d.teams ?? []).some((tm) => tm.open > 0) ? [{ type: 'results' as const, title: 'Your teams', rows: (d.teams ?? []).filter((tm) => tm.open > 0).map((tm) => ({ title: teamLine(tm), href: tm.href })), empty: '' }] : []),
      { type: 'results', title: `Pickups ${d.pickups.length} and returns ${d.returns.length} today`, rows: [...d.pickups.map((p) => ({ title: `${time(p.at)} pickup ${p.booking_number}`, sub: `${p.renter} · ${p.vehicle}`, href: `/admin/bookings/${p.booking_number}` })),
        ...d.returns.map((p) => ({ title: `${time(p.at)} return ${p.booking_number}${p.late ? ' (late)' : ''}`, sub: `${p.renter} · ${p.vehicle}`, href: `/admin/bookings/${p.booking_number}` }))], empty: 'No pickups or returns today.' }
    ];
  }
  if (who.portal === 'va') {
    const [dg, q] = await Promise.all([
      door<{ open: number; overdue: number; due_today: number; mine: number; pickups_today: number; returns_today: number; requests_waiting: number | null }>(userId, 'va_read', 'digest', extra, aal),
      door<Array<{ task_id: string; title: string; due_at: string | null; overdue: boolean; bucket: string; priority: string }>>(userId, 'va_read', 'queue', extra, aal)
    ]);
    const mine = q.filter((t) => t.bucket === 'mine' || t.bucket === 'unassigned').slice(0, 8);
    return [{ type: 'results', title: `${dg.open} open in your queue, ${dg.overdue} overdue, ${dg.due_today} due today${dg.requests_waiting ? `, ${dg.requests_waiting} requests waiting` : ''}`,
      rows: mine.map((t) => ({ title: `${t.overdue ? 'Overdue: ' : ''}${t.title}`, sub: [t.priority !== 'normal' ? t.priority : '', t.due_at ? `due ${time(t.due_at)}` : '', t.bucket === 'mine' ? 'yours' : 'unassigned'].filter(Boolean).join(' · '), href: `/staff/tasks/${t.task_id}` })),
      empty: 'Your queue is clear.' }];
  }
  const f = await door<FieldList>(userId, 'field_read', 'jobs', {}, aal);
  return [{ type: 'results', title: `${f.today.length} job${f.today.length === 1 ? '' : 's'} today`, empty: 'No jobs today.',
    rows: f.today.map((j) => ({ title: `${time(j.scheduled_at)} ${j.kind.replace(/_/g, ' ')}${j.status === 'done' ? ' (done)' : ''}`, sub: [j.vehicle_label, j.plate, j.place, j.renter_first_name].filter(Boolean).join(' · '), href: `/staff/field/jobs/${j.field_job_id}` })) }];
}

export interface AskInput { userId: string; aal: 'aal1' | 'aal2' | null; portal: Portal; fn?: VaFn | null; name?: string | null; text: string; history?: Turn[] }

type Gate = { ok?: boolean; paused?: boolean; service?: string; used?: number; included?: number; resets_at?: string; message?: string | null;
  claude_model?: string; claude_in_usd_per_m?: number; claude_out_usd_per_m?: number; assistant_enabled?: boolean };

export async function runAssistant(i: AskInput): Promise<Out[]> {
  const who: Who = { portal: i.portal, fn: i.fn ?? null };
  const extra = i.portal === 'va' && i.fn ? { _va: i.fn } : {};
  // the gate first: it says whether the assistant is switched on (the database no longer limits it by a neuron share: REQ-732)
  const gate = (service: 'workers_ai' | 'claude') => door<Gate>(i.userId, 'ops_read', 'usage_gate', { portal: i.portal, service, ...extra }, i.aal);
  const pre = await gate('workers_ai');
  if (pre.assistant_enabled === false) return [{ type: 'text', text: 'The assistant is turned off in Program settings.' }];
  const base = await aiAssistant();
  const { chainDeps } = await import('@/integrations/ai/links');
  const served = chainDeps().served;
  const model: AssistantModel = base.name === 'fake' ? base : { ...base, async step(system, turns, tools) {
    const t0 = Date.now();
    const r = await base.step(system, turns, tools);
    served({ purpose: 'staff_assistant', provider: 'api', ok: r.ok, reason: r.ok ? null : r.reason, ms: Date.now() - t0, model: r.model ?? null });
    return r;
  } };
  const chosen: Gate = { ...pre, ok: true, service: model.service };
  const deps: Deps = {
    who, today: todayToronto(), name: i.name, model,
    gate: async () => chosen as { ok: boolean } & Record<string, unknown>,
    record: async (u) => { await rpc('server_usage_call', { p: { provider: u.unit === 'microusd' ? `anthropic:${'model' in u ? u.model ?? '' : ''}` : u.model ?? model.name, purpose: 'staff_assistant', ok: u.ok, error: u.error ?? null, duration_ms: u.ms, units: u.units, unit: u.unit } as unknown as Json }, SR); },
    todo: () => todo(i.userId, i.aal, who, extra),
    find: async (kind, q) => (await door<{ rows: Array<Record<string, unknown>> }>(i.userId, 'ops_read', 'assistant_find', { portal: i.portal, kind, q, ...extra }, i.aal)).rows,
    available: async (from, to) => (await rpc('search_available', { p_pickup: torontoInstant(from, '10:00'), p_return: torontoInstant(to, '10:00'), p_filters: {} as Json }, { role: 'anon' })) as unknown as Array<Record<string, unknown>>,
    staff: async (what, p) => door<Record<string, unknown>>(i.userId, 'ops_read', what, { ...p, ...extra }, i.aal),
    look: (kind, p) => door<Record<string, unknown>>(i.userId, 'ops_read', 'assistant_look', { portal: i.portal, ...p, kind, ...extra }, i.aal),
    ops: (name, p) => door<Record<string, unknown>>(i.userId, name === 'my_shifts' ? 'field_read' : name === 'finance_dashboard' ? (i.portal === 'admin' ? 'admin_read' : 'va_read') : 'ops_read', name, { ...p, ...extra }, i.aal),
    policy: async (q) => { const c = await import('@/server/chat'); return (await import('@/features/chat/agent')).knownAnswer(await c.chatFacts(), { text: q, history: [] })?.reply ?? null; },
    propose: async (p) => door<{ id: string; summary: string; details?: Details }>(i.userId, 'ops_do', 'assistant_propose', { portal: i.portal, tool: p.tool, name: p.name, args: p.args, summary: p.summary, details: p.details ?? null, ...extra }, i.aal)
  };
  const t0 = Date.now();
  const r = await ask(deps, { text: i.text, history: i.history });
  // 7762: each question and whether it had an answer, so the gaps show ("What could you not answer?", Admins)
  await door(i.userId, 'ops_do', 'assistant_log', { portal: i.portal, question: i.text, change: asksChange(i.text) || r.tools.some((x) => TOOLS[x].change), tools: r.tools, answered: r.answered, by_code: r.by_code, ms: Date.now() - t0, ...extra }, i.aal).catch(() => undefined);
  return r.out;
}

/** Confirm or cancel a card: the stored action runs through the door as the person (app.assistant_confirm). */
export async function decide(i: { userId: string; aal: 'aal1' | 'aal2' | null; portal: Portal; fn?: VaFn | null; id: string; confirm: boolean }): Promise<{ ok: boolean; text: string; result?: unknown }> {
  const extra = i.portal === 'va' && i.fn ? { _va: i.fn } : {};
  if (!i.confirm) {
    await door(i.userId, 'ops_do', 'assistant_cancel', { id: i.id, ...extra }, i.aal);
    return { ok: true, text: 'Cancelled. Nothing was changed.' };
  }
  const r = await door<{ ok: boolean; error?: string; result?: Record<string, unknown> }>(i.userId, 'ops_do', 'assistant_confirm', { id: i.id, ...extra }, i.aal);
  if (!r.ok) return { ok: false, text: `Not done: ${r.error ?? 'the database refused it'}. Nothing was changed.` };
  const x = r.result ?? {};
  // 7763: a reply to a renter is checked and marked done by the database first, then sent here as Messages sends it: one try, never two
  if (x.send && typeof x.send === 'object') {
    const roles = await rolesOf(i.userId);
    try {
      const sent = await (await import('@/server/messenger')).msgDo({ id: i.userId, side: 'staff', admin: i.portal === 'admin' && roles.admin, va: !!roles.va, field: roles.field, aal: i.aal, viewing: false }, 'reply', x.send as Record<string, unknown>) as { emailed?: boolean } | null;
      return { ok: true, text: (x.send as { by: string }).by === 'sms' ? 'Sent by text.' : sent?.emailed === false ? 'Sent to their account, not emailed: this booking is marked "do not email".' : 'Sent to their account and by email.' };
    } catch (e) {
      const why = e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'the message did not go';
      await door(i.userId, 'ops_do', 'assistant_reply_failed', { id: i.id, error: why, ...extra }, i.aal).catch(() => undefined);
      return { ok: false, text: `Not sent: ${why}. Check the conversation in Messages before you send it again.` };
    }
  }
  if (typeof x.total_before_cents === 'number' && typeof x.total_cents === 'number') {
    const open = Number(x.open_cents ?? 0);
    return { ok: true, text: `Done. The booking now totals $${(x.total_cents / 100).toFixed(2)}.${open > 0 ? ` $${(open / 100).toFixed(2)} to collect (the booking's Money tab).` : ''}`, result: r.result };
  }
  // Book it now (0770, 0810): an Admin's booking is approved at once, so the renter's agreement is made here; staff's waits for an Admin
  const bn = (x.book_now && typeof x.book_now === 'object' ? x.book_now : x) as { status?: string };
  await (await import('@/server/book-now')).bookNowAgreement(x).catch(() => undefined);
  const booked = bn.status === 'approved' ? ' Booked now: the customer gets the Sign and pay link.' : bn.status === 'requested' ? ' Booking it now waits for an Admin to approve it in one tap.' : '';
  const said = typeof x.booking_number === 'string' ? (typeof x.version === 'number' || x.renter_existing !== undefined ? ` Offer ${x.booking_number} sent${x.notified === false ? ' (the renter was not told: send the link from the booking)' : ''}.` : ` Rental ${x.booking_number} added.`)
    : typeof x.open_cents === 'number' && typeof x.payment_id === 'string' ? ` Payment recorded; ${x.open_cents > 0 ? `$${(x.open_cents / 100).toFixed(2)} is still open on that part` : 'nothing is open on that part'}${x.confirmed ? ', and the booking is confirmed' : ''}.` : typeof x.invoice_status === 'string' ? ` The invoice is now ${String(x.invoice_status).replace(/_/g, ' ')}.` : '';
  return { ok: true, text: `Done.${said}${booked}`, result: r.result };
}
