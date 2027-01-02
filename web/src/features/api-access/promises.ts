// REQ-1409: no message written by software promises a customer money or time: free days, a paused or waived charge, a credit or a
// refund. The connector (app/api/mcp) asks promiseIn() before every message a role agent or a thread sends. An agent is always
// refused and hands back; an Admin's key may send it only with promise_approved: who of the owners approved this exact thing, and when.
// Pure functions, read sentence by sentence, tested on the messages that went wrong (tools.test.ts).

import { carNotBack, chasedToday, givenWords, notYourTurn, plainWords, sentToday, urgentNow, type ThreadItem } from './plain-words.mjs';

/** The words of each tool that the customer reads. */
const WORDS: Record<string, string[]> = {
  reply_message: ['subject', 'body'], send_text: ['body'],
  send_offer: ['message'], create_offer: ['message'], revise_offer: ['message'], reopen_offer: ['note'], withdraw_offer: ['note'], decline_request: ['note']
};
/** The tools whose words a customer reads. */
export const CUSTOMER_TOOLS = Object.keys(WORDS);
/** REQ-1521: the tools that put an offer on a car, move a booking to another car or dates, or book an offer */
export const PARTNER_HOLD_TOOLS = ['send_offer', 'create_offer', 'revise_offer', 'reopen_offer', 'change_booking', 'book_offer_now'];
/** Tools that take promise_approved. An offer shows an agreed price in its lines, never as a promise in its message. */
export const APPROVABLE = ['reply_message', 'send_text'];

