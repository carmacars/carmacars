// Pure rules copied from the website's people modules (academy/model.ts, academy/practice/model.ts, careers/hire.ts,
// careers/model.ts, admin/applications.ts, meetings/model.ts, company-documents/model.ts and pdf-layout.ts,
// partner-agreements/model.ts, onboarding/missing.ts). Those files are not on metro's watch list: the integrator may move
// them into src/shared.ts and delete this copy.

import { hasContact } from '../../../../../../web/src/features/contact-guard/contact-leaks.ts';
// ---- academy
export type Visual =
  | { kind: 'title'; heading: string; text?: string }
  | { kind: 'chat'; lines: Array<{ who: string; text: string }> }
  | { kind: 'list' | 'steps'; heading: string; items: string[] }
  | { kind: 'money'; heading: string; rows: Array<[string, string]>; total?: [string, string] }
  | { kind: 'rule'; heading: string; text: string; tone?: 'ok' | 'warn' }
  | { kind: 'shot'; heading: string; guide: string; img?: string; text?: string }
  | { kind: 'pic'; heading: string; src: string; alt: string; w: number; h: number; pins?: Array<{ n: number; x: number; y: number; label: string }>; text?: string }
  | { kind: 'compare'; heading: string; alt: string; good: { src: string; text: string; w: number; h: number }; bad: { src: string; text: string; w: number; h: number } }
  | { kind: 'flow'; heading: string; alt: string; steps: Array<{ icon: string; label: string }> }
  | { kind: 'dodont'; heading: string; alt: string; pairs: Array<{ do: string; dont: string }> }
  | { kind: 'icons'; heading: string; alt: string; items: Array<{ icon: string; text: string }> };
export interface Scene { caption: string; say?: string; visual: Visual }
export interface Lesson { id: string; title: string; scenes: Scene[]; viewed?: boolean }
export interface QuizWait { ok: boolean; reason?: 'reading' | 'daily' | 'cooldown'; until?: string; message?: string; read_seconds?: number; tries_left?: number }
export interface SectionView { id: string; slug: string; title: string; blurb: string; path: string; path_title: string; pass_bps: number; passed: boolean; best_bps: number | null; next: string | null;
  lessons: Lesson[]; questions: Array<{ id: string; prompt: string; options: string[] }>; question_count?: number; opened_at?: string | null; quiz?: QuizWait }
export interface QuizFix { wrong: string[]; given: Record<string, number> }
export interface QuizStart { section: string; started_at: string; tries_left?: number; questions: Array<{ id: string; prompt: string; options: string[]; keys: number[]; joke?: number | null }>; fix?: QuizFix }
export interface QuizFixResult { fix: true; passed: false; wrong: string[]; correct: number; total: number; score_bps: number; pass_bps: number; message: string }
export interface QuizResult { correct: number; total: number; score_bps: number; passed: boolean; pass_bps: number; results: Array<{ id: string; given: number | null; answer: number | null; right: boolean; explain: string }>; quiz?: QuizWait; flagged?: boolean; fixed?: boolean }
export interface QuizVoided { voided: true; passed: false; message: string; reasons: string[]; reason_words: string; quiz?: QuizWait }

export const HONEST_NOTE = 'Answer yourself. Using AI tools, browser agents or computer-use software on this test is not allowed and breaks your agreement; CarmaCars may take legal action.';
const OWN_QUIPS = ['Nice try. Funny, but not the answer.', 'Nice try. Good one, wrong one.', 'Nice try. We laughed; the quiz did not.', 'Nice try. Save that one for the townhall.'] as const;
export const ownJokeQuip = (option: string | undefined): string => {
  if (!option) return '';
  let h = 0;
  for (const c of option) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return OWN_QUIPS[h % OWN_QUIPS.length]!;
};
export const words = (s: Scene): string => (s.say && s.say.trim()) || s.caption;
export function sceneMs(s: Scene, speed = 1): number {
  const n = words(s).split(/\s+/).filter(Boolean).length;
  return Math.round(Math.min(20000, Math.max(3000, (n / 2.6) * 1000 + 1200)) / speed);
}
export const pct = (bps: number | null | undefined): string => (bps === null || bps === undefined ? '' : `${Math.floor(bps / 100)}%`);
export function waitLeft(untilIso: string | undefined, now: number): string {
  if (!untilIso) return '';
  const ms = Date.parse(untilIso) - now;
  if (!(ms > 0)) return '';
  const t = Math.ceil(ms / 1000);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}
