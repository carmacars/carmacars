import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { door } from '@/server/door';
import { env } from '@/lib/env';
import { torontoInstant } from '@/lib/dates';
import { ask, type AssistantModel, type Deps, type Details, type Out, type Turn } from '@/features/assistant/agent';
import { SERVER_MODEL_ONLY } from '@/integrations/ai/policy';
import { chainModels, claudeModel, fakeModel, localModel, workersAiModel } from '@/features/assistant/models';
import type { Portal, VaFn, Who } from '@/features/assistant/tools';
import type { FieldList } from '@/features/field/types';
import type { Todo } from '@/features/admin/todo/types';
import { needCount, ownLines, teamLine } from '@/features/admin/todo/need';
import { groupPrompts } from '@/features/admin/todo/group';

// The staff assistant as the site runs it (migration 0080). Every read and every change goes through the door as the
// signed-in person, with their session's assurance level: the database decides what they may see and do, exactly as
// for the screens. The model's own use is recorded for the usage guard (the only call made as the service role).
const SR = { role: 'service_role' as const };

/** The models it may use (0133): Workers AI first (the free allowance, with the assistant's reserved share), then (r48 part
 *  AI, 3095) the server's local model, free and private; Claude only when an Admin allows it (Claude's own budget in Settings
 *  > Usage, US$0 included by default: no new spend), else the stub for local work and the tests. */
export async function workersModel(): Promise<AssistantModel> {
  // REQ-732: the server's own model only (localAssistant): Workers AI is not asked
  if (!SERVER_MODEL_ONLY && env().LLM_PROVIDER !== 'fake' && process.env.ASSISTANT_PROVIDER !== 'fake') {
    try {
      const ai = await (await import('@/lib/platform/runtime')).aiBinding();
      if (ai) {
        const w = workersAiModel(ai);
        // the assistant's share of the day is checked before each step (the database's gate also lets the assistant run
        // when only the local model has room, so Workers AI is never asked past its share)
        const [{ aiRoom }, { estimateNeurons }] = await Promise.all([import('@/integrations/ai/paused'), import('@/integrations/ai/guard')]);
        return { ...w, async step(system, turns, tools) {
          const estimate = estimateNeurons(system.length + turns.reduce((n, t) => n + t.text.length, 0), 400);
          if (await aiRoom.paused({ purpose: 'staff_assistant', estimate })) return { ok: false, reason: 'quota', message: 'The assistant\'s share of today\'s Workers AI allowance is used', model: 'workers-ai' };
          const r = await w.step(system, turns, tools);
          if (r.ok && r.usage.units) aiRoom.spent('staff_assistant', r.usage.units);
          return r;
        } };
      }
    } catch { /* not running in the Worker */ }
  }
  return fakeModel();
}
/** r48 part AI: the server's local model for the assistant, when it is ready (the pinned digest). */
export async function localAssistant(): Promise<AssistantModel | null> {
  if (env().LLM_PROVIDER === 'fake' || process.env.ASSISTANT_PROVIDER === 'fake') return null;
  const { localConf, localNow } = await import('@/integrations/ai/links');
  const c = localConf();
  return c.llmUrl && (await localNow()).text ? localModel(c.llmUrl, c.textModel) : null;
}
export function claudeFallback(settings: { claude_model?: string; claude_in_usd_per_m?: number; claude_out_usd_per_m?: number }): AssistantModel | null {
  const key = process.env.ANTHROPIC_API_KEY;
  // REQ-732: no Claude
  if (SERVER_MODEL_ONLY || !key || process.env.ASSISTANT_PROVIDER === 'fake') return null;
  return claudeModel({ key, model: settings.claude_model || 'claude-haiku-4-5', inUsdPerM: Number(settings.claude_in_usd_per_m ?? 1), outUsdPerM: Number(settings.claude_out_usd_per_m ?? 5) });
}

