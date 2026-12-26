// REQ-1459 (owner, Dec 26 2026): how a message to a customer reads. The office's own address and never one from a call summary, "our cars" and
// never a partner, no person to wait for, and the answer in two or three short sentences. Pure and with no imports: the connector
// (app/api/mcp), the site's own texts and the role agents (office-agent/plain-words.mjs is a link to this file) all ask it.

/** A text is at most this long, and has at most this many sentences after the greeting. An email may explain more. */
export const TEXT_MAX = 300;
export const TEXT_SENTENCES = 3;
export const EMAIL_MAX = 1500;

const QUOTES = /[\u2018\u2019\u02bc\u2032\u00b4`]/g;
const HIDDEN = /[\u00ad\u200b-\u200f\u2060\ufeff]/g;
const tidy = (x) => String(x ?? '').replace(HIDDEN, '').replace(QUOTES, '\'').normalize('NFKC').replace(/\s+/g, ' ').trim();

const TYPE = '(?:street|st|avenue|ave|road|rd|drive|dr|way|boulevard|blvd|crescent|cres|court|ct|lane|ln|place|pl|parkway|pkwy|highway|hwy|terrace|circle|trail|line|gate|square|sq|queensway|kingsway|esplanade|concession)';
const NAME = '(?:St\\. )?[A-Z][A-Za-z\'-]*';
/** "1571 McLean's Way", "1940 Eglinton Ave East": a number, up to four capitalised words and a kind of street. */
const STREET = new RegExp(`(?<![\\d$,.:/#-])\\b(\\d{1,5})[A-Za-z]?,? ((?:(?:the|The|${NAME}) ){0,4}?)((?:${TYPE.replace(/(^|\||:)([a-z])/g, (_, a, b) => `${a}[${b}${b.toUpperCase()}]`)}))\\b(?!')`, 'g');
/** "at 1940 Eglinton": where something is, with no kind of street. A year, a time or an amount is not one. */
const AT = new RegExp(`\\b(?:at|to|near|address is|located on|office is) (\\d{3,5}) ((?:the |The )?${NAME})`, 'g');
const NOT_A_STREET = /^(?:am|pm|km|cad|usd|hst|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
const isYear = (n) => Number(n) >= 1980 && Number(n) <= 2035;
const words = (x) => tidy(x).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(?:the|north|south|east|west|n|s|e|w)\b/g, ' ').split(' ').filter(Boolean);

/** The first street address in a message that is none of the places it may name, or null. */
export function strangeAddress(body, places) {
  const text = tidy(body);
  const known = (places ?? []).map((p) => ` ${words(p).join(' ')} `);
  const found = [];
  for (const m of text.matchAll(STREET)) {
    const name = words(m[2]);
    // "2024 Drive", "5 minute drive": no name of a street; "2018 Honda ... Way" is a car's year only with a make after it, so years are read too
    if (!name.length && !/^(?:queensway|kingsway|esplanade)$/i.test(m[3])) continue;
    if (/^(?:minutes?|hours?|days?|weeks?|km)$/i.test(name[0] ?? '')) continue;
    found.push([m[0], m[1], name[0] ?? m[3].toLowerCase()]);
  }
  for (const m of text.matchAll(AT)) if (!isYear(m[1]) && !NOT_A_STREET.test(words(m[2])[0] ?? '')) found.push([m[0].replace(/^.*?(?=\d)/, ''), m[1], words(m[2])[0]]);
  // the number of one of our own places with any other word after it: a street name that somebody misheard
  for (const p of known) {
    const [n, street] = p.trim().split(' ');
    if (!/^\d{3,5}$/.test(n ?? '') || !street) continue;
    const m = new RegExp(`(?<![\\d$,.#-])\\b${n} (?:the )?([a-z][a-z'.-]*)`, 'i').exec(text);
    if (m && !/^(?:km|kilomet|unit)/i.test(m[1])) found.push([m[0], n, words(m[1])[0]]);
  }
  return found.find(([, n, street]) => street && !known.some((p) => p.includes(` ${n} ${street} `)))?.[0] ?? null;
}

const PARTNER = /\b(?:our|a|the|another|one of our|this|their) (?:\w+ )?partners?(?:'s?)?\b(?! (?:agreement|portal|page|desk|programme?))|\b(?:through|from|with|via|by) partners?\b|\bpartner(?:'s|s'| rental)? (?:cars?|vehicles?|fleet|lot|compan\w+|garage|inventory)\b|\b01 ?motors\b|\bthird[- ]party (?:car|fleet|vehicle|lot)s?\b/i;
const WHO = '(?:(?:a|an|the|our|one of our|another) (?:real |human |live )?(?:person|human|team members?|team|staff(?: members?)?|agents?|colleagues?|managers?|salesperson|representative|people)(?: (?:on|from|at|in) (?:our|the) (?:team|office|shop|side))?|someone(?: (?:on|from) (?:our|the) team)?|somebody|real person)';
const PERSON = new RegExp(`\\b${WHO}(?:'ll| will| is going to| has to| needs to| can| to)(?: \\w+){0,3}? (?:reply|respond|answer|write|get back|follow up|follow-up|be in touch|reach out|contact|confirm|check|review|look|call|help|take over|decide|update)\\b|\\bthey(?:'ll| will) (?:\\w+ )?(?:reply|respond|answer|get back|contact|call|text|be in touch)\\b|\\b(?:real )?person is on it\\b|\\bfor (?:our|the) team to (?:confirm|decide|check|answer)\\b|\\bwith our team now\\b|\\bour team is (?:checking|reviewing|looking)\\b`, 'i');
const NOBODY = /\b(?:cannot|can't|can not|could not|couldn't|unable to|not able to) (?:\w+ )?(?:confirm|promise|guarantee|say|be sure)\b[^.!?]{0,60}\b(?:anyone|anybody|someone|somebody|a person|staff|be there|be here|set time|at the (?:shop|office|counter))\b|\b(?:nobody|no one|no staff|not anyone)\b[^.!?]{0,25}\b(?:here|there|available|at the (?:shop|office|counter)|in the (?:shop|office))\b|\b(?:we|we're|we are) not (?:here|there|at the (?:shop|office))\b/i;
/** The ways to pay, one after the other: three or more is a list. */
const PAY_WAYS = /\b(?:apple pay|google pay|e-?transfer|interac|credit(?: cards?)?|debit(?: cards?)?|cash|by card)\b/gi;
/** The agreement (section 9.2) has the renter pay for damage up to the deductible: no message says they would owe nothing. */
const OWES_NOTHING = /\b(?:no|zero|\$0|without (?:a |any )?|0) ?deductibles?\b|\b(?:owe|pay|paying|cost you) (?:us )?(?:nothing|zero|\$0)\b[^.!?]{0,60}\b(?:damage|crash|accident|claim|stolen|theft)|\b(?:damage|crash|accident|claim|stolen|theft)\b[^.!?]{0,60}\b(?:(?:owe|pay|cost you) (?:us )?(?:nothing|zero|\$0)|(?:won't|don't|will not|do not) (?:owe|pay|have to pay))\b|\bfully covered\b/i;
const NOT_BOOKED = /\bnothing is (?:booked|confirmed|held|reserved)\b/i;

/** The links of a message, as they are compared: no https, no tail. */
export const linksIn = (x) => [...tidy(x).matchAll(/\b(?:https?:\/\/)?(?:www\.)?(carmacars\.ca\/[^\s?#]+)/gi)].map((m) => m[1].toLowerCase().replace(/[.,!)]+$/, ''));

/** How many sentences come after the greeting. */
export function sentences(body) {
  const x = tidy(body).replace(/^(?:hi|hey|hello|thanks|thank you|yes|no|sorry)\b[^.!?]{0,25}[!.,]\s*/i, '').replace(/https?:\/\/\S+|\bcarmacars\.ca\S*/gi, (l) => (/[.!?]$/.test(l) ? 'link.' : 'link')).replace(/\b([ap])\.m\./gi, '$1m').replace(/(\d)\.(\d)/g, '$1$2');
  return x.split(/[.!?]+(?=\s|$)/).filter((s) => /\w{2}/.test(s)).length;
}

/** Why a message to a customer may not go out, in words its writer can act on, or null.
 *  places: our office and the booking's own places. text: false for an email. owner: a car owner reads it (a partner agreement may be named).
 *  sent: our earlier messages in this conversation. length false: only the words are checked. */
export function plainWords(body, { places = null, text = true, owner = false, sent = [], length = true } = {}) {
  const x = tidy(body);
  if (!x) return null;
  if (places?.length) {
    const odd = strangeAddress(x, places);
    if (odd) return `"${odd}" is not an address of ours. A call summary can mishear a street: never take an address from one. Ours is ${places[0]}.`;
  }
  const found = (re) => re.exec(x)?.[0];
  let w = owner ? null : found(PARTNER);
  if (w) return `"${w}": every car is one of our cars. Never name a partner or another company to a customer.`;
  w = found(PERSON);
  if (w) return `"${w}": never leave the answer to somebody else. Answer it yourself from the rules and the records, or say "we are checking that and will answer you here".`;
  w = found(NOBODY);
  if (w) return `"${w}": we are there. Never say that a time or somebody at the shop is not confirmed.`;
  w = owner ? null : found(OWES_NOTHING);
  if (w) return `"${w}": never say that damage costs the renter nothing. The rental agreement has them pay it up to the $2,500 deductible, and they claim it from the Protection Plan.`;
  if (text) {
    w = found(NOT_BOOKED);
    if (w) return `"${w}": leave that out. When it matters, say only that the car is not held until it is paid.`;
  }
  if (text && new Set((x.match(PAY_WAYS) ?? []).map((m) => m.toLowerCase().replace(/ cards?$/, ''))).size > 2) return 'It lists the ways to pay. Leave the list out: they see it when they pay.';
  const again = text ? linksIn(x).find((l) => sent.some((s) => linksIn(s).includes(l))) : null;
  if (again) return `The link ${again} is already in this conversation. Do not send a link or a step again: answer only what they asked now.`;
  if (length && text && (x.length > TEXT_MAX || sentences(x) > TEXT_SENTENCES)) return `It is too long (${x.length} characters, ${sentences(x)} sentences). Answer the question in the first sentence, in everyday words: under 200 characters when you can, at most ${TEXT_MAX} and three short sentences. One car, its price, one true reason to act, then one link or one question.`;
  if (length && !text && x.length > EMAIL_MAX) return `It is too long (${x.length} characters). Keep an email under ${EMAIL_MAX}: answer each question in one short sentence.`;
  return null;
}

/** What our phone line or the site answers by itself the moment somebody writes: the person still waits for an answer. */
const ACK = /save us as a contact|thanks for messaging carmacars|sorry we missed your call|a real person is on it|we got your (?:voicemail|message)|^thanks for your message\. we are checking/i;
const DAY = 86_400_000;
const live = (i) => i?.channel !== 'email' && i?.channel !== 'call';
/** Our texts and chat messages of the last day, newest last, without the automatic hello. */
const ours = (items, now) => (items ?? []).filter((i) => i.dir === 'out' && live(i) && !ACK.test(tidy(i.body)) && now - Date.parse(i.at) < DAY);
/** Our own texts of the last day: a link in one of them is not sent again. */
export const sentToday = (items, now = Date.now()) => ours(items, now).map((i) => String(i.body ?? ''));

/** One text at a time (the owner, Dec 26: "too long and spammy"): why nothing may be written now, or null. After an answer of ours the next
 *  message waits for theirs. One short follow-up may go an hour later. Whoever wrote counts: a person, an agent, a thread or the site. */
export function notYourTurn(items, now = Date.now()) {
  const theirs = Math.max(0, ...(items ?? []).filter((i) => i.dir === 'in').map((i) => Date.parse(i.at) || 0));
  const after = ours(items, now).filter((i) => Date.parse(i.at) > theirs);
  if (!after.length) return null;
  if (after.length > 1) return 'We already wrote to them twice today with no answer. Send nothing more until they reply: finish as done.';
  const min = Math.floor((now - Date.parse(after[0].at)) / 60_000);
  return min < 60 ? `Somebody here wrote to them ${min} minutes ago, after their last message. Send nothing now: finish as done, and say who answered.` : null;
}

/** The first whole sentences of an automatic answer that fit a text: a long answer is cut where a sentence ends, never in a word. */
export function brief(text, max = TEXT_MAX) {
  const x = String(text ?? '').trim();
  if (x.length <= max) return x;
  let out = '';
  for (const s of x.split(/(?<=[.!?])\s+/)) { if ((out + s).length > max) break; out += `${s} `; }
  return out.trim() || `${x.slice(0, max - 3).replace(/\s+\S*$/, '')}...`;
}
