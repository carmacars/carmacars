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
const MONTH = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** A whole month: "last month", "next month", "in January", "November 2026". With no year: the one ahead, or the last one for money. */
export function monthIn(text: string, today: string, past = false): string | null {
  const t = text.toLowerCase();
  if (/\blast month\b/.test(t)) return shiftMonth(today, -1);
  if (/\bnext month\b/.test(t)) return shiftMonth(today, 1);
  if (/\bthis month\b/.test(t)) return today.slice(0, 7);
  const m = new RegExp(`\\b(in |for |of |last |during )?(${MONTH.join('|')})\\b(?! \\d{1,2}\\b)(?: (20\\d\\d))?`).exec(t);
  if (!m || (m[2] === 'may' && !m[1] && !m[3]) || /\d(st|nd|rd|th)?( of)? $/.test(t.slice(0, m.index))) return null;
  const mm = String(MONTH.indexOf(m[2]!) + 1).padStart(2, '0'), y = Number(today.slice(0, 4)), now = today.slice(5, 7);
  return `${m[3] ?? (past || m[1] === 'last ' ? (mm > now ? y - 1 : y) : mm < now ? y + 1 : y)}-${mm}`;
}
function shiftMonth(today: string, n: number): string {
  const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}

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
  const month = monthIn(text, today);
  if (month) return { from: `${month}-01`, to: addDays(`${shiftMonth(`${month}-01`, 1)}-01`, -1) };
  const r = rangeIn(text, today);
  // a rental's weekend ends on Monday morning; the days of a weekend are Saturday and Sunday
  if (r) return /\bweekend\b/.test(t) && datesIn(text.replace(/weekend/gi, ''), today).length === 0 ? { from: r.from, to: addDays(r.to, -1) } : r;
  const d = datesIn(text, today);
  return d.length ? { from: d[0]!, to: d[0]! } : null;
}

