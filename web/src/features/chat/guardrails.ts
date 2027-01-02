// Live chat (migration 0060): the rules every assistant reply passes before a visitor reads it, and the checks on a
// visitor's message that send the chat to a person without asking the model. Pure functions, unit tested
// (guardrails.test.ts). The principle: the assistant may only repeat amounts the database gave it in this
// conversation (a quote, a search, the rates and fees of the fleet); anything else is refused and replaced.

import { plainWords } from '../api-access/plain-words.mjs';

export type Escalation = 'person' | 'callback' | 'complaint' | 'damage' | 'payment' | 'legal' | 'insurance' | 'pickup' | 'own' | 'repeat';

const ESCALATE: Array<[Escalation, RegExp]> = [
  ['damage', /\b(accident|crash(ed)?|collision|damaged?|dent(ed)?|scratch(ed)?|broke down|breakdown|towed|tow truck|need(s)? a tow|stolen|theft|police|injur(y|ed)|hit (a|another|my))\b/i],
  // REQ-1316: a renter standing at the pickup with no car or nobody there comes before every reading but an accident
  ['pickup', /\b(no ?one|nobody|no (employee|staff|vehicle|car))('?s| is| was)? (here|there|present|showed up|came|at the (pick ?up|office|location))\b|\bi('?ve| have)? been (waiting|here) (here |outside |for )?(for )?(over |more than |about )?(\d+|an?|half an?) ?(min|hour|hr)|\b(i'?m|i am|we'?re|we are) (outside|at (the|your) (pick ?up|office|location|address))\b|\bi('?ve| have)? (just )?arrived\b(?! (last|yesterday|in|on|from|a|this|two|three|\d)\b)/i],
  // 0370: not "a person" or "manager" alone ("a car for a person under 25" is a question for the assistant)
  ['person', /\b(human|real person|an agent|live agent|representative|someone real|(talk|chat) (to|with) (someone|somebody|staff|a person|a human|an agent|a manager|the manager)|speak (to|with) (someone|somebody|a person|staff|a human|an agent|a manager|the manager)|your manager)\b/i],
  // a callback: "can you call", "call me", "can I call you", "what is your number" (never sent: the visitor leaves theirs, REQ-613)
  ['callback', /\b(?:(?:can|could|would|will|may)\s+(?:you|u|someone|somebody|anyone|a person|a salesperson|a rep|one of you|they|we)\s+(?:please\s+)?(?:call|phone|ring|text(?! (?:me|us) (?:the|a|an|some|your|more|pics?|photos?|pictures?|prices?|details)\b)|give (?:me|us) a (?:call|ring))|(?:call|phone|ring) (?:me|us)\b|give (?:me|us) a (?:call|ring)|call ?back|call (?:me )?back|phone call|can i (?:call|phone|ring|talk on the phone)|your (?:phone )?number|a phone number|(?:no ?one|nobody|not|isn'?t|don'?t|doesn'?t|never) (?:is )?(?:answer\w*|pick\w* up) (?:the |your |my )?(?:phone|calls?)|do you (?:guys )?(?:call|phone)|i(?:'d| would) (?:like|prefer|rather)(?: to)? (?:a )?(?:call|phone call|talk on the phone))\b|^\s*(?:call|phone)(?:\s+please)?\s*\??\s*$/i],
  ['payment', /\b(was charged|been charged|double charged|charged twice|overcharg\w*|refunds?|chargeback|dispute|payment (failed|didn'?t go|declined|issue|problem)|card (was |keeps |keeps getting |is |got )?declin\w*|declin(ed|ing)|charge on my card|my deposit (was|hasn'?t|has not|still|never)|where('s| is) my (deposit|money|refund)|(took|taken|charged|paid)\b.{0,30}\b(twice|two times)|(still|never|haven'?t|didn'?t) (got|gotten|get|receive[d]?)\b.{0,20}\b(deposit|money|refund))\b/i],
  ['complaint', /\b(complain\w*|terrible|awful|scam|ripped off|furious|angry|unacceptable|worst|disgusting|rude|never again|very disappointed|(car|vehicle) (is|was|came|smells?)( so| very| really| all)? (dirty|filthy|smelly|bad))\b/i],
  ['insurance', /\b(insurance|insured|insurer|coverage|cover me|covered|protection plan)\b/i],
  ['legal', /\b(lawyer|legal (advice|action|question|issue|problem)|sue|lawsuit|court|liabilit(y|ies)|liable)\b/i]
];

/** Questions the assistant has no rule for (other provinces, one-way, licences from elsewhere, under 18, long terms): a person answers
 *  them, never a half answer from the FAQ, a price or a car list (REQ-835). */
const OUT_OF_SCOPE = /\b((road|driving|licen[cs]e|g2?) test|unlimited|mileage|kilomet\w*|outside (of )?(the )?(city|toronto|ontario|canada|gta)|montreal|quebec|ottawa|vancouver|calgary|new york|nyc|border|one[- ]way|drop(ping)?( it| the car)? off (in|at)|different (city|location)|us licen[sc]e|american (licen[sc]e|license|driver)|usa|u\.s\.|international|foreign|out of province|from the (us|states|united states)|g2|g1|n1|learner|lease|monthly|long[- ]term|uber|lyft|winter tires?|snow tires?|child seat|baby seat|gps|roadside|toll|407|tickets?|speeding fine|parking fine|fines? (for|from)|under (18|21|25)|(i'?m|i am|im) (18|19|20)\b|\b(18|19|20) ?(yo|y\/o|years? old)|(i'?m|i am|im) 1[0-7]|\b1[0-7] ?(yo|y\/o|years? old))\b/i;
export const needsPerson = (text: string) => OUT_OF_SCOPE.test(text);

/** REQ-1145: the visitor's own case (a charge, a deposit, a ticket, a booking they have), not a question about how it works here. While a chat
 *  waits for a person the site's general words would read as an answer to it, so they are not sent. */
const OWN_CASE = /\b(why|where|when|how come)\b[^.?!]*\b(my|our)\b|\b(you|they|u)( guys| have|'ve| had)? (just )?(charged|took|billed|kept|held|deducted|debited|sent)\b|\b(was|were|been|got|get|getting) (taken|charged|billed|held|deducted|debited|fined|ticketed)\b|\btwice\b|\bi('ve| have| just)? ?(got|get|received|paid|sent)\b[^.?!]*\b(ticket|fine|toll|bill|charge|invoice|deposit|payment|e-?transfer)\b|\b(still|never|haven'?t|hasn'?t|didn'?t) (waiting|got|gotten|get|received|receive|been|come|came|back)\b[^.?!]*\b(deposit|money|payment|refund)\b|\bmy (booking|rental|trip|refund|invoice|agreement|ticket|payment|charge)\b|\bcc-?\d{4,}\b/i;
export const isOwnCase = (text: string) => OWN_CASE.test(text);

/** REQ-1316: about a request, a booking or an account they already have (LC-1826: "I already have an offer, my licence photo does not upload" got "I still need which car"). */
const OWN_BOOKING = /\b(already|i) (have|got|had|made|sent) (an? |my )?(offer|booking|reservation|request) (on|for|from|with|already|yesterday|today|last)|\balready (have|got|made|sent) (an? )?(offer|booking|reservation|request)\b|\bi (already |think i |just )?(booked|reserved|paid|requested|applied)\b|\bmy (booking|reservation|offer|agreement|contract|invoice|account|verification|application)\b|\b(can'?t|cannot|can ?not|unable to|won'?t let me) (log|sign) ?in\b|\b(my|forgot|reset|wrong|change) (the |my )?password\b|\b(been|was|wasn'?t|am i|not|got) approved\b|\bcc-?\d{4,}\b/i;
/** "make my reservation for Dec 27" is a new booking, not one they have. */
const NEW_BOOKING = /\b(make|place|start|do|book|send) my (booking|reservation)\b/gi;
export const isOwnBooking = (text: string) => OWN_BOOKING.test(text.replace(NEW_BOOKING, 'book'));

export const ESCALATION_WORDS: Record<Escalation, string> = {
  person: 'asked for a person', callback: 'asked for a callback', damage: 'damage, an accident or a breakdown', payment: 'a payment, charge or refund',
  complaint: 'a complaint', insurance: 'a question about insurance or protection', legal: 'a legal question',
  pickup: 'at the pickup now, with no car or nobody there', own: 'their own request or booking', repeat: 'the assistant had only the same answer again'
};

/** REQ-1145: what the visitor reads at once when the message goes to a person for one of these reasons (it replaces "A person
 *  will reply shortly"; staff are still alerted). Never the words insurance or coverage, never an amount or a contact. */
export const ESCALATION_HOLD: Partial<Record<Escalation, string>> = {
  callback: 'Yes, a salesperson can call you back. Add your phone number in the form that just opened and we will call you.',
  insurance: 'You do not need your own plan to book. You can add the Protection Plan, and its price shows in your offer. Which car and dates do you want?',
  pickup: 'Sorry you are waiting. Which car is it, and where are you standing?',
  own: 'Your account shows its status: carmacars.ca/account',
  repeat: 'Sorry, I did not get that right. Leave your phone number or email so we can reach you if you close the chat.',
  damage: 'If anyone is hurt, call 911 first. Then tell us here where you are and what happened.',
  payment: 'Your account shows every payment and the deposit: carmacars.ca/account'
};

/** The same for a callback when we have the number already. */
export const CALLBACK_WITH_NUMBER = 'Yes, we will call you back on the number we have for you.';

/** "Please don't call me, email is fine": a call refused is not a call asked for. */
const NO_CALL = /(^|[.,;!?]\s*|\bplease |\bbut |\band )(please )?(do not|don'?t|no need to|rather not) (call|phone|ring)( me| us)?\b|\bno (phone )?calls?,? please\b|^\s*no (phone )?calls?\b/gi;

/** Why a visitor's message goes to a person straight away (no model call), or null. */
export function escalationFor(text: string): Escalation | null {
  const t = text.replace(NO_CALL, ' ');
  for (const [why, re] of ESCALATE) if (re.test(t)) return why;
  return null;
}

/** Every amount of money written in a text, in cents: $1,234.56, $59, CA$ 59.00, 59 dollars. */
export function amountsIn(text: string): number[] {
  const out: number[] = [];
  const re = /(?:CA\$|C\$|\$)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?|(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s?(?:dollars|CAD)\b/gi;
  for (const m of text.matchAll(re)) {
    const whole = (m[1] ?? m[3] ?? '0').replace(/,/g, '');
    const frac = (m[2] ?? m[4] ?? '').padEnd(2, '0').slice(0, 2);
    out.push(Number(whole) * 100 + Number(frac || 0));
  }
  return out;
}

/** Every percentage written in a text. */
export function percentsIn(text: string): number[] {
  return [...text.matchAll(/(\d{1,3}(?:\.\d+)?)\s?(%|percent\b)/gi)].map((m) => Number(m[1]));
}

/** Every amount (in cents) found anywhere in a value: keys ending in _cents, at any depth. */
export function centsIn(v: unknown, out = new Set<number>()): Set<number> {
  if (Array.isArray(v)) { for (const x of v) centsIn(x, out); return out; }
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (/_cents$/.test(k) && typeof x === 'number' && Number.isFinite(x)) out.add(Math.round(x));
      else centsIn(x, out);
    }
  }
  return out;
}

export interface ReplyContext {
  /** Amounts the database gave in this conversation (quotes, searches) and the fleet's rates and fees. */
  allowedCents: Set<number>;
  /** Percentages the site states (the non-refundable discount, the cancellation tiers, HST). */
  allowedPercents: Set<number>;
  /** Names that must never be said (the insurers, the Protection Plan's provider). */
  neverSay: string[];
}

export type ReplyCheck = { ok: true; text: string } | { ok: false; reason: string; text: string };

const PROMISE = /\b(guarantee[ds]?|i promise|we promise|reserved for you|i('ve| have) (booked|reserved)|it'?s booked|is booked for you|booking is confirmed|you'?re confirmed|confirmed your booking|hold (it|the car) for you|definitely (be )?available|will be available for sure)\b/i;
const DISCOUNT = /\b(discount|% off|percent off|promo(tion)?s?|coupon|special price|cheaper price|lower (the )?price|price match|deal for you|waive)\b/i;
const LEGAL = /\b(legal advice|you (should|could|can) sue|you are (not )?liable|you'?re (not )?liable|not responsible for (the )?damage)\b/i;
const INSURANCE = /\b(insurance|insured|insurer|coverage)\b/i;

/** Tidies a reply to the house style: no long dashes, the brand spelled CarmaCars. */
export function tidy(text: string): string {
  return text.replace(/\s*[—–]\s*/g, ', ').replace(/\bcarma\s?cars\b/gi, 'CarmaCars').replace(/\n{3,}/g, '\n\n').trim();
}

/** Checks one assistant reply. A refused reply is never shown; the caller replaces it. */
/** REQ-1550: the chat's own answer never says "free", and is reworded where that is safe so nobody waits for a person. */
const noFree = (t: string) => t.replace(/\b(F|f)eel free to\b/g, (_, f) => (f === 'F' ? 'Please' : 'please')).replace(/\bfree (mileage|kilometres|km)\b/gi, 'included $1')
  .replace(/\btolls are free\b/gi, 'tolls are at no charge').replace(/\bfree (rental )?(days?)\b/gi, '$1$2 at no charge').replace(/\b(?:for free|free of charge)\b/gi, 'at no charge')
  .replace(/\bfree (delivery|cancell?ation|pick ?up|parking)\b/gi, '$1 at no charge')
  .replace(/\b(delivery|cancell?ation|cancell?ing|pick ?up|parking)( (?:is|are|stays))( always| also)? free\b/gi, '$1$2$3 at no charge').replace(/\btoll-free\b/gi, 'no-charge');

export function checkReply(raw: string, ctx: ReplyContext): ReplyCheck {
  const text = noFree(tidy(raw ?? ''));
  if (!text) return { ok: false, reason: 'empty', text };
  if (text.length > 1400) return { ok: false, reason: 'too long', text };
  for (const a of amountsIn(text)) if (!ctx.allowedCents.has(a)) return { ok: false, reason: `an amount the database did not give: ${(a / 100).toFixed(2)}`, text };
  for (const p of percentsIn(text)) if (!ctx.allowedPercents.has(p)) return { ok: false, reason: `a percentage the site does not state: ${p}%`, text };
  if (INSURANCE.test(text)) return { ok: false, reason: 'insurance words', text };
  for (const n of ctx.neverSay) if (n && n.length > 2 && text.toLowerCase().includes(n.toLowerCase())) return { ok: false, reason: 'a provider name', text };
  if (PROMISE.test(text)) return { ok: false, reason: 'a promise', text };
  if (DISCOUNT.test(text) && !/non-?refundable/i.test(text)) return { ok: false, reason: 'a discount', text };
  if (LEGAL.test(text)) return { ok: false, reason: 'legal advice', text };
  // REQ-1459: our cars, and nobody else to wait for
  const plain = plainWords(text, { text: false, length: false });
  if (plain) return { ok: false, reason: `REQ-1459 ${plain}`, text };
  return { ok: true, text };
}

export const money = (cents: number) => `$${(cents / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