export function guideHref(ref: string, admin = false): string {
  const [portal = 'va', slug = ''] = ref.split('/');
  const hash = slug ? `#${slug}` : '';
  if (admin) return portal === 'admin' ? `/admin/guide${hash}` : `/admin/guide/${portal}${hash}`;
  if (portal === 'renter') return `/staff/guide/renter${hash}`;
  if (portal === 'field') return `/staff/field/guide${hash}`;
  return `/staff/guide${hash}`;
}
export const shotSrc = (img: string): string => `/guides/img/${img}`;

// ---- practice runs (the late return choice is drawn as a plain choice of its options)
export type Widget =
  | { kind: 'info'; heading: string; rows: Array<[string, string]> }
  | { kind: 'text'; id: string; label: string; type?: 'text' | 'date' | 'number'; expect?: string; forbid?: 'contact'; optional?: boolean; hint: string; multiline?: boolean }
  | { kind: 'dates'; id: string; from: string; to: string; hint: string }
  | { kind: 'choice'; id: string; label: string; options: string[]; answer: number; why: Record<number, string>; hint: string }
  | { kind: 'check'; id: string; label: string; hint: string }
  | { kind: 'photos'; id: string; label: string; shots: string[]; hint: string }
  | { kind: 'price'; heading: string; lines: Array<{ charge_type: string; description: string; amount_cents: number }>; hst: number; total: number; totalLabel?: string; deposit?: number }
  | { kind: 'late'; id: string; late: { options: Array<{ key: string; days?: number; amount_cents?: number }>; daily_cents: number; late_text: string }; answer: string; hint: string }
  | { kind: 'changes'; heading: string; rows: Array<[string, string, string]> };