const TIME = String.raw`(?:days?|nights?|weeks?|weekends?|months?|hours?|time|extension|rental)`;
const NOT_CHARGED = String.raw`(?:nothing|no(?:t|thing)?|never|won'?t|don'?t|doesn'?t|didn'?t|isn'?t|aren'?t|wasn'?t|weren'?t|cannot|can'?t|without)`;
type Kind = 'free' | 'uncharged' | 'paused' | 'credit' | 'refund';
const PROMISES: Array<[Kind, RegExp[]]> = [
  // free days, days on us
  ['free', [new RegExp(String.raw`\b(?:free|complimentary|unpaid|extra free)\s+(?:\w+\s+)?${TIME}\b`), new RegExp(String.raw`\b${TIME}\b[^,]{0,40}\b(?:is|are|was|were|be|'s)\s+(?:completely\s+|all\s+)?free\b(?!\s+(?:on|from|for|until|to|between|again|in)\b)`),
  /\bfor free\b|\bfree of charge\b|\bat no (?:extra |additional )?(?:cost|charge)\b|\b(?:is|are|be|it'?s|that'?s) (?:all )?on (?:us|the house)\b/]],
  // nothing is charged, you do not pay for those days
  ['uncharged', [new RegExp(String.raw`\b${NOT_CHARGED}\b[^,:]{0,45}\b(?:charg(?:e|es|ed|ing)|bill(?:s|ed|ing)?)\b`), new RegExp(String.raw`\b(?:charges?|billing)\b[^,:]{0,30}\b(?:not|never|won'?t|don'?t|isn'?t|aren'?t)\b`),
  new RegExp(String.raw`\b(?:won'?t|don'?t|not|never|nothing)\b[^,:]{0,30}\b(?:pay|owe)\b[^,]{0,30}\b(?:${TIME}|until|while|rent)\b`), /\bnothing (?:more |else |extra )?(?:to pay|(?:is |will be )?(?:due|owed|owing))\b[^,]{0,40}\b(?:until|while|for)\b/]],
  // the charge or the rental is paused
  ['paused', [/\b(?:paus(?:e|es|ed|ing)|suspend(?:s|ed|ing)?|fr(?:ee|o)z(?:e|en|ing)|stop(?!\s+(?:receiving|to)\b)(?:s|ped|ping)?|on hold)\b[^,]{0,45}\b(?:charg(?:e|es|ing)|billing|payments?|rent|rental|clock|fees?|balance)\b/, /\b(?:charg(?:e|es|ing)|billing|payments?|rent|rental|clock|fees?|balance)\b[^,]{0,30}\b(?:paused?|suspended|frozen|stop(?:s|ped)?|on hold)\b/]],
  // a credit, money taken off, a waived fee
  ['credit', [/\bcredit(?:ed|ing)\b/, /\$\s?\d[\d,.]*\s+(?:\w+\s+)?credit\b(?! card)/, /\b(?:give|given|gave|apply|applied|add|added|issue|issued|get|got|receive|have|as)\b[^,]{0,25}\bcredit\b(?! card)(?!,? (?:or )?debit)/, /\bcredit (?:of|for|toward|towards|on your)\b/, /\bcredit (?:you|your account|your booking|it|this|that|the)\b/,
  /\b(?:took|take|taken|taking|knock(?:ed|ing)?|deduct(?:ed|ing)?|remov(?:e|ed|ing)|reduc(?:e|ed|ing)|drop(?:ped|ping)?)\b[^,]{0,45}\boff\b(?! (?:the car|at|in)\b)[^,]{0,40}\b(?:days?|weeks?|bill|balance|price|total|rent)\b/, /\b(?:took|take|taken|taking|knock(?:ed|ing)?)\b[^,]{0,15}\$\s?\d[\d,.]*[^,]{0,10}\boff\b/, /\b(?:days?|weeks?|charges?|fees?)\b[^,]{0,40}\b(?:taken|took|knocked) off\b/,
  /\bwaiv(?:e|es|ed|ing)\b|\bwrit(?:e|ten|ing) off\b|\bcompensat(?:e|ed|ion|ing)\b|\breimburs(?:e|ed|ement|ing)\b/]],
  // a refund
  ['refund', [/\brefund(?:ed|ing)\b/, /\b(?:will|'ll|going to|can|get|gets|getting|receive|issued?|issuing|send|sent|sending|give|giving|process(?:ed|ing)?|approved?|prepared?|preparing|be|been|is|are|owe|owed|your|a|the)\b[^,]{0,25}\brefund\b(?! (?:question|request|policy)\b)/, /\b(?:money|payment) back\b/]],
  // the same said another way: a balance made lower, days that do not count, money sent back, a fee gone, charging that starts again later
  ['free', [/\bcomplimentary\b|\bfree of\b|\bmak(?:e|ing) (?:it |this |that )?up (?:to you|for)\b/, new RegExp(String.raw`\b${TIME} free\b(?!\s+(?:on|from|for|until|to|between|again|in)\b)`), new RegExp(String.raw`\bcover(?:s|ed|ing)?\b[^,]{0,25}\b(?:days?|nights?|weeks?)\b`),
    new RegExp(String.raw`\b${TIME}\b[^,]{0,40}\b${NOT_CHARGED}\s+(?:be |being )?count`), new RegExp(String.raw`\b${NOT_CHARGED}\b[^,]{0,10}\bcount(?:ed|ing)?\b[^,]{0,25}\b${TIME}\b`), /\bunused (?:days?|time)\b|\bdays?\b[^,]{0,25}\bsat (?:unused|parked)\b/]],
  ['uncharged', [/\b(?:no need|(?:don'?t|not|never) (?:need|have)) to pay\b/, new RegExp(String.raw`\bonly (?:pay|be charged|charged?|billed?)\b[^,]{0,25}\b${TIME}\b`), /\bowe (?:us )?nothing\b|\bno late fees?\b/]],
  ['paused', [/\b(?:charg(?:e|es|ing)|billing|payments?|paying|rent)\b[^,]{0,30}\b(?:resum|restart)|\b(?:resum\w*|restart\w*|start) (?:the )?(?:charg|billing|pay)\w*\b[^,]{0,10}\b(?:again|once|when|after)\b/]],
  ['credit', [/\bcredit (?:applied|added|issued|given)\b|\bdays? credit\b|(?:^|\s)-\s?\$\s?\d/, /\boff (?:of )?(?:your|the) (?:next |total )?(?:bill|balance|price|total|rent|rental|week)\b/,
    /\b(?:reduced?|reducing|lower(?:ed|ing)|adjust(?:ed|ing)|remov(?:e|ed|ing)|cancell?ed|delet(?:e|ed)|cut|dropped)\b[^,]{0,35}\b(?:balance|bill|charges?|fees?|price|total|rent)\b/, /\b(?:balance|bill|charges?|fees?|price|total|rent)\b[^,]{0,25}\b(?:reduced|lowered|adjusted|removed|cancell?ed|deleted|cut|dropped)\b/]],
  ['refund', [/\b(?:return|send|give|pay|transfer)(?:ed|ing)?\b[^,]{0,20}\$\s?\d[^,]{0,25}\b(?:back|to you|fee)\b/]]
];
// REQ-1409 review: the plain ways people say it ("don't worry about those days", "we'll cover it", "$0", "on the house", common typos)
PROMISES.push(
  ['free', [/\b(?:do not|don'?t|won'?t|will not|never|no|not|needn'?t)\s+(?:(?:have|need) )?(?:to )?(?:worry|stress)(?:ing)? about\b[^,]{0,40}\b(?:days?|weeks?|fees?|charges?|balances?|bills?|payments?|paying|costs?|rent|money)\b|\b(?:no|without) worr(?:y|ies) about\b[^,]{0,40}\b(?:days?|fees?|charges?|balances?|payments?)\b|\bforget (?:about )?(?:the|that|those|your)\b[^,]{0,20}\b(?:days?|fees?|charges?|balance|bill)\b/,
    /\b(?:we|i)(?:'ll|'ve| will| have| can| would)?\s+(?:just |gladly |happily |also )?(?:take care of|taken care of|cover|covered|absorb|absorbed|eat|ate|comp|comped)\b|\bcomped\b|\b(?:fees?|days?|charges?|balance|bill)\b[^,]{0,25}\b(?:taken care of|covered by us)\b/,
    /\byours (?:for )?free\b|\bon the house\b|\bour treat\b|\bwe(?:'ve)? got you\b|\bfor the trouble\b|\btowards? your next\b|\bdeliver\w*\b[^,]{0,20}\bfree\b|\bfree deliver\w*|\bmeter (?:is )?off\b|\bpaid up (?:through|until|till)\b|\badded\b[^,]{0,20}\bdays?\b[^,]{0,10}\bfor you\b/]],
  ['uncharged', [/\bno (?:extra |additional |more |further )?(?:costs?|charges?|fees?|payments? (?:needed|required|due)|\$)(?!\w)|\bno need to (?:send|make)\b[^,]{0,15}\bpayments?\b/, new RegExp(String.raw`\b${NOT_CHARGED}\b[^,]{0,15}\bcosts?\b`), /\bnothing (?:extra|more|else) to pay\b/,
    /(?<!\bif you )(?<!\bif you still )\b(?:won'?t|don'?t|do not|will not|never)\b[^,]{0,15}\b(?:pay|owe)\b/, new RegExp(String.raw`\b(?:only|just)\b[^,]{0,12}\bpay\b[^,]{0,15}\b${TIME}\b`), /\bnot? be (?:added|put) (?:to|on) (?:your|the) (?:bill|invoice|balance)\b|\bwon'?t be (?:added|on)\b[^,]{0,10}\b(?:bill|invoice|balance)\b/, /\b(?:balance|owe|owing)\b[^,]{0,12}(?:\$0(?![\d.]*[1-9])|\bzero\b)/]],
  ['credit', [/\bwav(?:e|ed|ing)\b[^,]{0,20}\b(?:fees?|charges?)\b|\b(?:fees?|charges?)\b[^,]{0,12}\bwaved\b|\b(?:drop|forgive|revers(?:e|ed|ing)|t[oa]ke?|took)\b[^,]{0,15}\b(?:fees?|charges?)\b(?! at)/, /\$\s?\d[\d,.]*\s+off\b|\d\s?% off\b|\bhalf (?:price|off)\b/,
    /\b(?:give|get|apply|applied|add|you|your)\b[^,]{0,25}\bdiscount\b(?! codes?\b)|\bdiscount(?:ed)? (?:you|your|of)\b/]],
  ['refund', [/\brefn?u?n?ds? (?:you|the|your|it)\b|\b(?:e-?transfer|send|wire|pay)(?:ing)? you\b[^,]{0,15}\$|\$\s?\d[\d,.]*[^,]{0,20}\b(?:back to|to) your (?:card|account)\b|\breturn (?:the |your )?\$\s?\d/]]
);
// REQ-1443 review: more ways to say it
PROMISES.push(
  ['free', [/\bgratis\b|\b(?:is|are|it'?s|that'?s) on me\b|\bour gift\b|\b(?:give|giving|gave) you (?:\w+ )?(?:extra|more|additional) (?:days?|time|hours?)\b/, /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|that|it)\b[^,]{0,12}\b(?:has been|is|was) taken care of\b/]],
  ['credit', [/\b(?:take|taking|took|remove|subtract|deduct)\w*\b[^,]{0,12}\$\s?\d[\d,.]*\s+(?:from|off) (?:your|the) (?:bill|balance|total|invoice|rent|price)\b/, /\bwe(?:'ll| will)? reverse (?:it|that)\b/]],
  ['refund', [/\b(?:get|have)\b[^,]{0,12}\$\s?\d[\d,.]*\s+back\b/]]
);
/** The sentence says something else: how an offer or a card hold works, the deposit's own rule, a code's prize, a refusal, or that a person decides. */
const HOLD_OR_OFFER = /\b(?:until|unless|before|when|once|if)\b[^,]{0,30}\b(?:approve|accept|sign|book|agree|send (?:a|your|the) request)\b|\b(?:hold on|a hold|deposit hold|just a hold)\b|\b(?:request|quote|offer)s?\b[^,]{0,20}\b(?:costs?|charge|free)\b|\b(?:charge|cost)\b[^,]{0,20}\b(?:a|the|your|to send a) (?:request|quote)\b/;
const CODE_FAILED = /\b(?:didn'?t|did not|doesn'?t|does not|not|expired|instead|since)\b/;
/** A car that nobody has booked, or a deposit hold, is not money given away. */
const AVAILABLE = /\b(?:cars?|suvs?|trucks?|vans?|vehicles?|it|they)(?:'s| is| are|'re)? (?:still |also |all )?free (?:that|this|next|the|all|on|from|for|until|to|between|in|again)\b/;
const NOT_YET = /\bnot a charge\b|\bcharged yet\b|\bcancel\w*\b[^,]{0,40}\b(?:hours|before)\b|\bpayment\b[^,]{0,25}\b(?:didn'?t|did not) go through\b/;
const CODE = /\b(?:promo|prize|discount|win-?\w*) ?codes?\b|\bwin-\w+/;
/** REQ-1443: plain facts that were stopped, so customers got no answer. Each is a whole clause up to its full stop or colon, taken out before
 * the sentence is read, so anything added to it ("no charge for this request or the two days") is still found. */
const END = String.raw`(?=\s*(?:[.!?:]|$))`;
/** ... that opens its sentence: nothing given away may stand before it. */
const START = String.raw`^(?:(?:yes|no|also|and|so|hi \w+|hello)[,:]? )?`;
const REQUEST = String.raw`(?:this|that|the|your|a) request(?: (?:that )?you (?:sent|made|did not accept|didn't accept)(?: by mistake)?)?`;
const FACTS = [
  String.raw`\byou (?:have not been|haven't been|were not|weren't|are not|aren't|will not be|won't be) charged for ${REQUEST}`,
  String.raw`\b(?:there is |there's )?no charge for ${REQUEST}`,
  String.raw`\byou (?:do not|don't) (?:need|have) to pay (?:anything )?for ${REQUEST}`,
  String.raw`\b(?:if you do nothing, )?(?:the|your|this) offer expires(?: by itself)? and (?:there is no charge|nothing is charged)`,
  String.raw`\byour (?:card|payment) was declined,? (?:so |and )?(?:nothing was charged|you were not charged|it was not charged)`,
  String.raw`\bthe charge (?:did not|didn't) go through`,
  String.raw`\byou (?:do not|don't|will not|won't|are not|aren't) (?:pay|be charged|charged) twice`,
  String.raw`\b(?:it is|it's|that is|that's|this is) not an? (?:cdw|ldw|insurance) charge`,
  String.raw`\bthe (?:\$[\d,.]+ )?deductible is not refund(?:ed|able)(?: under the plan)?`
].map((x) => new RegExp(START + x + END)).concat(/^we (?:do not|don't) charge for the first (?:[1-3]?\d{2}|400) (?:km|kilomet(?:er|re)s) (?:a|per) day(?=\s*(?:[.!?]|$|,? and extra (?:km|kilomet)))/);
/** A message that also gives time or says sorry gets no such reading. */
const GIVES_SOMETHING = /\b(?:keep (?:it|the|your)|extended|paus\w+|extra (?:days?|weeks?|nights?|time)|sorry|apolog\w+|trouble|inconvenience)\b/i;
/** What a code the customer already holds gives. Read only in a message that names the code. */
const CODE_GIVES = new RegExp(START + String.raw`(?:it|(?:your |the |this )?(?:prize |promo )?code(?: win-[\w-]+)?) (?:takes|gives(?: you)?) \d+\s?% off (?:the|your) rental charge(?:, up to \$[\d,]+(?:\.\d\d)?)?(?: and is valid (?:until|to) \w+ \d+(?:, \d{4})?)?` + END);
const HOLDS_CODE = /\bwin-[\w-]+ (?:is (?:valid|usable|active|good|ready)|gives|takes)\b/i;
const DEPOSIT = /\bdeposit\b/;
const REFUSED = /\b(?:cannot|can'?t|could not|couldn'?t|not able to|unable to|won'?t|do not|don'?t|no)\b[^,]{0,25}\b(?:refund|credit|waive|compensate|reimburse|pause|promise|give|offer|take)|\bnon-?refundable\b|\brefund policy\b|\bfree of charge until\b.*\bcancel/;
const PERSON_DECIDES = /\b(?:whether|a person|a team member|our team|someone|the team)\b[^,]{0,30}\b(?:confirm|review|decide|check|look)\w*\b[^,]{0,60}\b(?:adjustment|credit|refund|charge|bill|balance)/;
const ASKED = /\b(?:asked|asking|ask|request|question|message|wrote|written)\b[^,]{0,20}\b(?:for|about)\b[^,]{0,20}\b(?:refund|credit)\b/;

const APOSTROPHES = /[\u2018\u2019\u02bc\u2032\u00b4`]/g;
const INVISIBLE = /[\u00ad\u200b-\u200f\u2060\ufeff]/g;

/** The first sentence that promises money or time, or null. */
export function promiseIn(text: string): string | null {
  const plain = text.replace(INVISIBLE, '').replace(APOSTROPHES, '\'').normalize('NFKC');
  // line by line, and once more with the lines joined: a promise broken over two lines is one sentence
  for (const raw of [...plain.split(/(?<=[.!?])\s+|[\n;]+/), ...plain.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+|;/)]) {
    let s = raw.trim().toLowerCase();
    if (!GIVES_SOMETHING.test(plain)) for (const f of FACTS) s = s.replace(f, ' ');
    if (HOLDS_CODE.test(plain) && !GIVES_SOMETHING.test(plain) && !/\b(?:did|does|do|was|is) ?n[o']t\b/i.test(plain)) s = s.replace(CODE_GIVES, ' ');
    s = s.trim();
    if (!s) continue;
    // the excuse must cover its own part only: "No refund, but the next days are free" is still a promise
    for (const part of s.split(/,?\s+(?:but|however|instead|and)\s+|,\s+/).concat(s)) {
      if (PERSON_DECIDES.test(part) || REFUSED.test(part) || (ASKED.test(part) && !/\b(?:approv|grant|accept|agree|we'll|we will|done|do it)/.test(s))) continue;
      const deposit = DEPOSIT.test(s) && !/\bwaiv|\bcredit(?! card)|\bdays?\b/.test(s);
      const other = (k: Kind) => (k === 'uncharged' && (HOLD_OR_OFFER.test(part) || NOT_YET.test(s) || deposit)) || (k === 'refund' && deposit) || (k === 'free' && AVAILABLE.test(part) && !/\b(?:charge|cost|pay|yours)/.test(part))
        || (k !== 'refund' && k !== 'paused' && CODE.test(s) && !CODE_FAILED.test(s));
      if (PROMISES.some(([k, res]) => !other(k) && res.some((re) => re.test(part)))) return raw.trim();
    }
  }
  return null;
}

/** REQ-1459: what the database knows about who this message goes to (server_message_facts): our office's address, the places saved on their
 *  bookings, how the answer goes, and the last day of the conversation. */
export type MessageFacts = { places: string[]; by: string | null; owner: boolean; items: ThreadItem[]; emails?: ThreadItem[];
  /** 7884: the number of an active staff member (app.staff_number): the pauses between messages are for renters and leads */ staff?: boolean;
  /** 7892: their bookings whose car the renter before still has, and whether they have a car that the next renter waits for */ cars_out?: string[]; holds_next?: boolean;
  /** 7943 (REQ-1524): an agent works on an item that a person gave it about this customer, and has sent them nothing in it yet */ person_asked?: boolean;
  /** what the person wrote in that item: exact words in it go out as they are */ person_words?: string | null };
/** REQ-1459 (the owner, Dec 26): a message by an agent or a thread names only our own address, says "our cars", leaves nobody to wait for, fits a
 *  text and waits for their answer before the next one. Why it may not go, or null. A thread may put a mistake right at once ("Sorry, ..."). */
export async function plainHeld(tool: string, args: unknown, facts: () => Promise<MessageFacts>, agent: () => Promise<boolean>): Promise<string | null> {
  const a = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>;
  const keys = (WORDS[tool] ?? []).filter((k) => typeof a[k] === 'string' && String(a[k]).trim());
  if (!keys.length) return null;
  const f = await facts();
  // an offer's message and a chosen or usual email are read as an email; a car owner reads about their own agreement
  const text = APPROVABLE.includes(tool) && !f.owner && !/^e:/i.test(String(a.convo ?? '')) && !(a.by === 'email' || (!a.by && tool === 'reply_message' && f.by === 'email'));
  const turn = text && !f.staff && !urgentNow(a.body, f.items, { out: f.cars_out, holds: f.holds_next, sms: tool === 'send_text' }) ? notYourTurn(f.items, Date.now(), { waits: Boolean(f.cars_out?.length) }) : null;
  const chased = f.owner || f.staff ? null : keys.map((k) => chasedToday(a[k], [...f.items, ...(f.emails ?? [])])).find(Boolean) ?? null;
  // only lets them through: whether an agent may send other words is asked where its own task is known (office-agent/mcp-relay.mjs)
  const given = APPROVABLE.includes(tool) && givenWords(a.body, f.person_words) === 'given';
  const isAgent = turn || given ? await agent() : false;
  // REQ-1524: an Admin who answers somebody that wrote in the last 12 hours does not wait an hour because of an answer that left something out
  const mayGo = isAgent ? f.person_asked : /^\s*(?:sorry|correction)\b/i.test(String(a.body)) || !notYourTurn(f.items, Date.now(), { waits: true });
  const why = (turn && !mayGo ? turn : null) ?? chased
    ?? (f.owner || f.staff || (given && isAgent) || !APPROVABLE.includes(tool) ? null : carNotBack(a.body, f.cars_out))
    ?? keys.map((k) => plainWords(a[k], { places: f.places, owner: f.owner, staff: f.staff, text, length: !(given && isAgent), sent: text && !f.staff ? sentToday(f.items) : [] })).find(Boolean);
  return why ? `REQ-1459: not sent. ${why}` : null;
}

/** REQ-1472 (the owner, Dec 27: "I don't want you messaging these people yourself. I want you to get the agents to do it."): a message to a customer
 *  comes from a role agent. Another key sends one only with why_not_agent: what a person asked for in their own words, or what stopped the agent. */
export async function agentFirst(tool: string, args: unknown, staff: () => Promise<boolean>, agent: () => Promise<boolean>): Promise<string | null> {
  if (!APPROVABLE.includes(tool)) return null;
  const why = (args as { why_not_agent?: unknown } | null | undefined)?.why_not_agent;
  if (typeof why === 'string' && why.trim().length >= 20) return null;
  if (await agent() || await staff()) return null;
  return 'REQ-1472: this message was not sent. The agents write to customers: give the facts to the Customer service, Sales or Finance agent on Admin > Agent desk. '
    + 'When a person asked you for this exact message in their own words, or the agent was stopped (name its AG number and why), send it with why_not_agent.';
}

/** Why a connector call may not go on, or null. agent: whether the key is a role agent's (asked only when an approval is given). */
export async function promiseHeld(tool: string, args: unknown, agent: () => Promise<boolean>): Promise<string | null> {
  const a = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>;
  // the database reads a list or an object as text and would send it: words only
  const odd = (WORDS[tool] ?? []).find((k) => a[k] !== undefined && a[k] !== null && typeof a[k] !== 'string');
  if (odd) return `Give ${odd} as plain text.`;
  const said = (WORDS[tool] ?? []).map((k) => promiseIn(String(a[k] ?? ''))).find(Boolean);
  if (!said) return null;
  const ok = typeof a.promise_approved === 'string' && a.promise_approved.trim().length >= 20;
  if (ok && APPROVABLE.includes(tool) && !(await agent())) return null;
  return `REQ-1409: this message was not sent. It promises free days, a paused or waived charge, a credit or a refund: "${said.slice(0, 200)}". Only the owner or the co-owner approves that. `
    + (ok && APPROVABLE.includes(tool) ? 'An agent cannot give that approval. ' : '')
    + 'Say instead that you are looking at it, and hand this back to a person. '
    + 'The customer still gets an answer: send the message again without that part, with what the records show for the rest of what they asked.'
    + (APPROVABLE.includes(tool) ? ' An Admin whose exact promise was approved sends it with promise_approved: who approved it, when and in what words.' : '');
}