const todayToronto = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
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
  // the gate first: the assistant's share of today's free Workers AI (0133), measured now; it also says whether it is on
  const gate = (service: 'workers_ai' | 'claude') => door<Gate>(i.userId, 'ops_read', 'usage_gate', { portal: i.portal, service, ...extra }, i.aal);
  const pre = await gate('workers_ai');
  if (pre.assistant_enabled === false) return [{ type: 'text', text: 'The assistant is turned off in Program settings.' }];
  // r48 part AI (3095): Workers AI, then the server's local model, then Claude (only within its own budget): one chain
  const models: AssistantModel[] = [];
  const w = await workersModel();
  if (w.name !== 'fake') models.push(w);
  const local = await localAssistant().catch(() => null);
  if (local) models.push(local);
  const claude = claudeFallback(pre);
  const c = claude && (pre.ok === false || !models.length) ? await gate('claude').catch(() => null) : null;
  if (claude && c?.ok) models.push(claude);
  const { chainDeps } = await import('@/integrations/ai/links');
  const served = chainDeps().served;
  const model = models.length ? chainModels(models, (x) => served({ purpose: 'staff_assistant', provider: x.provider as 'workers_ai', ok: x.ok, reason: x.reason, ms: x.ms, model: x.model })) : fakeModel();
  // REQ-732: only the server's own model, which no Workers AI allowance limits (the on or off switch above still holds)
  const chosen: Gate = SERVER_MODEL_ONLY ? { ...pre, ok: true, service: model.service } : pre.ok === false && claude && c?.ok ? { ...c, service: 'claude' } : { ...pre, service: model.service };
  const deps: Deps = {
    who, today: todayToronto(), name: i.name, model,
    gate: async () => chosen as { ok: boolean } & Record<string, unknown>,
    record: async (u) => { await rpc('server_usage_call', { p: { provider: u.unit === 'microusd' ? `anthropic:${'model' in u ? u.model ?? '' : ''}` : u.model ?? model.name, purpose: 'staff_assistant', ok: u.ok, error: u.error ?? null, duration_ms: u.ms, units: u.units, unit: u.unit } as unknown as Json }, SR); },
    todo: () => todo(i.userId, i.aal, who, extra),
    find: async (kind, q) => (await door<{ rows: Array<Record<string, unknown>> }>(i.userId, 'ops_read', 'assistant_find', { portal: i.portal, kind, q, ...extra }, i.aal)).rows,
    available: async (from, to) => (await rpc('search_available', { p_pickup: torontoInstant(from, '10:00'), p_return: torontoInstant(to, '10:00'), p_filters: {} as Json }, { role: 'anon' })) as unknown as Array<Record<string, unknown>>,
    staff: async (what, p) => door<Record<string, unknown>>(i.userId, 'ops_read', what, { ...p, ...extra }, i.aal),
    propose: async (p) => door<{ id: string; summary: string; details?: Details }>(i.userId, 'ops_do', 'assistant_propose', { portal: i.portal, tool: p.tool, name: p.name, args: p.args, summary: p.summary, details: p.details ?? null, ...extra }, i.aal)
  };
  return (await ask(deps, { text: i.text, history: i.history })).out;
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
  // Book it now (0770, 0810): an Admin's booking is approved at once, so the renter's agreement is made here; staff's waits for an Admin
  const bn = (x.book_now && typeof x.book_now === 'object' ? x.book_now : x) as { status?: string };
  await (await import('@/server/book-now')).bookNowAgreement(x).catch(() => undefined);
  const booked = bn.status === 'approved' ? ' Booked now: the customer gets the Sign and pay link.' : bn.status === 'requested' ? ' Booking it now waits for an Admin to approve it in one tap.' : '';
  const said = typeof x.booking_number === 'string' ? (typeof x.version === 'number' || x.renter_existing !== undefined ? ` Offer ${x.booking_number} sent${x.notified === false ? ' (the renter was not told: send the link from the booking)' : ''}.` : ` Rental ${x.booking_number} added.`)
    : typeof x.open_cents === 'number' && typeof x.payment_id === 'string' ? ` Payment recorded; ${x.open_cents > 0 ? `$${(x.open_cents / 100).toFixed(2)} is still open on that part` : 'nothing is open on that part'}${x.confirmed ? ', and the booking is confirmed' : ''}.` : typeof x.invoice_status === 'string' ? ` The invoice is now ${String(x.invoice_status).replace(/_/g, ' ')}.` : '';
  return { ok: true, text: `Done.${said}${booked}`, result: r.result };
}
