// A question an agent asks a person (agent_questions, 8011) as its pages read it (app.ask_list, 8012).
export interface Ask {
  id: string; agent?: string | null; agent_name?: string | null; who?: string | null; title: string; body?: string | null; advice?: string | null; entity?: string | null; url?: string | null;
  options: Array<{ key: string; label: string; recommended?: boolean; note?: string | null }>; allow_text?: boolean; asked_at: string; needed_by?: string | null; money_task_id?: string | null;
  /** put off by this person until then */ off_until?: string | null;
  status?: 'open' | 'answered' | 'ended'; answered_by?: string | null; answer_text?: string | null; /** this person answered it */ mine?: boolean | null;
}
export const LATER: ReadonlyArray<readonly [string, string]> = [['30m', 'In 30 minutes'], ['2h', 'In 2 hours'], ['morning', 'At 8 am']];
const WORDS: Record<string, string> = { booking: 'booking', request: 'request', lead: 'lead', chat: 'chat', vehicle: 'car', car: 'car', owner: 'owner', phone_thread: 'conversation', insurer_rental: 'insurance rental', task: 'To do', agent_escalation: 'Agent desk' };
export const openWords = (entity: string | null | undefined): string => `Open the ${WORDS[entity ?? ''] ?? 'record'}`;

/** What the full-screen page does now: `full` covers the screen; `bar` waits in one line (something is being typed, a call is
 *  on, or the record is open beside it); nothing when every question is settled or put off. The one on screen stays on screen
 *  while it is open: a newer one waits its turn. `hold`: somebody signs or hands a car over, maybe with the customer at the
 *  screen: nothing shows until that is done. */
export function askView(list: readonly Ask[], now: number, s: { busy: boolean | 'hold'; aside: readonly string[]; onPage: boolean; shown?: string | null }): { mode: 'none' | 'bar' | 'full'; q: Ask | null; more: number } {
  const due = list.filter((q) => q.status !== 'answered' && q.status !== 'ended' && (!q.off_until || Date.parse(q.off_until) <= now));
  const ready = due.filter((q) => !s.aside.includes(q.id));
  const q = ready.find((x) => x.id === s.shown) ?? ready[0] ?? due[0] ?? null;
  if (!q || s.onPage || s.busy === 'hold') return { mode: 'none', q: null, more: 0 };
  return { mode: s.busy || !ready.length ? 'bar' : 'full', q, more: due.length - 1 };
}

/** What became of the question that was on screen, in one line. */
export function askOutcome(list: readonly Ask[], id: string, now: number): string | null {
  const q = list.find((x) => x.id === id);
  if (!q) return 'This question is no longer needed.';
  if (q.status === 'answered') return q.mine ? (q.answer_text?.startsWith("I'll handle it") ? 'It is on your To do list now.' : 'Sent. The agent gets on with it now.') : `${q.answered_by || 'Somebody else'} answered this first${q.answer_text ? `: ${q.answer_text}` : '.'}`;
  if (q.off_until && Date.parse(q.off_until) > now) return 'Put off for you. The others can still answer.';
  return null;
}