const CHANGE = /^(please |can you |could you |pls )*(add|create|make|record|send|publish|set|book|mark|draft|write|email|text|charge|cancel|extend|change|update|confirm|remind|assign|refund|release|waive|move|delete|remove|call|message|tell|ask|reply)\b/;
/** A change asked for further in the sentence: "reschedule tomorrow's pickup", "CC-10991 mark paid". No card answers it. */
const ASKS = /\b(reschedule|postpone|push|cancel|mark|move|swap|switch|extend|refund|waive|release|shorten|assign|charge|book|send|change|delete|remove|fix)\b/;
export const asksChange = (text: string): boolean => { const t = text.trim().toLowerCase(); return CHANGE.test(t) || (ASKS.test(t) && !HOW.test(t)); };
/** A time the plain code did not read must never become "today". */
const TIME = /\b(yesterday|tonight|tomorrow|ago|since|last|next|past|weeks?|weekend|months?|years?|mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun|(mon|tues|wednes|thurs|fri|satur|sun)days?|january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b/;
const FEE = /\b(fees?|price|prices|cost|costs|charges?|charged|how much)\b/;
/** The words of a question about the calendar. A word left over is a person, a car or a condition the list does not answer by itself. */
const PLAIN = new Set(("who who's whos what what's whats which when is are was were be the a an of on for in to at from by and or any all how many much number count list show me give do does did we us our i there "
  + 'have has got getting going coming come comes goes go out in up ups off back car cars vehicle vehicles rental rentals renter renters customer customers client clients people person anyone anybody booking bookings schedule scheduled calendar '
  + 'pickup pickups pick picks picked picking picking-up pick-up pick-ups checkin checkins check checks checking check-in check-ins leaving handover handovers hand hand-over delivery deliveries deliver return returns returned returning due dropoff dropoffs drop drops drop-off drop-offs dropping '
  + 'overdue late today today\'s tonight tomorrow tomorrow\'s yesterday yesterday\'s this next last upcoming few couple days day week weeks weekend month now right currently still please need needs supposed expected left rented rent trip road mon tue tues wed thu thur thurs fri sat sun monday tuesday wednesday thursday friday saturday sunday '
  + MONTH.join(' ') + ' jan feb mar apr jun jul aug sep sept oct nov dec').split(' '));
const CONDITION = /^(without|with|no|not|deposits?|signed|unsigned|signature|agreements?|ids?|licen[cs]es?|paid|unpaid|assigned|unassigned|nobody|missing|ready|verified|that|but|yet|haven't|hasn't|aren't|isn't|their|them)$/;
/** 'plain': the list is the answer. 'condition': the model words it from the list. 'other': another question. */
function leftOver(t: string): 'plain' | 'condition' | 'other' {
  const rest = t.replace(/[,.;:()]/g, ' ').split(/\s+/).filter((w) => w && !PLAIN.has(w) && !/^\d+(st|nd|rd|th)?$|^\d{4}-\d\d-\d\d$|^\d+\/\d+$/.test(w));
  return !rest.length ? 'plain' : rest.every((w) => CONDITION.test(w)) ? 'condition' : 'other';
}
const HOW = /\b(how (do|can|should|would|to|does)|where (do|can|should) (i|we|you)|what (do|should) (i|we) do|what happens (when|if)|steps (to|for)|show me how)\b/;
const PICKUP = /\b(pick(ing|s|ed)?[\s-]?ups?|going out|goes out|go out|check(ing)?[\s-]?ins?|leaving|hand(ing)?[\s-]?overs?|deliver(y|ies))\b/;
const RETURN = /\b(return(s|ing|ed)?|com(e|es|ing) back|due (back|in)|check(ing)?[\s-]?outs?|drop(ping|s)?[\s-]?offs?|back (today|tomorrow|this|on))\b/;
const LATE = /\b(overdue|late|not (been )?returned|past due)\b/;
const OWE = /\b(owe|owes|owing|unpaid|outstanding|balances?|behind on)\b/;

const FACT = { signed: /\b(signed|sign|signature)\b/, id: /\b(id|licen[cs]e)\b/, paid: /\b(paid|pay|owe|owes|owing)\b/ };
/** The question is that fact and nothing else ("is the deposit paid" and "when was it signed" are not). */
const FACT_ONLY = /^(is|has|was|did)(\s+(the|this|it|booking|rental|renter|customer|agreement|contract|for|of|on|been|yet|already|fully|all|in full|signed|sign|id|licen[cs]e|verified|checked|paid|pay))*\s*$/;

/** The tool that answers the question, or null when the model must read it. */
export function route(text: string, today: string, tools: ToolName[]): Routed | null {
  const t = text.trim().toLowerCase().replace(/[’`]/g, "'").replace(/[?!.]+$/, '').replace(/\s+/g, ' ');
  if (!t || t[0] === '{' || t.length > 160 || CHANGE.test(t) || asksChange(t)) return null;
  const words = t.split(' ').length;
  const go = (tool: ToolName, args: Record<string, unknown>, sure: boolean): Routed | null => (TOOLS[tool].change ? null : tools.includes(tool) ? { tool, args, sure } : WHOSE[tool] ? { tool, args, sure: true, denied: WHOSE[tool]! } : null);
  const num = bookingIn(text);
  if (HOW.test(t) && !num) return go('how_to', { question: text.trim() }, false);
  // one plain fact of a booking is said in words before its card; more than one, or anything else, is worded by the model
  const about = Object.entries(FACT).filter(([, re]) => re.test(t)).map(([k]) => k);
  if (num && about.length === 1 && FACT_ONLY.test(t.replace(/\b([a-z]{1,2}-|cc ?)?\d{4,}\b/, ' '))) return go('booking', { booking: num, about: about[0] }, true);
  if (num) return go('booking', { booking: num }, words <= 3);
  // a condition the card may not answer on its own ("... that are not paid", "with no deposit") is worded by the model
  const more = /\b(without|with no|not paid|unpaid|which of|but|except|and (also|how|who|what|is|are)|why|average|most|least|compare)\b/.test(t);
  const sure = words <= 11 && !more;
  const days = daysIn(text, today), odd = TIME.test(t) && !days, rest = leftOver(t);
  if (/\b(questions?|you|assistant)\b/.test(t) && /\b(could|can|did|do|are|were)( you| they)? ?(not|n't) (be |been )?answer|\b(couldn't|can't|cannot|didn't) (you |be )?answer/.test(t)) return go('open_questions', {}, true);
  if (/^(what|which|show|list|any|are there|how many)\b.*\b(open |my |overdue )*tasks?\b/.test(t) && !/\btoday\b/.test(t) && rest !== 'plain' && words <= 7 && !/\b(late|overdue|done|closed)\b/.test(t)) return go('tasks', {}, sure);
  if (/\b(needs? doing|to[\s-]?do('?s)?( list)?|my (tasks|jobs|queue)|what('s| is| do i have) (on|to do|next)( today| for me)?)\b/.test(t) && !PICKUP.test(t) && !/tomorrow/.test(t)) return go('today', {}, sure);
  if (/\b(policy|policies|our rules?|are (renters|customers|they|pets|dogs) allowed|under \d\d|minimum age|how old|cancellation|grace period)\b/.test(t)) return go('policy', { question: text.trim() }, false);
  if (/\bmy (next )?shifts?\b|\bwhen (do|am) i work/.test(t)) return go('my_shifts', {}, sure);
  if (!odd && /\bwho('s| is| are)?( all)? (is |are )?(working|on shift|clocked in|on duty|scheduled)\b|\b(who|anyone) works\b/.test(t)) return go('team', { day: days?.from ?? today }, sure);
  if (OWE.test(t) && /\b(who|which|list|show|all|renters?|customers?|any(one|body)?)\b/.test(t) && !/\bowners?\b|\bowes? (to )?owner/.test(t)) return go('who_owes', {}, sure && !TIME.test(t));
  if (/\b(leads?|enquir(y|ies)|inquir(y|ies))\b/.test(t)) return /\btoday\b/.test(t) ? go('leads', { days: 1 }, sure) : /\bthis week\b/.test(t) ? go('leads', { days: 7 }, sure) : go('leads', {}, sure && !TIME.test(t));
  if (/\b(unanswered|waiting for (a |an |our )?(reply|answer|response)|missed calls?|needs? (a )?reply|haven't (we )?(replied|answered))\b/.test(t)) return go('waiting', {}, sure && !TIME.test(t));
  if (/\b(revenue|how much (did|have) we (make|made|earn|collect)|money (in|came in)|sales (this|last) month|profit)\b/.test(t)) {
    const month = monthIn(text, today, true);
    return month || !TIME.test(t) ? go('month_money', month ? { month } : {}, words <= 8 && !more && !/\b(today|car|from|on)\b/.test(t)) : null;
  }
  // "what is the late return fee": our terms, not the calendar
  if (FEE.test(t) && (PICKUP.test(t) || RETURN.test(t) || LATE.test(t))) return go('policy', { question: text.trim() }, false);
  if (LATE.test(t) && (/\b(cars?|vehicles?|rentals?|returns?|bookings?|renters?|back|who|what('s| is))\b/.test(t) || words <= 2) && !/\b(pay|payments?|invoices?|tasks?)\b/.test(t)) {
    return rest === 'other' || (TIME.test(t) && !/\btoday\b/.test(t)) ? null : go('cars_now', { show: 'overdue' }, sure);
  }
  const p = PICKUP.test(t), r = RETURN.test(t), both = /\b(schedule|bookings?|calendar)\b/.test(t) && !!days;
  if (p || r || both) {
    // a name, a car or a time nobody read here: the model looks it up
    if (rest === 'other' || odd) return null;
    const d = days ?? (/\b(next|upcoming|coming up)\b/.test(t) ? { from: today, to: addDays(today, 7) } : { from: today, to: today });
    return go('schedule', { ...d, side: p && !r ? 'pickup' : r && !p ? 'return' : 'both' }, sure && rest === 'plain');
  }
  if (/\b(how many|which|what|list|show|count|number of)\b/.test(t) && /\b(rented( out)?|on (rent|trip|the road)|(are|cars) out|out (right )?now|out on rent)\b/.test(t)) {
    if (TIME.test(t) || /\b(most|least|ever|before)\b/.test(t)) return null;
    return go('cars_now', { show: /\bnot\b|n't\b/.test(t) ? 'free' : 'out' }, sure);
  }
  if (/\b(in the shop|in (the )?(garage|maintenance|service)|out of service|being (fixed|repaired|serviced))\b/.test(t) && /\b(cars?|which|what|how many)\b/.test(t)) return go('cars_now', { show: 'shop' }, sure);
  const who = /^(?:who (?:has|is (?:in|driving)|took|got)|where(?:'s| is)) (?:the |our |my )?(.{2,60}?)(?: (?:right )?now| at the moment| today| currently)?$/.exec(t);
  if (who && !TIME.test(who[1]!) && !/\b(settings?|page|button|menu|guide|form)\b/.test(who[1]!)) return go('who_has_car', { car: who[1]! }, sure) ?? go('car', { car: who[1]! }, sure);
  if (/\b(free|available|availability)\b/.test(t)) {
    if (odd) return null;
    const d = days;
    const to = d && (/\bweekend\b/.test(t) || d.to === d.from ? addDays(d.to, 1) : d.to);
    const m = /^(?:is|are) (?:the |our |any )?(.+?) (?:free|available)\b/.exec(t) ?? /^(?:which|what|any|show|list|how many)(?: me)? (?:the )?(.+?)(?: (?:is|are|do we have))? (?:free|available)\b/.exec(t);
    const car = m?.[1]?.replace(/\b(cars?|vehicles?|ones?|of (our|the)|is|are|do we have|there|any|all)\b/g, '').trim();
    if (!d || (/\b(now|right now|today)\b/.test(t) && !car)) return d && !/\b(now|today)\b/.test(t) ? null : car ? go('availability', { pickup_date: today, return_date: addDays(today, 1), car }, sure) : go('cars_now', { show: 'free' }, sure);
    if (d.from < today) return null;
    return go('availability', { pickup_date: d.from, return_date: to, ...(car ? { car } : {}) }, sure && (!!car || /^(which|what|how many|any|show|list|cars?)\b/.test(t)));
  }
  return null;
}
