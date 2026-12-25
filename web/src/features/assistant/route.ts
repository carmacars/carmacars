// REQ-1403: the questions staff ask most, understood in plain code: a tool and its arguments, with no model call. Anything it is
// not sure of goes to the model (agent.ts). Pure.
import { addDays, datesIn, rangeIn } from '../chat/when.ts';
import { TOOLS, type ToolName } from './tools.ts';

/** sure: the card is the whole answer; without it the model still words the answer from what was read. */
export interface Routed { tool: ToolName; args: Record<string, unknown>; sure: boolean; /** another role's work: said at once, nothing is read */ denied?: string }
/** Whose work a question is, for a person whose portal does not show it. */
const WHOSE: Partial<Record<ToolName, string>> = {
  schedule: 'Bookings are for customer service, Sales, Finance, Fleet and Admins.', cars_now: 'Bookings are for customer service, Sales, Finance, Fleet and Admins.', booking: 'Bookings are for customer service, Sales, Finance, Fleet and Admins.',
  who_owes: 'What renters owe is for Finance, Fleet, customer service and Admins.', leads: 'Leads are for Sales, customer service and Admins.', waiting: 'Unanswered messages are for customer service and Admins.',
  team: 'Only an Admin sees who works.', month_money: 'The month\'s money is for Finance and Admins.', open_questions: 'Only an Admin sees that.'
};

/** A booking number as people type it: CC-10991, cc 10991, S-00007. A car code is CC- and four letters or digits (CC-7F3A). */
const BOOKING = /\b(CC|S|R)[\s-]?(\d{5,6})\b/i;
export function bookingIn(text: string): string | null {
  const m = BOOKING.exec(text);
  return m ? `${m[1]!.toUpperCase()}-${m[2]}` : null;
}

const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
/** The days a staff question is about: one day, a weekend (both its days), a week from Monday to Sunday, or the dates named. */
export function daysIn(text: string, today: string): { from: string; to: string } | null {
  const t = text.toLowerCase();
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  if (/\byesterday\b/.test(t)) return { from: addDays(today, -1), to: addDays(today, -1) };
  if (/\bnext (few|couple( of)?) days\b/.test(t)) return { from: today, to: addDays(today, 3) };
  const next = /\bnext (\d{1,2}) days\b/.exec(t);
  if (next) return { from: today, to: addDays(today, Math.min(Number(next[1]), 60)) };
  if (/\bnext week\b/.test(t)) return { from: addDays(monday, 7), to: addDays(monday, 13) };
  if (/\blast week\b/.test(t)) return { from: addDays(monday, -7), to: addDays(monday, -1) };
  if (/\bthis week\b/.test(t) && !/weekend/.test(t)) return { from: today, to: addDays(monday, 6) };
  const r = rangeIn(text, today);
  // a rental's weekend ends on Monday morning; the days of a weekend are Saturday and Sunday
  if (r) return /\bweekend\b/.test(t) && datesIn(text.replace(/weekend/gi, ''), today).length === 0 ? { from: r.from, to: addDays(r.to, -1) } : r;
  const d = datesIn(text, today);
  return d.length ? { from: d[0]!, to: d[0]! } : null;
}

const CHANGE = /^(please |can you |could you |pls )*(add|create|make|record|send|publish|set|book|mark|draft|write|email|text|charge|cancel|extend|change|update|confirm|remind|assign|refund|release|waive|move|delete|remove|call|message|tell|ask|reply)\b/;
const HOW = /\b(how (do|can|should|would|to|does)|where (do|can|should) (i|we|you)|what (do|should) (i|we) do|what happens (when|if)|steps (to|for)|show me how)\b/;
const PICKUP = /\b(pick(ing|s|ed)?[\s-]?ups?|going out|goes out|go out|check(ing)?[\s-]?ins?|leaving|hand(ing)?[\s-]?overs?|deliver(y|ies))\b/;
const RETURN = /\b(return(s|ing|ed)?|com(e|es|ing) back|due (back|in)|check(ing)?[\s-]?outs?|drop(ping|s)?[\s-]?offs?|back (today|tomorrow|this|on))\b/;
const LATE = /\b(overdue|late|not (been )?returned|past due)\b/;
const OWE = /\b(owe|owes|owing|unpaid|outstanding|balances?|behind on)\b/;