export interface Inbox { to: 'renter' | 'staff'; via: 'text' | 'email' | 'call'; from: string; subject?: string; body: string; code?: string }
export type Side = 'renter' | 'staff';
export interface PButton { label: string; right?: boolean; why?: string; tone?: 'primary' | 'ghost' }
export interface Step { id: string; at: string; heading: string; say: string; widgets: Widget[]; buttons: PButton[]; result?: string; side?: Side; inbox?: Inbox[] }
export interface Run { code: string; title: string; blurb: string; paths: string[]; real: string; role: string; guides: string[]; labels: Array<[string, string]>; steps: Step[]; renter?: string; group?: string }
export type Values = Record<string, string | boolean | string[] | undefined>;
export type Mode = 'show' | 'own';
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9@.]/g, '').replace(/\.$/, '');
export { hasContact };
export function widgetProblem(w: Widget, v: Values): string | null {
  switch (w.kind) {
    case 'info': case 'price': case 'changes': return null;
    case 'late': return v[w.id] === w.answer ? null : w.hint;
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
export const sideOf = (s: Step): Side => s.side ?? 'staff';
export const switched = (steps: readonly Step[], i: number): boolean => i > 0 && sideOf(steps[i]!) !== sideOf(steps[i - 1]!);
export const inboxAt = (steps: readonly Step[], i: number, to: Side): Inbox[] => steps.slice(0, i + 1).flatMap((s) => s.inbox ?? []).filter((m) => m.to === to).reverse();
export function blocker(step: Step, v: Values): { id: string; hint: string } | null {
  for (const w of step.widgets) { const p = widgetProblem(w, v); if (p && 'id' in w) return { id: w.id, hint: p }; }
  return null;
}
export function choiceWhy(w: Extract<Widget, { kind: 'choice' }>, picked: number): string {
  if (picked === w.answer) return '';
  return w.why[picked] ?? w.hint;
}
export function press(step: Step, v: Values, label: string | null): { ok: boolean; mistake: boolean; message: string } {
  const b = label === null ? null : step.buttons.find((x) => x.label === label);
  if (label !== null && !b) return { ok: false, mistake: false, message: '' };
  if (b && !b.right) return { ok: false, mistake: true, message: b.why ?? 'Not this one. Read the instruction again.' };
  const left = blocker(step, v);
  if (left) return { ok: false, mistake: label !== null, message: `Not yet: ${left.hint}` };
  return { ok: true, mistake: false, message: step.result ?? '' };
}

// ---- hiring
export const HIRE_FUNCTION_LABEL: Record<string, string> = { cs: 'Customer service', fleet: 'Fleet', finance: 'Finance', sales_in_person: 'Sales in person', sales_remote: 'Sales remote', field: 'Field work' };
export type StepState = 'done' | 'waiting' | 'todo';
export interface HireStep { key: string; label: string; state: StepState; detail: string; missing?: string[]; payout_id?: string | null; verify?: boolean }
export interface HireStatus { onboarding: boolean; user_id?: string; name?: string; email?: string; function?: string; function_label?: string; start_on?: string; pay?: string; steps?: HireStep[] }
export interface StandardPay { basis: 'monthly' | 'hourly' | 'commission'; cents: number | null; currency: string | null; text: string }
export interface HirePreview { function: string; functions: Array<{ code: string; label: string }>; start_on: string; pay: { cents: number | null; currency: string | null }; standard_pay: Record<string, StandardPay>; will_do: string[]; outside_area?: boolean }
export const payCents = (typed: string): number | null => {
  const t = (typed ?? '').replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const c = Math.round(Number(t) * 100);
  return c > 0 ? c : null;
};
export const STEP_WORDS: Record<StepState, string> = { done: 'Done', waiting: 'Waiting', todo: 'To do' };
export type ChecklistNext = 'approve' | 'whatsapp' | 'agreement' | 'pay';
export interface ChecklistItem { key: string; label: string; state: StepState; detail: string; next?: ChecklistNext }
export function onboardingChecklist(steps: HireStep[], approval: { step?: string } | null): { items: ChecklistItem[]; next: ChecklistNext | null } {
  const by = (k: string) => steps.find((x) => x.key === k);
  const ag = by('agreement');
  const pay = by('pay');
  const agDone = !ag || ag.state === 'done';
  const items: ChecklistItem[] = [
    approval && approval.step !== 'whatsapp'
      ? { key: 'approve', label: 'Approve their onboarding', state: 'todo', detail: 'Everything is ready: approve and their portal opens.', next: 'approve' }
      : { key: 'approve', label: 'Approve their onboarding', state: approval ? 'waiting' : agDone ? 'done' : 'waiting', detail: approval ? 'Held only by the WhatsApp step below.' : agDone ? 'Nobody is waiting for your approval.' : 'Opens once the staff agreement is signed.' },
    ag
      ? { key: 'agreement', label: 'Staff agreement', state: ag.state, detail: ag.detail, ...(ag.state === 'todo' ? { next: 'agreement' as const } : {}) }
      : { key: 'agreement', label: 'Staff agreement', state: 'done', detail: 'Nothing to sign.' },
    approval && approval.step === 'whatsapp'
      ? { key: 'whatsapp', label: 'WhatsApp groups', state: 'todo', detail: 'Not confirmed yet: confirm they joined and approve in one press.', next: 'whatsapp' }
      : { key: 'whatsapp', label: 'WhatsApp groups', state: approval ? 'done' : 'waiting', detail: approval ? 'Confirmed.' : 'Asked of them after the agreement and the academy.' },
    { key: 'status', label: 'Status', state: steps.length > 0 && steps.every((x) => x.state === 'done') ? 'done' : 'waiting',
      detail: steps.filter((x) => x.state !== 'done').map((x) => x.label).join(', ') || 'Every step is done.', ...(pay && pay.verify && pay.payout_id ? { next: 'pay' as const } : {}) }
  ];
  return { items, next: items.find((i) => i.next)?.next ?? null };
}
export const DECISIONS: Array<[string, string]> = [['hire', 'Hire'], ['maybe', 'Maybe'], ['no', 'No'], ['sales', 'Good fit for Sales instead'], ['no_show', 'No show']];
export interface Criterion { key: string; label: string; weight: number; hint: string }
export function interviewScore(criteria: Criterion[], scores: Record<string, number | undefined>): number | null {
  if (!criteria.some((c) => typeof scores[c.key] === 'number')) return null;
  return Math.round(criteria.reduce((s, c) => s + (scores[c.key] ?? 0) * c.weight, 0) / 5);
}
export const finalScore = (screening: number | null, interview: number | null): number | null => (interview === null ? null : Math.round(((screening ?? 0) * 0.4 + interview * 0.6) * 10) / 10);

// ---- owner applications
export const CHECKS: Array<[string, string]> = [['licence', 'Driver\'s licence'], ['ownership', 'Ownership'], ['insurance', 'Insurance'], ['lender', 'Lender or lessor']];
export const CHECK_RESULT: Record<string, string> = { ok: 'Checked, fine', problem: 'Problem', not_needed: 'Not needed', not_checked: 'Not checked' };

// ---- government forms
export const readableMissing = (list: readonly string[]): string[] => {
  const w = list.filter((m) => !/^PDF field /.test(m));
  return w.length || !list.length ? w : ['a box of the official form (we fill it in)'];
};

// ---- meetings
export interface MeetingPerson { user_id: string; name: string }
export interface Meeting { id: string; title: string; mode: 'video' | 'phone'; starts_at: string; ends_at: string; status: 'booked' | 'cancelled'; minutes: number; note: string; booked_by: 'staff' | 'lead'; cancel_reason: string | null; cancelled_at: string | null;
  organizer: MeetingPerson; people: MeetingPerson[]; lead: { id: string; name: string } | null; mine: boolean; can_change: boolean; join_open: boolean }
export interface Hours { weekday: number; from: string; to: string }
export interface MeetingsPage { me: string; admin: boolean; scope: 'mine' | 'all'; upcoming: Meeting[]; past: Meeting[]; people: Array<MeetingPerson & { admin: boolean }>; hours: Hours[]; minutes: number; days_ahead: number; in_site: boolean }
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export const LENGTHS = [15, 30, 45, 60, 90] as const;
const TZ = 'America/Toronto';
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayLabel = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' });
const timeLabel = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
export const clock = (iso: string): string => timeLabel.format(new Date(iso)).replace(/\s?a\.m\./i, ' am').replace(/\s?p\.m\./i, ' pm');
export const dayOf = (iso: string): string => dayLabel.format(new Date(iso));
export const span = (from: string, to: string): string => `${dayOf(from)}, ${clock(from)} to ${clock(to)}`;
export function groupSlots(slots: string[]): Array<{ key: string; label: string; times: Array<{ iso: string; label: string }> }> {
  const out: Array<{ key: string; label: string; times: Array<{ iso: string; label: string }> }> = [];
  for (const iso of [...slots].sort()) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) continue;
    const key = dayKey.format(d);
    let g = out[out.length - 1];
    if (!g || g.key !== key) { g = { key, label: dayLabel.format(d), times: [] }; out.push(g); }
    g.times.push({ iso: d.toISOString(), label: clock(iso) });
  }
  return out;
}
export const hoursRows = (h: Hours[]): Array<{ weekday: number; on: boolean; from: string; to: string }> => WEEKDAYS.map((_, i) => {
  const b = h.find((x) => x.weekday === i + 1);
  return { weekday: i + 1, on: !!b, from: b?.from ?? '09:00', to: b?.to ?? '17:00' };
});
export const extraBlocks = (h: Hours[]): Hours[] => h.filter((b, i) => h.findIndex((x) => x.weekday === b.weekday) !== i);
export const whenToronto = (iso: string): string => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

