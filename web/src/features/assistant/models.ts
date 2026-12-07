// The staff assistant's model, behind one interface (migration 0080). REQ-836: the paid AI API (api.ts), or the server's own
// model while it is configured. A deterministic stub serves local work and the tests. Each returns one step as
// JSON and what it used.
import type { ToolName } from './tools.ts';
import { STEP_SCHEMA, type AssistantModel, type ModelResult, type Step, type Turn } from './agent.ts';
import { ollamaChat, type ChatOut } from '../../integrations/ai/ollama.ts';
import { apiChat, type ApiConf } from '../../integrations/ai/api.ts';
import { jsonIn } from '../../integrations/ai/json.ts';

const asText = (turns: Turn[]) => turns.map((t) => ({ role: t.role, content: t.text }));
const steps = (data: unknown): Step | null => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const s = data as Step;
  return ['reply', 'tool', 'ask'].includes(s.action) ? s : null;
};

/** r48 part AI (3095): the staff assistant on the server's local model (Ollama, carmacars-llm): free, private, slower (CPU
 *  only, so up to 5 minutes, after the queue: a person's request goes first). The same step schema as Workers AI, through Ollama's structured outputs. No neurons. */
export function localModel(base: string, model: string, o: { timeoutMs?: number; fetch?: typeof fetch } = {}): AssistantModel {
  return {
    name: 'local', service: 'local',
    async step(system, turns): Promise<ModelResult> {
      const r = await ollamaChat(base, model, { system, user: '', turns: asText(turns), format: STEP_SCHEMA as unknown as Record<string, unknown>, maxTokens: 400, temperature: 0.1, priority: 'person' },
        Math.max(o.timeoutMs ?? 0, 300_000), o.fetch ?? fetch);
      return asStep(r, `local:${model}`);
    }
  };
}

/** REQ-836: the staff assistant on the paid AI API, the same step schema. */
export function apiModel(conf: ApiConf, o: { timeoutMs?: number; fetch?: typeof fetch } = {}): AssistantModel {
  return {
    name: 'api', service: 'local',
    async step(system, turns): Promise<ModelResult> {
      const r = await apiChat(conf, conf.textModel, { system, user: '', turns: asText(turns), format: STEP_SCHEMA as unknown as Record<string, unknown>, maxTokens: 400, temperature: 0.1, priority: 'person' },
        Math.max(o.timeoutMs ?? 0, 120_000), o.fetch ?? fetch);
      return asStep(r, `${conf.provider}:${conf.textModel}`);
    }
  };
}

function asStep(r: ChatOut, model: string): ModelResult {
  if (!r.ok) return { ok: false, reason: r.reason, message: r.message, model };
  const usage = { units: 0, unit: 'neurons' as const };
  const s = steps(jsonIn(r.content));
  return s ? { ok: true, step: s, usage, model: r.model } : { ok: false, reason: 'invalid_output', message: 'The model did not return a step', usage, model: r.model };
}

// ---------------------------------------------------------------- the stub: deterministic, for local work and tests
const DATE = /(\d{4}-\d{2}-\d{2})/g;
/** The stub's step for the staff member's last message: a few phrasings for each tool, so the end-to-end tests drive
 *  every card. It answers with what the real model is told to: a tool and its arguments, a question, or a reply. */
