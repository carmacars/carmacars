// REQ-786: the academy's practice runs (learn by doing). A run copies a real portal screen, step by step: the same
// labels, the same order, sample data. Nothing in a run reaches the database except the person's own "done" (one row of
// academy_practice_done, written when they finish). No offer, booking, payment, text, email or notice is ever made: the
// buttons of a run change only this page's state. Pure: the player (Practice.tsx) and the unit tests (practice.test.ts) use it.

import type { LateKey, LateReturn } from '../../handover/late-return.ts';
import { choiceProblem } from '../../handover/late-return.ts';
import { hasContact } from '../../contact-guard/contact-leaks.ts';

/** The academy paths that have practice runs. The Admin path has none (Admins and the role agents are not held by them). */
export const PRACTICE_PATHS = ['cs', 'sales_in_person', 'sales_remote', 'field', 'finance', 'fleet', 'growth'] as const;
export type PracticePath = (typeof PRACTICE_PATHS)[number];

export type Widget =
  /** what the person sees on the screen or hears from the customer: read it to do the step right */
  | { kind: 'info'; heading: string; rows: Array<[string, string]> }
  /** a box to type in. expect: the right value (compared without spaces, case or punctuation); forbid: what must not be in it */
  | { kind: 'text'; id: string; label: string; type?: 'text' | 'date' | 'number'; expect?: string; forbid?: 'contact'; optional?: boolean; hint: string; multiline?: boolean }
  /** pickup and return: both set, the return after the pickup */
  | { kind: 'dates'; id: string; from: string; to: string; hint: string }
  /** one choice of several (the real screen's options); why[i]: what is wrong with option i */
  | { kind: 'choice'; id: string; label: string; options: string[]; answer: number; why: Record<number, string>; hint: string }
  /** a box to tick (must: the right state) */
  | { kind: 'check'; id: string; label: string; hint: string }
  /** photos to take (a tap takes a sample photo) */
  | { kind: 'photos'; id: string; label: string; shots: string[]; hint: string }
  /** REQ-794: the real price box of the renter portal (PriceBreakdown), with sample lines: only to read */
  | { kind: 'price'; heading: string; lines: Array<{ charge_type: string; description: string; amount_cents: number }>; hst: number; total: number; totalLabel?: string; deposit?: number }
  /** REQ-794: the real late return choice of the return screen and the booking (LateReturnChoice), with a sample late return */
  | { kind: 'late'; id: string; late: LateReturn; answer: LateKey; hint: string }
  /** REQ-794: before and after, as the renter's offer page shows what changed */
  | { kind: 'changes'; heading: string; rows: Array<[string, string, string]> };

/** REQ-794: a text or an email that reaches a phone in the run (a code pops up as the real phone shows it). */
export interface Inbox { to: 'renter' | 'staff'; via: 'text' | 'email' | 'call'; from: string; subject?: string; body: string; code?: string }
/** REQ-794: whose screen a step is on: the renter's phone or the staff portal. */
export type Side = 'renter' | 'staff';

/** A button of the screen. right: the one to press now; why: what pressing a wrong one would have done. */
export interface Button { label: string; right?: boolean; why?: string; tone?: 'primary' | 'ghost' }
export interface Step {
  id: string;
  /** the real page's address and the heading of the part of it this step is on */
  at: string;
  heading: string;
  /** the instruction, as Guide me says it */
  say: string;
  widgets: Widget[];
  /** none: a Continue button of the coach (the step is one part of a longer page) */
  buttons: Button[];
  /** what the real portal would have done now (said after the step, never done) */
  result?: string;
  /** REQ-794: the renter's phone or the staff portal (default: the staff portal) */
  side?: Side;
  /** REQ-794: texts and emails that arrive when the step opens */
  inbox?: Inbox[];
}
export interface Run {
  code: string;
  title: string;
  blurb: string;
  paths: PracticePath[];
  /** the real page it copies, and the role menu shown beside it */
  real: string;
  role: string;
  /** the data-guide names of the real screens it follows (practice.test.ts checks every one still exists) */
  guides: string[];
  /** [file under web/src, label]: every label the run copies (practice.test.ts checks every one is still in that file) */
  labels: Array<[string, string]>;
  steps: Step[];
  /** REQ-794: the renter of the run as the phone shows them (a run with renter steps) */
  renter?: string;
  /** REQ-794: the group on the academy list */
  group?: string;
}

export type Values = Record<string, string | boolean | string[] | undefined>;
export type Mode = 'show' | 'own';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9@.]/g, '').replace(/\.$/, '');
/** A phone number or email address that is not ours (REQ-613, REQ-1072): our own number and carmacars.ca addresses are fine. */
export { hasContact };