// ---- company documents
export const itemOwner = (key: string): number => (/^s[1-9]_/.test(key) ? Number(key[1]) : 0);
export const fieldLabel = (k: string): string => { const s = k.replace(/^s[1-9]_/, '').replace(/_/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
export interface CompanyDocAdmin { id: string; name: string; email: string }
export type BoxKind = 'signature' | 'initials' | 'name' | 'date';
export interface Box { kind: BoxKind; page: number; x: number; y: number; w: number; h: number; signer: number }
const CODE: Record<BoxKind, string> = { signature: 's', initials: 'i', name: 'n', date: 'd' };
const KIND = Object.fromEntries(Object.entries(CODE).map(([k, c]) => [c, k as BoxKind])) as Record<string, BoxKind>;
export const BOX_LABEL: Record<BoxKind, string> = { signature: 'Signature', initials: 'Initials', name: 'Printed name', date: 'Date' };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const r3 = (n: number) => Math.round(n * 1000) / 1000;
export function fitBox(b: Box): Box {
  const w = clamp(b.w, 0.04, 1), h = clamp(b.h, 0.012, 1);
  return { kind: b.kind, page: Math.max(1, Math.floor(b.page)), w: r3(w), h: r3(h), x: r3(clamp(b.x, 0, 1 - w)), y: r3(clamp(b.y, 0, 1 - h)), signer: Math.max(0, Math.floor(b.signer)) };
}
export const serializeLayout = (boxes: Box[]): string => boxes.map((b) => { const f = fitBox(b); return `${CODE[f.kind]},${f.page},${f.x},${f.y},${f.w},${f.h},${f.signer}`; }).join(';');
export function parseLayout(s: string | null | undefined): Box[] {
  const out: Box[] = [];
  for (const part of (s ?? '').split(';')) {
    const p = part.trim().split(',');
    if (p.length !== 7 || !KIND[p[0]!]) continue;
    const n = p.slice(1).map(Number);
    if (n.some((x) => !Number.isFinite(x)) || n[0]! < 1 || n[5]! < 0) continue;
    out.push(fitBox({ kind: KIND[p[0]!]!, page: n[0]!, x: n[1]!, y: n[2]!, w: n[3]!, h: n[4]!, signer: n[5]! }));
  }
  return out;
}
export function layoutProblems(boxes: Box[], signers: number): string[] {
  const p: string[] = [];
  if (boxes.length > 60) p.push(`At most 60 boxes: remove ${boxes.length - 60}.`);
  else if (serializeLayout(boxes).length > 2000) p.push('Too many boxes to keep: remove some.');
  for (let i = 0; i < signers; i++) if (!boxes.some((b) => b.signer === i && b.kind === 'signature')) p.push(`Signer ${i + 1} has no signature box.`);
  if (boxes.some((b) => b.signer >= signers)) p.push('A box belongs to a signer who is not on the list.');
  return p;
}

// ---- partner agreements
export type FieldKind = 'signature' | 'initials' | 'date' | 'name' | 'text';
export const FIELD_KINDS: Array<{ kind: FieldKind; label: string }> = [
  { kind: 'signature', label: 'Signature' }, { kind: 'initials', label: 'Initials' }, { kind: 'date', label: 'Date signed' }, { kind: 'name', label: 'Renter name' }, { kind: 'text', label: 'Text from the booking' }];
export type FieldSource = 'booking_number' | 'renter_email' | 'renter_phone' | 'renter_address' | 'licence_number' | 'car' | 'plate' | 'pickup' | 'return' | 'fixed';
export const SOURCES: Array<{ source: FieldSource; label: string }> = [
  { source: 'booking_number', label: 'Booking number' }, { source: 'renter_email', label: 'Renter email' }, { source: 'renter_phone', label: 'Renter phone' }, { source: 'renter_address', label: 'Renter address' },
  { source: 'licence_number', label: 'Licence number' }, { source: 'car', label: 'Car' }, { source: 'plate', label: 'Plate' }, { source: 'pickup', label: 'Pickup date and time' }, { source: 'return', label: 'Return date and time' }, { source: 'fixed', label: 'Fixed text' }];
export interface Field { id: string; kind: FieldKind; page: number; x: number; y: number; w: number; h: number; label?: string; source?: FieldSource; value?: string }
export interface PageSize { w: number; h: number }
export const fieldName = (f: Field): string => `${f.label || FIELD_KINDS.find((k) => k.kind === f.kind)?.label || f.kind}, page ${f.page}`;