export function fakeStep(text: string, tools: ToolName[]): Step {
  const t = text.trim();
  const l = t.toLowerCase();
  const has = (n: ToolName) => tools.includes(n);
  const dates = [...t.matchAll(DATE)].map((m) => m[1]!);
  const money = /\$\s?([\d,]+(?:\.\d{1,2})?)/.exec(t)?.[1]?.replace(/,/g, '');
  const after = (word: string) => new RegExp(`${word}\\s+(?:the\\s+)?([\\w .-]+?)(?:\\s+(?:to|on|for|at|is|from|now|\\?)\\b|[?.,]|$)`, 'i').exec(t)?.[1]?.trim();
  if (/\b(today|to do|needs doing|my tasks)\b/.test(l) && has('today')) return { action: 'tool', tool: 'today', args: {} };
  if (/\brecord\b.*\b(e-?transfer|cheque|cash|bank transfer)\b/.test(l) && has('record_payment')) {
    const method = /cheque/.test(l) ? 'cheque' : /cash/.test(l) ? 'cash' : /bank transfer/.test(l) ? 'bank_transfer' : 'e_transfer';
    return { action: 'tool', tool: 'record_payment', args: { invoice: /\b(INV-\d+)\b/i.exec(t)?.[1], booking: /\bbooking\s+([A-Z]-?\d+)/i.exec(t)?.[1], amount: money ? Number(money) : undefined, method,
      reference: /\b(?:ref(?:erence)?|#)\s*([A-Z0-9-]{3,})/i.exec(t)?.[1], received_on: dates[0] } };
  }
  if (/\b(who has|where is)\b/.test(l) && has('who_has_car')) return { action: 'tool', tool: 'who_has_car', args: { car: after('(?:who has|where is)') ?? '' } };
  if (/\b(free|available|availability)\b/.test(l) && dates.length >= 2 && has('availability')) {
    const car = /\bis (?:the )?(.+?) (?:free|available)/i.exec(t)?.[1];
    return { action: 'tool', tool: 'availability', args: { pickup_date: dates[0], return_date: dates[1], ...(car ? { car } : {}) } };
  }
  // what a renter owes on a booking (0133): a booking number with "owe"
  if (/\b(owe|owes|owing)\b/.test(l) && /\b[A-Z]-?\d{3,}\b/.test(t) && has('booking_balance')) return { action: 'tool', tool: 'booking_balance', args: { booking: /\b([A-Z]-?\d{3,})\b/.exec(t)![1] } };
  if (/\b(balance|owe|owes|owing)\b/.test(l) && has('owner_balance')) return { action: 'tool', tool: 'owner_balance', args: { owner: /(?:of|does|for)\s+([A-Z][\w'-]+(?: [A-Z][\w'-]+)*)/.exec(t)?.[1] ?? '' } };
  if (/^(find|look up|search)\b/.test(l) && has('find')) {
    const kind = /invoice|inv-/.test(l) ? 'invoice' : /\bowner\b/.test(l) ? 'owner' : /\brenter\b/.test(l) ? 'renter' : /\btoll|notice|ticket\b/.test(l) ? 'toll' : /\bcar\b/.test(l) ? 'car' : 'booking';
    return { action: 'tool', tool: 'find', args: { kind, q: t.replace(/^(find|look up|search)\s+(?:the\s+|a\s+)?(booking|renter|owner|car|invoice|toll notice|toll)?\s*/i, '').trim() || t } };
  }
  if (/\bpublish\b/.test(l) && has('publish_car')) return { action: 'tool', tool: 'publish_car', args: { car: after('publish') ?? '' } };
  if (/\b(rate|rates)\b/.test(l) && money && has('set_rates')) return { action: 'tool', tool: 'set_rates', args: { car: /(?:of|for) (?:the )?(.+?) to \$/i.exec(t)?.[1] ?? '', daily: Number(money) } };
  if (/payment link/.test(l) && has('send_payment_link')) return { action: 'tool', tool: 'send_payment_link', args: { booking: /\b([A-Z]-\d{3,})\b/.exec(t)?.[1], invoice: /\b(INV-\d+)\b/i.exec(t)?.[1] } };
  if (/\bconfirm\b.*\b(toll|notice)\b/.test(l) && has('confirm_toll')) return { action: 'tool', tool: 'confirm_toll', args: { toll: /\b(?:toll|notice)\s+([A-Z0-9-]{3,})/i.exec(t)?.[1] ?? '' } };
  if (/\b(task|remind)\b/.test(l) && has('create_task')) return { action: 'tool', tool: 'create_task', args: { title: (/task:?\s*(.+)$/i.exec(t)?.[1] ?? t).replace(/^to\s+/i, '').slice(0, 200) } };
  if (/\bdraft\b|\bwrite (a )?message\b/.test(l) && has('draft_message')) {
    const name = /\bto (?:renter |owner )?([A-Z][\w'-]+(?: [A-Z][\w'-]+)?)/.exec(t)?.[1] ?? 'there';
    const about = /\babout (.+)$/i.exec(t)?.[1] ?? 'your booking';
    return { action: 'tool', tool: 'draft_message', args: { to: /\bowner\b/.test(l) ? 'owner' : 'renter', name, text: `Hi ${name.split(' ')[0]}, this is CarmaCars about ${about.replace(/[.?!]+$/, '')}. Let us know if you have any questions. Thank you!` } };
  }
  if (/\b(send|make|create)\b.*\boffer\b/.test(l) && has('create_offer')) return { action: 'ask', question: 'Which car, the pickup and return (date and time), and the customer (a name, email or phone on file, or a new customer\'s name, email, mobile and date of birth)?', options: [] };
  if (/\b(add|new)\b.*\brental\b/.test(l) && has('add_rental')) return { action: 'ask', question: 'Which car, the pickup and return (date and time), and the renter\'s name, email and mobile?', options: [] };
  if (/\binsur/.test(l)) return { action: 'reply', reply: 'Marking a car insured is done on the car\'s page, not in the assistant yet.' };
  return { action: 'reply', reply: 'I can tell you what needs doing today, find bookings, renters, owners, cars and invoices, check which cars are free, and prepare changes for you to confirm. What do you need?' };
}

export function fakeModel(): AssistantModel {
  return {
    name: 'fake', service: 'local',
    async step(system, turns, tools): Promise<ModelResult> {
      if (process.env.FAKE_LLM_FAIL === '1') return { ok: false, reason: 'unavailable', message: 'The fake model is set to fail' };
      if (process.env.FAKE_LLM_QUOTA === '1') return { ok: false, reason: 'quota', message: '4006: daily free allocation used' };
      const last = [...turns].reverse().find((x) => x.role === 'user')?.text ?? '';
      // a JSON step typed by a test is used as it is (the end-to-end tests drive every card this way)
      if (last.startsWith('{') && last.endsWith('}')) { try { return { ok: true, step: JSON.parse(last) as Step, usage: { units: 0, unit: 'neurons' }, model: 'fake-assistant-v1' }; } catch { /* a sentence */ } }
      return { ok: true, step: fakeStep(last, tools), usage: { units: Math.ceil(system.length / 40), unit: 'neurons' }, model: 'fake-assistant-v1' };
    }
  };
}