/** Why a widget is not right yet (null: it is right, or it is only to read). */
export function widgetProblem(w: Widget, v: Values): string | null {
  switch (w.kind) {
    case 'info': case 'price': case 'changes': return null;
    case 'late': {
      const c = lateValue(v[w.id]);
      if (c.option !== w.answer) return w.hint;
      return choiceProblem(c, w.late);
    }
    case 'text': {
      const t = String(v[w.id] ?? '').trim();
      if (!t) return w.optional ? null : w.hint;
      if (w.forbid === 'contact' && hasContact(t)) return 'Take out the phone number or the email address: only our own number and carmacars.ca addresses may go to a customer.';
      if (w.expect !== undefined && !norm(t).includes(norm(w.expect))) return w.hint;
      return null;
    }
    case 'dates': {
      const a = Date.parse(String(v[`${w.id}.from`] ?? '')), b = Date.parse(String(v[`${w.id}.to`] ?? ''));
      return Number.isFinite(a) && Number.isFinite(b) && b > a ? null : w.hint;
    }
    case 'choice': return v[w.id] === String(w.answer) ? null : w.hint;
    case 'check': return v[w.id] === true ? null : w.hint;
    case 'photos': { const got = (v[w.id] as string[] | undefined) ?? []; return w.shots.every((s) => got.includes(s)) ? null : w.hint; }
  }
}

/** REQ-794: the late return choice as a step keeps it (a JSON string in the values). */
export function lateValue(x: Values[string]): { option: LateKey | ''; days: string; amount: string; reason: string } {
  const empty = { option: '' as const, days: '', amount: '', reason: '' };
  if (typeof x !== 'string' || !x) return empty;
  try { return { ...empty, ...(JSON.parse(x) as object) }; } catch { return empty; }
}

/** REQ-794: whose phone or screen each step is on, and which steps change it (the coach says so). */
export const sideOf = (s: Step): Side => s.side ?? 'staff';
export function switched(steps: readonly Step[], i: number): boolean { return i > 0 && sideOf(steps[i]!) !== sideOf(steps[i - 1]!); }

/** REQ-794: the messages on a phone up to and including step i, newest first. */
export function inboxAt(steps: readonly Step[], i: number, to: Side): Inbox[] {
  return steps.slice(0, i + 1).flatMap((s) => s.inbox ?? []).filter((m) => m.to === to).reverse();
}

/** The first thing left to do on the step (its widget id and the hint), or null when every widget is right. */
export function blocker(step: Step, v: Values): { id: string; hint: string } | null {
  for (const w of step.widgets) {
    const p = widgetProblem(w, v);
    if (p && 'id' in w) return { id: w.id, hint: p };
  }
  return null;
}

/** What the "wrong pick" line says when an option is chosen: '' when it is the right one. */
export function choiceWhy(w: Extract<Widget, { kind: 'choice' }>, picked: number): string {
  if (picked === w.answer) return '';
  return w.why[picked] ?? w.hint;
}

export interface Press { ok: boolean; mistake: boolean; message: string }
/** A button pressed (null: the coach's Continue). Wrong button: a mistake with why. Right button too early: a mistake that
 *  names what is left, as the real screen would refuse it. */
export function press(step: Step, v: Values, label: string | null): Press {
  const b = label === null ? null : step.buttons.find((x) => x.label === label);
  if (label !== null && !b) return { ok: false, mistake: false, message: '' };
  if (b && !b.right) return { ok: false, mistake: true, message: b.why ?? 'Not this one. Read the instruction again.' };
  const left = blocker(step, v);
  if (left) return { ok: false, mistake: label !== null, message: `Not yet: ${left.hint}` };
  return { ok: true, mistake: false, message: step.result ?? '' };
}

/** The runs of a person's paths, each once, in the order of the list. */
export function runsFor<T extends { code: string; paths: readonly string[] }>(runs: readonly T[], paths: readonly string[]): T[] {
  return runs.filter((r) => r.paths.some((p) => paths.includes(p)));
}

/** The words of the practice summary on the academy home. */
export function practiceWords(done: number, total: number, required: boolean): string {
  if (!total) return '';
  if (done >= total) return `Practice done: ${total} of ${total} runs.`;
  return `Practice: ${done} of ${total} runs done.${required ? ' Finish every run of your role before your portal opens.' : ''}`;
}

/** REQ-786: a practice run as the database reports it for a person (app.academy_practice). */
export interface PracticeRow { code: string; title: string; paths: string[]; required: boolean; done: boolean; done_at: string | null; mode: Mode | null; mistakes: number | null; seconds: number | null; times: number | null }
export interface PracticeState { left: number; exempt: boolean; all?: boolean; runs: PracticeRow[] }
