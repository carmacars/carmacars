// A question an agent asks a person (agent_questions, 8011) as its pages read it (app.ask_list, 8012).
export interface Ask {
  id: string; agent?: string | null; agent_name?: string | null; who?: string | null; title: string; body?: string | null; advice?: string | null; entity?: string | null; url?: string | null;
  options: Array<{ key: string; label: string; recommended?: boolean; note?: string | null }>; allow_text?: boolean; asked_at: string; needed_by?: string | null; money_task_id?: string | null;
  /** put off by this person until then */ off_until?: string | null;
}
export const LATER: ReadonlyArray<readonly [string, string]> = [['30m', 'In 30 minutes'], ['2h', 'In 2 hours'], ['morning', 'Tomorrow, 8 am']];
const WORDS: Record<string, string> = { booking: 'booking', request: 'request', lead: 'lead', chat: 'chat', vehicle: 'car', car: 'car', owner: 'owner', phone_thread: 'conversation', insurer_rental: 'insurance rental', task: 'To do', agent_escalation: 'Agent desk' };
export const openWords = (entity: string | null | undefined): string => `Open the ${WORDS[entity ?? ''] ?? 'record'}`;

/** What the full-screen page does now: `full` covers the screen; `bar` waits in one line (something is being typed, a call is
 *  on, or the record is open beside it); nothing when every question is settled or put off. */
export function askView(list: readonly Ask[], now: number, s: { busy: boolean; aside: string | null; onPage: boolean }): { mode: 'none' | 'bar' | 'full'; q: Ask | null; more: number } {
  const due = list.filter((q) => !q.off_until || Date.parse(q.off_until) <= now || (!!q.needed_by && Date.parse(q.needed_by) <= now));
  const q = due[0] ?? null;
  if (!q || s.onPage) return { mode: 'none', q: null, more: 0 };
  return { mode: s.busy || s.aside === q.id ? 'bar' : 'full', q, more: due.length - 1 };
}