/** The tool that answers the question, or null when the model must read it. */
export function route(text: string, today: string, tools: ToolName[]): Routed | null {
  const t = text.trim().toLowerCase().replace(/[’`]/g, "'").replace(/[?!.]+$/, '').replace(/\s+/g, ' ');
  if (!t || t[0] === '{' || t.length > 160 || CHANGE.test(t)) return null;
  const words = t.split(' ').length;
  const go = (tool: ToolName, args: Record<string, unknown>, sure: boolean): Routed | null => (TOOLS[tool].change ? null : tools.includes(tool) ? { tool, args, sure } : WHOSE[tool] ? { tool, args, sure: true, denied: WHOSE[tool]! } : null);
  const num = bookingIn(text);
  if (HOW.test(t) && !num) return go('how_to', { question: text.trim() }, false);
  if (num) return go('booking', { booking: num }, words <= 3);
  // a condition the card may not answer on its own ("... that are not paid", "with no deposit") is worded by the model
  const more = /\b(without|with no|not paid|unpaid|which of|but|except|and (also|how|who|what|is|are)|why|average|most|least|compare)\b/.test(t);
  const sure = words <= 11 && !more;
  if (/\b(questions?|you|assistant)\b/.test(t) && /\b(could|can|did|do|are|were)( you| they)? ?(not|n't) (be |been )?answer|\b(couldn't|can't|cannot|didn't) (you |be )?answer/.test(t)) return go('open_questions', {}, true);
  if (/\b(needs? doing|to[\s-]?do('?s)?( list)?|my (tasks|jobs|queue)|what('s| is| do i have) (on|to do|next)( today| for me)?)\b/.test(t) && !PICKUP.test(t) && !/tomorrow/.test(t)) return go('today', {}, sure);
  if (/\b(policy|policies|our rules?|are (renters|customers|they|pets|dogs) allowed|under \d\d|minimum age|how old|cancellation|grace period)\b/.test(t)) return go('policy', { question: text.trim() }, false);
  if (/\bmy (next )?shifts?\b|\bwhen (do|am) i work/.test(t)) return go('my_shifts', {}, sure);
  if (/\bwho('s| is| are)?( all)? (is |are )?(working|on shift|clocked in|on duty|scheduled)\b|\b(who|anyone) works\b/.test(t)) return go('team', { day: daysIn(text, today)?.from ?? today }, sure);
  if (OWE.test(t) && /\b(who|which|list|show|all|renters?|customers?|any(one|body)?)\b/.test(t) && !/\bowners?\b|\bowes? (to )?owner/.test(t)) return go('who_owes', {}, sure);
  if (/\b(leads?|enquir(y|ies)|inquir(y|ies))\b/.test(t)) return go('leads', /\btoday\b/.test(t) ? { days: 1 } : /\bthis week\b/.test(t) ? { days: 7 } : {}, sure);
  if (/\b(unanswered|waiting for (a |an |our )?(reply|answer|response)|missed calls?|needs? (a )?reply|haven't (we )?(replied|answered))\b/.test(t)) return go('waiting', {}, sure);
  if (/\b(revenue|how much (did|have) we (make|made|earn|collect)|money (in|came in)|sales (this|last) month|profit)\b/.test(t)) return go('month_money', /\blast month\b/.test(t) ? { month: lastMonth(today) } : {}, words <= 8 && !more);
  if (LATE.test(t) && (/\b(cars?|vehicles?|rentals?|returns?|bookings?|renters?|back|who|what('s| is))\b/.test(t) || words <= 2) && !/\b(pay|payments?|invoices?|fees?|tasks?)\b/.test(t)) return go('cars_now', { show: 'overdue' }, sure);
  const p = PICKUP.test(t), r = RETURN.test(t), both = /\b(schedule|bookings?|calendar)\b/.test(t) && !!daysIn(text, today);
  if ((p || r || both) && !/\bis (the|my|a)\b/.test(t)) {
    const d = daysIn(text, today) ?? (/\b(next|upcoming|coming)\b/.test(t) ? { from: today, to: addDays(today, 7) } : { from: today, to: today });
    return go('schedule', { ...d, side: p && !r ? 'pickup' : r && !p ? 'return' : 'both' }, sure);
  }
  if (/\b(how many|which|what|list|show|count|number of)\b/.test(t) && /\b(rented( out)?|on (rent|trip|the road)|(are|cars) out|out (right )?now|out on rent)\b/.test(t)) return go('cars_now', { show: 'out' }, sure);
  if (/\b(in the shop|in (the )?(garage|maintenance|service)|out of service|being (fixed|repaired|serviced))\b/.test(t) && /\b(cars?|which|what|how many)\b/.test(t)) return go('cars_now', { show: 'shop' }, sure);
  const who = /^(?:who (?:has|is (?:in|driving)|took|got)|where(?:'s| is)) (?:the |our |my )?(.{2,60}?)(?: (?:right )?now| at the moment| today| currently)?$/.exec(t);
  if (who && !/\b(settings?|page|button|menu|guide|form)\b/.test(who[1]!)) return go('who_has_car', { car: who[1]! }, sure) ?? go('car', { car: who[1]! }, sure);
  if (/\b(free|available|availability)\b/.test(t)) {
    const d = daysIn(text, today);
    const to = d && (/\bweekend\b/.test(t) || d.to === d.from ? addDays(d.to, 1) : d.to);
    const m = /^(?:is|are) (?:the |our |any )?(.+?) (?:free|available)\b/.exec(t) ?? /^(?:which|what|any|show|list|how many)(?: me)? (?:the )?(.+?)(?: (?:is|are|do we have))? (?:free|available)\b/.exec(t);
    const car = m?.[1]?.replace(/\b(cars?|vehicles?|ones?|of (our|the)|is|are|do we have|there|any|all)\b/g, '').trim();
    if (!d || (/\b(now|right now|today)\b/.test(t) && !car)) return d && !/\b(now|today)\b/.test(t) ? null : car ? go('availability', { pickup_date: today, return_date: addDays(today, 1), car }, sure) : go('cars_now', { show: 'free' }, sure);
    if (d.from < today) return null;
    return go('availability', { pickup_date: d.from, return_date: to, ...(car ? { car } : {}) }, sure && (!!car || /^(which|what|how many|any|show|list|cars?)\b/.test(t)));
  }
  return null;
}

export function lastMonth(today: string): string {
  const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}
