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
/** "1571 McLean's Way", "25 Main Street North": a number, up to four capitalised words and a kind of street. */
const STREET = new RegExp(`(?<![\\d$,.:/#-])\\b(\\d{1,5})[A-Za-z]?,? ((?:(?:the|The|${NAME}) ){0,4}?)((?:${TYPE.replace(/(^|\||:)([a-z])/g, (_, a, b) => `${a}[${b}${b.toUpperCase()}]`)}))\\b(?!')`, 'g');
/** "at 25 Main": where something is, with no kind of street. A year, a time or an amount is not one. */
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
    // REQ-1487: "2021 Hyundai Sonata N Line" is a car: a renter was not told of their new car for it (Dec 29)
    if (isYear(m[1]) && /\b(?:N|R|S|GT|ST)[- ]Line$/i.test(m[0])) continue;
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
const PERSON = new RegExp(`\\b${WHO}(?:'ll| will| is going to| has to| needs to| can| to)(?: \\w+){0,3}? (?:reply|respond|answer|write|get back|follow up|follow-up|be in touch|reach out|contact|confirm|check|review|look|call|help|take over|decide|update)\\b|\\bthey(?:'ll| will) (?:\\w+ )?(?:reply|respond|answer|get back|contact|call|text|be in touch)\\b|\\b(?:real )?person is on it\\b|\\bfor (?:our|the) team to (?:confirm|decide|check|answer)\\b|\\bwith our team now\\b|\\bour team (?:is|has|\\w+s|\\w+ed)\\b|(?<!\\bwe)(?: will|'ll) (?:reply|answer|respond) (?:to you )?here\\b|\\b(?:alerted|told|asked|notified|informed|flagged|passed|forwarded|sent)\\b[^.!?]{0,25}\\b(?:our|the) (?:team|staff|manager)\\b`, 'i');
const NOBODY = /\b(?:cannot|can't|can not|could not|couldn't|unable to|not able to) (?:\w+ )?(?:confirm|promise|guarantee|say|be sure)\b[^.!?]{0,60}\b(?:anyone|anybody|someone|somebody|a person|staff|be there|be here|(?:set|exact|hand-?over|pick-?up|return|delivery) time|a time|at the (?:shop|office|counter))\b|\b(?:nobody|no one|no staff|not anyone)\b[^.!?]{0,25}\b(?:here|there|available|at the (?:shop|office|counter)|in the (?:shop|office))\b|\b(?:we|we're|we are) not (?:here|there|at the (?:shop|office))\b/i;
/** The ways to pay, one after the other: three or more is a list. */
const PAY_WAYS = /\b(?:apple pay|google pay|e-?transfer|interac|credit(?: cards?)?|debit(?: cards?)?|cash|by card)\b/gi;
/** The agreement (section 9.2) has the renter pay for damage up to the deductible: no message says they would owe nothing. */
const OWES_NOTHING = /\b(?:no|zero|\$0|without (?:a |any )?|0) ?deductibles?\b|\b(?:owe|pay|paying|cost you) (?:us )?(?:nothing|zero|\$0)\b[^.!?]{0,60}\b(?:damage|crash|accident|claim|stolen|theft)|\b(?:damage|crash|accident|claim|stolen|theft)\b[^.!?]{0,60}\b(?:(?:owe|pay|cost you) (?:us )?(?:nothing|zero|\$0)|(?:won't|don't|will not|do not) (?:owe|pay|have to pay))\b|\bfully covered\b/i;
/** Words that leave the customer waiting (the owner's side, Dec 26: "still a stall"). The answer, the price and the link go out instead. */
const STALL = /\b(?:we(?:'re| are)|i(?:'m| am)) (?:\w+ )?(?:checking|looking into)\b(?! (?:you )?(?:in|out)\b)|\bchecking (?:on )?(?:that|this|it|the rest)\b|\b(?:will|'ll) (?:\w+ )?(?:answer|reply|respond|get back)(?: to)?(?: you)?(?: right)? (?:here|shortly|soon)\b|\bpassed on\b[^.!?]{0,30}\bcall\b/i;
const CALLS = /\b(?:we|i|someone|somebody|he|she|they)(?:'ll| will|'re going to| are going to| can)(?: \w+){0,2} (?:call|phone|ring)\b|\b(?:give|giving) you a (?:\w+ )?(?:call|ring|shout)\b|\b(?:call|calling) you (?:back|today|tonight|tomorrow|soon|shortly|now|in)\b|\bexpect (?:a|our) call\b/i;
/** true: the message says that we call them. An agent may say so only when the call To do exists (mcp-relay.mjs opens it). */
export const promisesCall = (body) => CALLS.test(tidy(body));
/** REQ-1481 (the owner, Dec 29: "the agent shouldn't be telling the guy not to come. Instead, it should be offering him a different vehicle."). */
const TURN_AWAY = /(?<!\bif you )\b(?:(?:please )?(?:don't|do not) (?:(?:come|head) (?:in|by|down|yet|today|now|out)|drive (?:in|by|down|over here|out here)\b)|hold off (?:on )?coming|(?:please )?(?:don't|do not) come(?=[.!,]|$))/i;
/** REQ-1492 (the owner, Dec 30: "Stop telling people they can't drive their cars"): no message tells a renter to leave the car they pay for.
 *  A rule of the rental (not over the km, not off road, not out of the country, not without a licence) is no such message. */
const THE_CAR = '(?: (?:it|(?:the|your|this|that) (?:[\\w-]+ )?[\\w-]+))?';
const RULE = '(?:over|past|more|faster|above|beyond|off|out|outside|across|into|by|down|away|after|drunk|impaired|uninsured|without|unless|under the influence|in(?! (?:this|its|that|the meantime))|to(?! (?:work|home|school|the shop|the office|the garage|a garage|us|our))|with (?:alcohol|an?y? |more|no |pets?|expired|suspended)|on (?:the )?(?:\\d|highway|hwy|toll|any |ice|gravel|unpaved|private|a |an )|for (?:uber|lyft|ride|hire|money|pay|deliver|commercial|doordash|skip|any))';
const DONT_DRIVE = new RegExp(`\\b(?:(?:don't|do not|never|shouldn't|should not|better not|best not|please not|not to|stop|avoid|hold off on)(?: (?:be|keep|please|yet|continue|continue to|to|even))? driv(?:e|ing)\\b(?!${THE_CAR} ${RULE})|(?:don't|do not|stop|avoid|hold off on) us(?:e|ing) (?:the|your|this) (?:car|vehicle|truck|suv|van)\\b(?! (?:for|to|as|in|off|outside|over|without|unless|after)\\b)|(?:leave|keep) (?:it|(?:the|your) (?:[\\w-]+ )?[\\w-]+) parked (?:there |here )?(?:until|till|for now)|park (?:it|(?:the|your) [\\w-]+) and (?:don't|do not|stop) us(?:e|ing)\\b|(?:don't|do not|not to) take (?:it|(?:the|your) [\\w-]+) on(?:to)? the road|stay off the road(?! with| after| if)|(?:best|better)(?: if| that)? you (?:not|don't|do not) drive\\b)`, 'i');
/** The other half of REQ-1492: nobody who has not seen the car says that it is safe. "Fine to drive to Ottawa" is about a place. */
const SAFE_DRIVE = /\bsafe (?:for you )?to (?:keep |still )?driv(?:e|ing)\b(?!(?: (?:it|(?:the|your) [\w-]+))? (?:in|at)\b)|\b(?:fine|okay|ok|good) (?:for you )?to (?:keep |still )?driv(?:e|ing)\b(?!(?: (?:it|(?:the|your) [\w-]+))? (?:to|out|into|in|across|up|with|at|from|there|once|when|after|if|as soon)\b)|\bcan (?:still )?safely (?:keep )?driv(?:e|ing)\b|\bdriv(?:e|ing) (?:it |the car )?safely (?:for now|until|till|as is)\b/i;
/** REQ-1493 (the owner, Dec 30: "Stop asking customers for updates regarding issues with their cars."). */
const FAULT = '(?:warning|(?:brake|check engine|tire|low|dash|head|tail)?[ -]?lights?|headlights?|taillights?|brakes?|(?:tire )?pressure|noise|squeal\\w*|leak\\w*|smoke|steering|vibrat\\w*|coolant|overheat\\w*)';
const ASKS_FAULT = new RegExp(`\\b(?:is|are|does|do|did|has|have)\\b[^.!?]{0,50}\\b${FAULT}\\b[^.!?]{0,40}\\b(?:still|again|now|back|gone|on|off|better|worse|working|fixed|happening)\\b[^.!?]*\\?|\\bstill\\b(?! (?:want|need|like))[^.!?]{0,40}\\b${FAULT}\\b[^.!?]*\\?|\\bhow(?:'s| is| are) (?:the|your) ${FAULT}\\b[^.!?]*\\?|\\bwhat(?:'s| is)? (?:exactly )?(?:is )?wrong with (?:it|the|your)\\b(?! (?:payment|link|page|card|licence|photo|site|code|upload))|\\bwhat (?:kind of |exact )?(?:noise|warning|light)\\b[^.!?]*\\?|\\b(?:send|share|text|take|get)\\b(?![^.!?]*\\b(?:pick ?-?up|return|odometer|fuel|gas|km)\\b)[^.!?]{0,30}\\b(?:photos?|pictures?|pics?|videos?)\\b[^.!?]{0,30}\\b(?:${FAULT}|tire|fault)\\b|\\b(?:tell us|let us know|text us|message us)\\b[^.!?]{0,20}\\bif\\b[^.!?]{0,30}\\b${FAULT}\\b`, 'i');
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
 *  staff: one of our own people reads it. sent: our earlier messages in this conversation. length false: only the words are checked. */
export function plainWords(body, { places = null, text = true, owner = false, staff = false, sent = [], length = true } = {}) {
  const x = tidy(body);
  if (!x) return null;
  if (places?.length) {
    const odd = strangeAddress(x, places);
    if (odd) return `"${odd}" is not an address of ours. A call summary can mishear a street: never take an address from one. Ours is ${places[0]}.`;
  }
  const found = (re) => re.exec(x)?.[0];
  let w = /[^.!?\n]{0,30}\bfree\b[^.!?\n]{0,25}/i.exec(x.replace(/\b(?:https?:\/\/|\w+\.(?:ca|com)\/)\S+/gi, ' '))?.[0].trim();
  if (w) return `"${w}": never write "free", in any sense (REQ-1550). Rewrite it and send: a car or date is "available", a cost is "included" or "at no charge", and "feel free to" is "please".`;
  w = owner ? null : found(PARTNER);
  if (w) return `"${w}": every car is one of our cars. Never name a partner or another company to a customer.`;
  w = found(PERSON);
  if (w) return `"${w}": never leave the answer to somebody else. Answer it yourself from the rules and the records.`;
  w = found(STALL);
  if (w) return `"${w}": that leaves them waiting. Answer from the records, then the price and the link. What no record shows goes in your hand-back, not in the message.`;
  w = found(NOBODY);
  if (w) return `"${w}": we are there. Never say that a time or somebody at the shop is not confirmed.`;
  w = owner ? null : found(TURN_AWAY);
  if (w) return `"${w}": never turn a customer away. Offer one named car that is available for their time (car_calendar) and what to do to take it.`;
  w = owner || staff ? null : found(DONT_DRIVE);
  if (w) return `"${w}": never tell a renter to stop driving a car they pay for (REQ-1492). Say what we do about it and when it is fixed; another car only when it can't be driven (REQ-1511). Brakes, lights, steering, smoke, an airbag or a wheel: hand back with "SAFETY" first, and a person calls them.`;
  w = owner || staff ? null : found(SAFE_DRIVE);
  if (w) return `"${w}": never say that a car is safe to drive (REQ-1492). Say what we do about it; a person who knows the car answers that question.`;
  w = owner || staff ? null : found(ASKS_FAULT);
  if (w) return `"${w}": never ask a renter about a problem with their car, and no photo of it (REQ-1493). Say what we do about it, and put the facts they gave in your hand-back.`;
  w = owner ? null : found(OWES_NOTHING);
  if (w) return `"${w}": never say that damage costs the renter nothing. The rental agreement has them pay it up to the $2,500 deductible, and they claim it from the Protection Plan.`;
  if (text) {
    w = found(NOT_BOOKED);
    if (w) return `"${w}": leave that out. When it matters, say only that the car is not held until it is paid.`;
  }
  if (text && new Set((x.match(PAY_WAYS) ?? []).map((m) => m.toLowerCase().replace(/ cards?$/, ''))).size > 2) return 'It lists the ways to pay. Leave the list out: they see it when they pay.';
  const again = text ? linksIn(x).find((l) => sent.some((s) => linksIn(s).includes(l))) : null;
  if (again) return `The link ${again} is already in this conversation. Do not send a link or a step again: answer only what they asked now.`;
  if (length && text && (x.length > TEXT_MAX || (x.length > 200 && sentences(x) > TEXT_SENTENCES))) return `It is too long (${x.length} characters, ${sentences(x)} sentences). Answer the question in the first sentence, in everyday words: under 200 characters when you can, at most ${TEXT_MAX} and three short sentences. One car, its price, one true reason to act, then one link or one question.`;
  if (length && !text && x.length > EMAIL_MAX) return `It is too long (${x.length} characters). Keep an email under ${EMAIL_MAX}: answer each question in one short sentence.`;
  return null;
}

/** What our phone line or the site answers by itself the moment somebody writes: the person still waits for an answer. */
const ACK = /save us as a contact|thanks for messaging carmacars|sorry we missed your call|a real person is on it|we got your (?:voicemail|message)|^thanks for your message\. we are checking|^got your message, thanks|are here: (?:https:\/\/)?carmacars\.ca\/account/i;
const DAY = 86_400_000;
const live = (i) => i?.channel !== 'email' && i?.channel !== 'call';
/** Words of ours that only say that somebody will answer, with no price or time: no answer either (REQ-1464, as app.msg_stall reads them). */
const WAITS = /\bback to you\b|\b(?:person|someone|somebody|team|we)\b[^.!?]{0,40}(?:\bwill|'ll) (?:reply|respond|follow up|be in touch|be with you)\b|\bwe(?:'re| are) on it\b/i;
/** Texts of ours that the person's own click caused (7891, REQ-1464): a sign-in code is nobody's answer, and "got your request" means that they
 *  just asked us for a car. Both counted as two messages of ours with no answer, and the renter's new request got none. */
const CODE = /^carmacars code: \d/i, ASKED = /\bcarmacars got your request for\b/i;
const noAnswer = (body) => ACK.test(tidy(body)) || (WAITS.test(tidy(body)) && !/\$\s?\d|\d ?[ap]\.?m\b/i.test(tidy(body)));
/** Our texts and chat messages of the last day, newest last, without the automatic hello. */
const ours = (items, now) => (items ?? []).filter((i) => i.dir === 'out' && live(i) && !noAnswer(i.body) && now - Date.parse(i.at) < DAY);
/** Our own texts of the last day: a link in one of them is not sent again. */
export const sentToday = (items, now = Date.now()) => ours(items, now).map((i) => String(i.body ?? ''));

/** A call that somebody had with them (one minute or more, so not one that rang out): it counts as our last word, as a text does. */
const spoke = (i) => i.channel === 'call' && /^call, [1-9]/i.test(tidy(i.body));

/** One text at a time (the owner, Dec 26: "too long and spammy"): why nothing may be written now, or null. When the customer wrote after our
 *  last message the answer may go at once, minutes later too. The hour only stops a second text to somebody who has not replied: one short
 *  follow-up may go after it. Whoever wrote or called counts: a person, an agent, a thread or the site.
 *  waits: this customer waits for an answer or for a car that is late: when they wrote in the last 12 hours it is 5 minutes, and three in a row (REQ-1524; the owner, Jan 1 2027,
 *  on a plain answer that a limit had stopped: "This shouldn't need my okay"). */
export function notYourTurn(items, now = Date.now(), { waits = false } = {}) {
  const at = (i) => Date.parse(i.at) || 0, newest = (list) => Math.max(0, ...list.map(at));
  const theirs = (items ?? []).filter((i) => i.dir === 'in' || (live(i) && ASKED.test(tidy(i.body))));
  // REQ-1470: the website's own answer in a chat stops nobody: an agent or a person may follow it at once
  const after = ours(items, now).filter((i) => i.by !== 'Assistant' && !CODE.test(tidy(i.body)) && !ASKED.test(tidy(i.body)) && at(i) > newest(theirs));
  if (waits && now - newest(theirs) >= 12 * 3_600_000) waits = false;
  if (after.length > (waits ? 2 : 1)) return 'We already wrote to them twice today with no answer. Send nothing more until they reply: finish as done.';
  const wrote = newest(theirs.filter((i) => !spoke(i)));
  const last = Math.max(newest(after), newest((items ?? []).filter((i) => spoke(i) && at(i) > wrote)));
  const min = Math.floor((now - last) / 60_000);
  return last && min < (waits ? 5 : 60) ? `Somebody here wrote to them or spoke with them ${Math.max(0, min)} minutes ago, after their last message. Send nothing now: finish as done, and say who answered.` : null;
}

/** REQ-1505 (the owner, Dec 31, on a renter told to ignore what staff had just typed): a person's message or call. Their side stands for two
 *  hours; a newer question of the customer opens it again only after 30 minutes with no answer of a person (7912 holds the same at the door).
 *  waits: the next renter waits for this car today: 5 minutes (REQ-1524, 7943). A call counts only when somebody spoke (Jan 1 2027: a call of
 *  3 seconds that nobody answered held an agent back for two hours); the door of the texts also counts one of 10 seconds or more. */
const NOT_A_PERSON = /^(?:agent\b|assistant\b|carmacars\b)/i;
/** Their words that ask nothing: an ok or a thank you after what the person said. */
const DONE_TALKING = /^\W*(?:(?:ok(?:ay)?|k|yes|sure|thanks?|thank you|thx|ty|no problem|np|great|perfect|cool|got it|sounds good|you too|bye|so much)\b\W*)+$/i;
export function personHasThem(items, now = Date.now(), { waits = false } = {}) {
  const at = (i) => Date.parse(i.at) || 0;
  const last = Math.max(0, ...(items ?? []).filter((i) => i.dir === 'out' && i.by && !NOT_A_PERSON.test(i.by) && i.channel !== 'email' && (i.channel !== 'call' || spoke(i)) && at(i) <= now).map(at));
  if (!last || now - last >= 2 * 3_600_000) return null;
  const open = (items ?? []).some((i) => i.dir === 'in' && at(i) > last && now - at(i) >= (waits ? 5 : 30) * 60_000 && !DONE_TALKING.test(tidy(i.body)));
  return open ? null : 'A person on our team wrote to them or spoke with them. What they said stands: send nothing, and never correct or overrule it (REQ-1505). A safety worry goes in your hand-back, not to the customer.';
}

/** REQ-1506 (the owner, Dec 31: "stop making it a big deal when a customer reports an issue"): no message tells a renter to stop driving, and
 *  none calls a brake, steering, smoke, airbag or wheel problem safe. Why these words may not go, or null. */
const STOP_DRIVING = /\b(?:do not|don't|please don't|stop|avoid)\b(?: keep| continue)? driv(?:e|ing) (?:it|the|your|that|this)\b|\b(?:do not|don't) drive\b[^.!?]*\buntil\b|\bshould(?:n't| not) be driven\b|\bnot to drive (?:it|the|your)\b/i;
const CALLED_SAFE = /\b(?:(?:safe|fine|ok|okay|good) to (?:drive|keep driving|use it)|you can (?:keep|continue) driving|don't worry about (?:the |your )?(?:brake|steering|smoke|airbag|wheel)[\w ]*|(?:brake|steering|airbag|wheel)s?(?: light)?s?[^.!?]{0,25}\b(?:is|are|should be) (?:fine|ok|okay|safe|not a problem))\b/i;
export function carTalk(body) {
  const x = tidy(body);
  if (STOP_DRIVING.test(x)) return 'Do not tell them to stop driving (REQ-1506). Say what we are doing about it, and hand back with "SAFETY" first if it is brakes, steering, smoke, an airbag or a wheel.';
  return CALLED_SAFE.test(x) ? 'Nobody calls it safe (REQ-1506). Say a person is looking at it now, and hand back with "SAFETY" first.' : null;
}

/** REQ-1524: a person's task gives the exact words for a customer: "exactly" or "exact words", then the words in double quotes. 'given': the
 *  message is one of them (a last full stop more or less is the same). 'other': it is not. null: the task gives no exact words. Any other quote
 *  in the task, such as what the customer wrote, is not for sending. A given "free" may not go out (REQ-1550): up to three other words in its
 *  place ("available", "at no charge") are still the given words. */
const EXACT = /\bexact(?:ly)?\b[^".!?]{0,120}"([^"]{5,1000})"/gi;
export function givenWords(body, task) {
  const plain = (x) => tidy(x).replace(/[\u201c\u201d]/g, '"'), bare = (x) => plain(x).replace(/[\s.!?]+$/, '');
  const all = [...plain(task).matchAll(EXACT)].map((m) => bare(m[1]));
  const same = (given) => given === bare(body) || /\bfree\b/i.test(given) && new RegExp(`^${given.split(/\b(?:an? |feel )?free(?: of charge| to)?\b/i).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(?:[a-z]+ ){0,3}[a-z]+')}$`, 'i').test(bare(body));
  return all.length ? (all.some(same) ? 'given' : 'other') : null;
}
export const NOT_THE_WORDS = 'A person gave you the exact words for this customer, in quotes in your item. Send those and no others. If they are refused, send nothing and hand back with the reason.';

/** REQ-1478 (the owner, Dec 28: "make sure the agents don't make the mistakes again"): the renter before still has the car. */
const NOT_BACK = /\b(?:isn't|is not|not|hasn't|has not|hasn't been|has not been) (?:\w+ )?(?:back|come back|returned|been returned)\b|\bstill (?:out|with|on the road)\b/i;
const PICKUP = /\bpick(?:ing|ed)?[ -]?(?:it |the car |her |him )?up\b|\bhand-?over\b|\b(?:is|are|it's|all|still|you're) (?:ready|set|on|booked|confirmed|good to go)\b|\bsee you\b|\bmeets? you\b|\bcome (?:in|by|over|at|now|any ?time)\b|\bready for you\b|\b\d{1,2}(?::\d{2})? ?[ap]\.?m\b|\b\d{1,2}:\d{2}\b/i;
/** Why a message about a pickup is wrong while the car is still out, or null. out: this person's bookings whose car is not back. */
export function carNotBack(body, out = []) {
  const x = tidy(body);
  return out?.length && PICKUP.test(x) && !NOT_BACK.test(x) ? `The car of ${out[0]} is not back from the renter before, so no pickup time is certain. Say so first, for example: "The car isn't back yet, so your pickup time may move. Your booking is safe, and we'll write as soon as we know the time."` : null;
}
const ASKS_BACK = /\b(?:bring(?:ing)?|return(?:ing)?|drop(?:ping)?|back)\b[^!]{0,160}\?/i;
/** true: this message may go although we wrote last. Telling the next renter that the car is not back, once a day; or asking the renter who
 *  has the car when it comes back, once in three hours. After "the car isn't back" the next news may go at once too, three times a day.
 *  sms: this is a text, and a portal message that the car is not back did not reach their phone (REQ-1524). */
export function urgentNow(body, items, { out = [], holds = false, sms = false } = {}, now = Date.now()) {
  const x = tidy(body), said = (re, h, only) => (items ?? []).some((i) => i.dir === 'out' && (!only || i.channel === only) && now - Date.parse(i.at) < h * 3_600_000 && re.test(tidy(i.body)));
  const mine = (items ?? []).filter((i) => i.dir === 'out' && live(i) && !noAnswer(i.body) && now - Date.parse(i.at) < DAY).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  // REQ-1480: news is something new. Saying again that the car is not back is not (CC-11068, Dec 29: two agents, 9 minutes apart).
  const news = !NOT_BACK.test(x) && NOT_BACK.test(tidy(mine.at(-1)?.body)) && mine.filter((i) => NOT_BACK.test(tidy(i.body))).length < 3;
  return Boolean(news || (out?.length && NOT_BACK.test(x) && !said(NOT_BACK, 24, sms ? 'sms' : null)) || (holds && ASKS_BACK.test(x) && !said(ASKS_BACK, 3)));
}

const AMOUNT = /\$\s?\d[\d,]*(?:\.\d\d)?/g;
const CHASING = /\b(?:due|owe[ds]?|owing|overdue|balance|outstanding|reminder)\b/i;
const RECEIPT = /\b(?:received|we got|paid in full|thanks? (?:you )?for (?:your |the )?payment|nothing (?:is )?(?:due|owing|owed)|no (?:balance|amount) (?:is )?(?:due|owing))\b/i;
const amounts = (s) => (String(s ?? '').match(AMOUNT) ?? []).map((a) => Number(a.replace(/[$,\s]/g, '')));

/** REQ-1469 (the owner, Dec 26: "repetitive and redundant"): money is chased once a day. Why this reminder may not go, or null. A new amount,
 *  or an answer to something they wrote since, may go. */
export function chasedToday(body, items, now = Date.now()) {
  if (!CHASING.test(String(body ?? '')) || RECEIPT.test(String(body))) return null;
  const mine = amounts(body), at = (i) => Date.parse(i.at) || 0;
  const wrote = Math.max(0, ...(items ?? []).filter((i) => i.dir === 'in').map(at));
  const said = (items ?? []).find((i) => i.dir === 'out' && at(i) > wrote && now - at(i) < DAY && CHASING.test(String(i.body ?? '')) && amounts(i.body).some((a) => mine.includes(a)));
  return said ? `They were already asked for this amount ${Math.floor((now - at(said)) / 3_600_000)} hours ago and have not replied. One money reminder a day: finish as done.` : null;
}

/** REQ-1485 (the owner, Dec 29: agents "can contact owner leads, but they have to treat them as owners, not as renters."): words that sell
 *  a rental. Refused to a car owner or an owner lead, unless their own message asks to rent one of our cars. */
const RENTER_PITCH = /\b(?:pick[ -]?up|return) (?:date|day|time)s?\b|\b(?:what|which) (?:dates|days) (?:would|do) you (?:like|want|need)\b(?! (?:for )?(?:the )?(?:inspection|photos?|meeting|call|drop))|\byour (?:rental|trip) dates\b|\$\s?\d[\d,.]*\s*(?:a|per|\/)\s?day\b|\b(?:which|what) car\b[^.!?]{0,40}\b(?:rent|book)\b|\b(?:rent|book) (?:a|our|one of our|one of these) (?:car|vehicle|suv|sedan|van|truck)\b|carmacars\.ca\/(?:cars|book)\b/i;
const WANTS_TO_RENT = /\b(?:want|need|like|looking|wanting|trying) (?:to )?(?:rent|book|borrow)\b(?!\s+(?:out|my|mine))|\b(?:can|could) i (?:rent|book|borrow)\b(?!\s+(?:out|my))|\bi need a (?:car|rental|vehicle)\b/i;
export function rentalPitch(body, asked = '') {
  // "similar cars earn about $50 a day" is owner talk
  const x = tidy(body).replace(/\b(?:earn|make|pays?|income)\w*\b[^.!?]{0,40}\$\s?\d[\d,.]*\s*(?:a|per|\/)\s?day/gi, ' ');
  const w = RENTER_PITCH.exec(x)?.[0];
  return w && !WANTS_TO_RENT.test(tidy(asked))
    ? `"${w}": this person has a car to put on CarmaCars. Treat them as a car owner, never as a renter: answer about listing their car and give the one next step (carmacars.ca/list-your-car, or what owner_next_step says).` : null;
}

/** REQ-1480 (the agent audit, Dec 29): customer service told a renter that an offer was being set up, and no offer was ever sent. */
const WE_WILL = "\\b(?:we(?:'re| are|'ll| will)|i(?:'m| am|'ll| will)) (?:now |just |also )?";
const OFFER_PROMISE = new RegExp(`${WE_WILL}(?:(?:setting|set|preparing|prepare|lining|line|sending|send|putting|put|getting|get|working|work|emailing|email|texting|text)(?: up| together| on)?\\b[^.!?]{0,40}\\b(?:offers?|quote|another (?:car|sedan|suv|one))\\b|(?:send|sending|text|texting|email|emailing|get|getting)\\b[^.!?]{0,20}\\b(?:your|the|a) (?:new |exact |final |full )?(?:price|total|pay(?:ment)? link|booking link|link)\\b)`, 'i');
export function emptyPromise(body, offered = false) {
  // "once you confirm the dates, we'll send the offer" promises nothing yet
  const x = tidy(body).split(/(?<=[.!?])\s+/).filter((l) => !/\b(?:once|when|after|if) you\b/i.test(l)).join(' ');
  const w = !offered && OFFER_PROMISE.exec(x)?.[0];
  return w ? `"${w}": no offer was sent in this item. Send it first (send_offer), or leave that out and write what they want in your hand-back.` : null;
}

/** REQ-1524: a run that exists to keep a promise (7953 gives it) gives the thing itself, and makes no new promise. */
const AGAIN = new RegExp(`${WE_WILL}(?:let you know|update you|get back|come back to you|follow up|text you|message you|send you|find out|check|confirm|look|checking|looking|finding|arranging|sorting|chasing|working)\\b`, 'i');
export const promisesAgain = (body) => {
  const w = AGAIN.exec(tidy(body))?.[0];
  return w ? `"${w}": we already promised this customer an answer and this item is there to keep it. Give the answer itself now (the record and the cars you were given have it), or send nothing and hand to the agent who can do it.` : null;
};

/** REQ-1524 (Jan 1 2027: a caller got "we'll give you a call" five times in ten minutes and nobody called): one promise of a call is enough
 *  until we spoke. A missed call is no answer to it. */
export function callPromised(body, items, now = Date.now()) {
  if (!promisesCall(body)) return null;
  const times = (items ?? []).map((i) => ({ i, at: Date.parse(i.at) || 0 })).filter(({ at }) => now - at < DAY);
  const said = times.filter(({ i }) => i.dir === 'out' && i.channel !== 'call' && promisesCall(i.body)).at(-1);
  if (!said || times.some(({ i, at }) => i.channel === 'call' && at > said.at && !/missed call/i.test(String(i.body ?? '')))) return null;
  return 'We already told them that we will call, and nobody has called yet: a person has that call as a To do. Do not promise it again. Answer what they asked with facts (a car, its price, the link), or send nothing and finish as done.';
}

/** REQ-1524 (the agent audit, Jan 1 2027: "the car is yours" went to somebody whose offer was not paid): a car or booking is called theirs,
 *  booked or confirmed only when a booking of theirs is. held: the bookings that are confirmed or on rent. */
const IS_THEIRS = /\b(?:\w+(?: is|'s) (?:now |all )?yours|(?:car|suv|truck|van|sedan|booking|rental|reservation|pickup|it)(?: is|'s) (?:now |all )?(?:booked|reserved|confirmed|locked in)|you(?:'re| are) (?:now )?(?:all set|booked|confirmed))\b/i;
export function falseConfirmed(body, held = []) {
  const x = tidy(body).split(/(?<=[.!?])\s+/).filter((l) => !/\b(?:once|when|after|if|until|as soon as|to (?:make|get|lock|have|confirm))\b/i.test(l)).join(' ');
  const w = IS_THEIRS.exec(x)?.[0], named = tidy(body).toUpperCase().match(/\bCC-\d+\b/g) ?? [];
  return w && (named.length ? !named.some((n) => held.includes(n)) : !held.length)
    ? `"${w}": none of their bookings is confirmed on the record. Say what is still open (pay, sign or ID) and where: nothing is theirs before that.` : null;
}

/** REQ-1480: the same message again, to somebody who did not answer it (the audit: one renter got 18 almost the same). */
const bag = (s) => new Set(tidy(s).toLowerCase().replace(/^(?:hi|hey|hello)\b[^,.!]{0,20}[,.!]\s*/, '').split(/[^a-z0-9$]+/).filter(Boolean));
export function saidBefore(body, items, now = Date.now()) {
  const mine = bag(body);
  if (mine.size < 6) return null;
  // another time, day or price is news, not the same message
  const figures = (s) => (tidy(s).toLowerCase().match(/\d+|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\btoday\b|\btomorrow\b/g) ?? []).sort().join();
  const wrote = Math.max(0, ...(items ?? []).filter((i) => i.dir === 'in').map((i) => Date.parse(i.at) || 0));
  const old = (items ?? []).find((i) => {
    const at = Date.parse(i.at) || 0;
    if (i.dir !== 'out' || !live(i) || at <= wrote || now - at > 7 * DAY || figures(i.body) !== figures(body)) return false;
    const theirs = bag(i.body), both = [...mine].filter((x) => theirs.has(x)).length;
    return both / (mine.size + theirs.size - both) >= 0.85;
  });
  return old ? `We already sent them nearly these words ${Math.max(1, Math.round((now - Date.parse(old.at)) / 3_600_000))} hours ago and they did not answer. Do not send it again: finish as done.` : null;
}

/** REQ-1482 (the owner, Dec 29: "It doesn't make sense to have an agent move somebody from an Escalade to a Malibu... move them to similar price
 *  points or similar classes"). The same limits as app.car_comparable (7894), without the seats, which list_cars does not give. */
export function comparable(a, b) {
  const x = a?.rates?.daily_cents, y = b?.rates?.daily_cents;
  return Boolean(x && y) && ((a.class === b.class && y >= x * 0.6 && y <= x * 1.5) || (y >= x * 0.7 && y <= x * 1.3));
}
const MONEY_ASK = /(?=.*\$\s?\d)(?=.*\b(?:pay|send|e-?transfer|owed?|owing|unpaid|outstanding|still due)\b)/is;
/** REQ-1488: money asked of somebody who cannot tell what it is for (Dec 29: $192.10 asked, the reason never said). */
export function noContext(body, fleet = []) {
  const x = tidy(body);
  if (!MONEY_ASK.test(x) || /\b(?:CC-\d+|rental|booking|rent|trip|deposit|offer|invoice|ticket|toll|extension|extra day)\b/i.test(x) || fleet.some((c) => names(x, c.car))) return null;
  return 'Say what this money is for: the car, the dates and why we ask (they do not have our background), then the one thing to do (REQ-1488).';
}
const GENERIC = /^(?:class|series|sport|convertible|sedan|coupe|package|amg|edition|competition|premium|preferred|base|limited|white|black|sel|se|le|xl|sle|line|hybrid|plug|in|the)$/i;
/** The words a message names a car by: its model ("Escalade", "C300", "Elantra"), never its make or its year. */
export function carWords(name) {
  const rest = String(name ?? '').replace(/^\d{4}\s+/, '').replace(/^(?:Mercedes-Benz|Land Rover|Rolls-Royce|[A-Za-z]+)\s+/, '');
  if (/^Range Rover/i.test(rest)) return ['Range Rover'];
  // a bare number ("300", "3") is a price or a day, not a car
  const own = rest.split(/[\s()]+/).filter((w) => w.length > 2 && !/^\d+$/.test(w) && !GENERIC.test(w) && !/^[A-Z]-Class$/i.test(w));
  return own.length ? own : [/^\d$/.test(rest.split(/\s+/)[0]) && !/series/i.test(rest) ? String(name).replace(/^\d{4}\s+/, '') : rest.split(/\s+/).slice(0, 2).join(' ')];
}
const OFFERS = /\b(?:put you in|yours|free|instead|offer(?:ed|ing)?|available|we have|we've got|take|switch|swap|how about|would you)\b/i;
const names = (text, car) => carWords(car).some((w) => new RegExp(`(?<![\\w-])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(text));
/** Why a message offers a car that is no match for the one they wanted, or null. mine: the cars of their open bookings and requests; fleet:
 *  list_cars. A car they named themselves may be answered. */
export function badSwitch(body, { mine = [], fleet = [], asked = '' } = {}) {
  const x = tidy(body);
  const wanted = fleet.filter((c) => mine.includes(c.car));
  if (!wanted.length || !OFFERS.test(x)) return null;
  const theirs = new Set(wanted.flatMap((c) => carWords(c.car).map((w) => w.toLowerCase())));
  const odd = fleet.find((c) => !carWords(c.car).some((w) => theirs.has(w.toLowerCase())) && names(x, c.car) && !names(tidy(asked), c.car)
    && !wanted.some((m) => comparable(m, c)) && !fleet.some((d) => d !== c && names(x, d.car) && wanted.some((m) => comparable(m, d)) && carWords(d.car).some((w) => carWords(c.car).includes(w))));
  return odd ? `${odd.car} is no match for the ${wanted[0].car} they wanted (REQ-1482). ${switchList(wanted[0], fleet)}` : null;
}
export function switchList(wanted, fleet) {
  const near = fleet.filter((c) => c.status === 'available' && c.car !== wanted.car && comparable(wanted, c))
    .sort((a, b) => (a.class === wanted.class ? 0 : 1) - (b.class === wanted.class ? 0 : 1) || Math.abs(a.rates.daily_cents - wanted.rates.daily_cents) - Math.abs(b.rates.daily_cents - wanted.rates.daily_cents));
  return near.length ? `Offer one of these, after checking its calendar: ${near.slice(0, 4).map((c) => `${c.car} ($${c.rates.daily_cents / 100}/day)`).join(', ')}.`
    : 'No comparable car is available: still answer them, say when their car can be had, and hand back.';
}

/** REQ-1497 (Dec 30: "Can I rent the Tucson again?" got "not available", and no other car). Why a message that says a car is not free may not
 *  go, or null. cars: the list the run started with. The words may stay when they name another car of the list, or a link to a car or to the
 *  renter's extend page. */
const DENIES = /(?:\bnot|n't|\bno longer)\b[^.!?]{0,20}\b(?:available|free|for rent)\b|\bunavailable\b|\b(?:is|are|already) (?:fully |already )?(?:booked|taken|rented)\b|\bout on (?:a|another) rental\b|(?:\bdo not|\bdon't|\bno longer) have (?:the|that|this)\b|(?:\bcan't|\bcannot|\bcan not|\bunable to) (?:offer|rent)\b/i;
// a car that is not one of ours (Dec 31: a Tesla, a Porsche Macan and a convertible of a partner were refused twice with nothing offered)
const MAKES = /\b(?:acura|alfa|audi|bmw|bentley|buick|cadillac|chevrolet|chevy|chrysler|dodge|ferrari|ford|genesis|gmc|honda|hyundai|infiniti|jaguar|jeep|kia|lamborghini|land rover|range rover|lexus|lincoln|maserati|mazda|mercedes|mini|mitsubishi|nissan|porsche|ram|subaru|tesla|toyota|volkswagen|vw|volvo)\b/i;
const ASKS_CARS = /\b(?:what|which|any)\b[^.!?]{0,40}\b(?:cars?|models?|vehicles?|suvs?)\b[^.!?]{0,40}\b(?:available|free|have)\b|\bwhat (?:do you have|is|are|'s)\b[^.!?]{0,30}\b(?:available|free)\b/i;
const OTHER_THING = /\bfor you\b|\byour (?:booking|payment|rental|offer|deposit)\b|\b(?:delivery|parking|fees?|tolls?|charge|cost|cards?)\b/i;
/** "it is free from Thursday", "book it from Jan 11", "back on Friday": the day their car can be had is an answer too. */
const FROM_DAY = /(?<!(?:\bnot|n't|\blonger|\bbe) )\b(?:free|available|book it|have it|back)\b(?: again)?(?: (?:from|on|after|by|as of|starting))? (?:on )?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:mon|tue|wed|thu|fri|sat|sun)\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d|tomorrow|tonight)/i;
export function deadEnd(body, cars = '', asked = '') {
  const x = tidy(body);
  const lines = String(cars).split('\n').filter((l) => /^- .*\((?:free|available) /.test(l)).map((l) => ({ car: l.slice(2, l.search(/ \((?:free|available) /)), text: l.slice(2) }));
  // they asked which cars we have, and the answer names none (Dec 31: "Got your message, thanks! Your offer ... are here")
  const which = lines.length && ASKS_CARS.test(tidy(asked)) && !lines.some((l) => names(x, l.car)) && !/carmacars\.ca\/cars\//i.test(x);
  if (which && !MAKES.test(x.split(/(?<=[.!?])\s+/).filter((s) => !DENIES.test(s)).join(' '))) return bare(lines);
  if (!lines.length || !DENIES.test(x) || FROM_DAY.test(x) || /carmacars\.ca\/(?:cars\/|account\/bookings\/[\w-]+\/extend)/i.test(x)) return null;
  const rest = x.split(/(?<=[.!?])\s+/), no = rest.filter((s) => DENIES.test(s) && !OTHER_THING.test(s));
  const all = [...lines.map((l) => l.car), ...(String(cars).split(/NOT (?:FREE|AVAILABLE) in these 14 days: /)[1] ?? '').split('; ').map((c) => c.split(' (until')[0])].filter(Boolean);
  if (!no.some((s) => /\b(?:car|vehicle|suv|van|truck|that one|this one)\b/i.test(s) || MAKES.test(s) || all.some((c) => names(s, c)))) return null;
  const denied = new Set(all.filter((c) => names(no.join(' '), c)));
  if (lines.some((l) => names(x, l.car) && (!denied.has(l.car) || rest.some((s) => !DENIES.test(s) && names(s, l.car))))) return null;
  return bare(lines);
}
const bare = (lines) => `Do not end on "not available" (REQ-1497): in the same message name one or two of our available cars of a similar class or price, with the days, the price and the link, or say from when the car they asked for is available. Our cars: ${lines.map((l) => l.text).join('; ')}`;

/** The first whole sentences of an automatic answer that fit a text: a long answer is cut where a sentence ends, never in a word. */
export function brief(text, max = TEXT_MAX) {
  const x = String(text ?? '').trim();
  if (x.length <= max) return x;
  let out = '';
  for (const s of x.split(/(?<=[.!?])\s+/)) { if ((out + s).length > max) break; out += `${s} `; }
  return out.trim() || `${x.slice(0, max - 3).replace(/\s+\S*$/, '')}...`;
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** A moment as a customer reads it in Toronto: the weekday, "12-26" and the minutes of the day. */
function moment(at) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'long', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { day: DAYS.indexOf(p.weekday.toLowerCase()), date: `${Number(p.month)}-${Number(p.day)}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
/** What a message says about when: words for the return, words for the pickup, "to", a weekday, today or tomorrow, a date, a clock time, noon, the end of a sentence. */
const WHEN = new RegExp(`\\b(?:(return|bring (?:it|the car) back|drop(?:ped)? ?-?off|due back|back by|back on)|(pick ?-?up|pick (?:it|the car) up|collect|delivery|deliver|yours from|starts?)|(until|till?|to)\\b|(sundays?|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|(?:sun|mon|tues?|wed|thur?s?|fri|sat)(?![a-z']))|(today|tonight|tomorrow)|${MONTH} (\\d{1,2})(?:st|nd|rd|th)?(?!\\d|:|%)|(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MONTH}(?![a-z])|(\\d{1,2})(?::(\\d{2}))? ?([ap])\\.?m\\b\\.?|(noon|midnight))|([.!?])(?=\\s|$)`, 'gi');

/** A sentence about something else than their handover: when a car is free, our hours, an extension, how long an offer stays open. */
const OTHER_WHEN = /\b(?:free|available|open|extend\w*|extension|extra|instead|another|offer)\b/i;
/** The first day, date or time in a message that is not the pickup or the return of one of these bookings, or null. */
export function strangeWhen(body, bookings, now = Date.now()) {
  const own = (bookings ?? []).map((b) => ({ pickup: moment(b.pickup_at), back: moment(b.return_at) }));
  if (!own.length) return null;
  const all = (side) => own.flatMap((b) => (side ? [b[side]] : [b.pickup, b.back])).filter(Boolean);
  const text = tidy(body);
  const sentence = (i) => { const a = Math.max(...['. ', '! ', '? '].map((s) => text.lastIndexOf(s, i))) + 1, b = text.slice(i).search(/[.!?](\s|$)/); return text.slice(a, b < 0 ? undefined : i + b); };
  let side = null, last = null;
  for (const m of text.matchAll(WHEN)) {
    const [, back, out, to, week, rel, mon, d1, d2, mon2, h, mm, ap, word, stop] = m;
    if (stop || back || out) { side = back ? 'back' : out ? 'pickup' : null; last = null; continue; }
    if (to) { if (side === 'pickup' || last) { side = 'back'; last = null; } continue; }
    if (!side && !last && OTHER_WHEN.test(sentence(m.index))) continue;
    // "Sun" the weekday, never "sun" in a sentence: a short name counts only with a capital
    if (week && week.length < 6 && !/^[A-Z]/.test(week)) continue;
    let fits;
    if (week) { const d = DAYS.findIndex((x) => x.startsWith(week.toLowerCase().slice(0, 3))); fits = (x) => x.day === d; }
    else if (rel) {
      const next = /^tomorrow$/i.test(rel);
      // "are you coming today?" names no moment of the booking; "pickup today" does
      if (!next && !side) continue;
      const { date } = moment(now + (next ? 86_400_000 : 0));
      fits = (x) => x.date === date;
    } else if (mon || mon2) { const d = `${MONTHS.indexOf((mon ?? mon2).toLowerCase().slice(0, 3)) + 1}-${Number(d1 ?? d2)}`; fits = (x) => x.date === d; }
    else {
      const min = word ? (/noon/i.test(word) ? 720 : 0) : (Number(h) % 12 + (ap.toLowerCase() === 'p' ? 12 : 0)) * 60 + Number(mm ?? 0);
      fits = (x) => x.min === min;
    }
    // a day and a time next to each other are one moment: "Monday at 9 am" is wrong when only Sunday has a 9
    const can = (last ?? all(side)).filter(fits);
    if (!can.length) return m[0].trim();
    last = can;
  }
  return null;
}

/** Every amount in a message, in cents: "$500", "$1,000.50", "600 dollars". */
export const amountsIn = (body) => [...tidy(body).matchAll(/\$\s?(\d[\d,]*(?:\.\d{1,2})?)(\s?k\b)?|\b(\d[\d,]*(?:\.\d{1,2})?)(\s?k)? (?:dollars|bucks|cad)\b/gi)].map((m) => Math.round(Number((m[1] ?? m[3]).replace(/,/g, '')) * (m[2] || m[4] ? 1000 : 1) * 100));
/** What every renter may be told: the deductible and the claim fee of the agreement, and the young driver fees a day. */
const FIXED = [250000, 7500, 3000, 1500];
const show = (c) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** "Do not send the deposit", "nothing is owed": what a message may say only when the booking asks for no money (REQ-1464: a renter was told
 *  not to send a deposit that the confirmed booking asks for). */
const NO_DEPOSIT = /\b(?:no|without (?:a|any)) (?:security |damage )?deposit\b|\bdeposits?\b[^.!?]{0,30}\b(?:is|are|was)(?: not|n't)\b[^.!?]{0,15}\b(?:needed|required|necessary|due)\b|\bdeposits?\b[^.!?]{0,30}\b(?:is|are|was) (?:waived|optional|zero|\$0)|\b(?:don't|do not|doesn't|does not|no need to|needn't|not have to) (?:\w+ ){0,3}(?:send|pay|transfer|leave|make|need|require)\b[^.!?]{0,40}\bdeposit\b/i;
const NO_BALANCE = /\b(?:no|zero|\$0) (?:\w+ )?balance\b|\bbalance (?:is|was|has been) (?:now )?(?:zero|\$0|cleared|settled|paid)\b|\bnothing (?:is |more |else |left )*(?:owed|due|to pay|owing|outstanding)\b|\bowe (?:us )?nothing\b|\b(?:you are|you're|it is|it's) (?:now )?(?:fully|all) paid\b|\bpaid in full\b/i;
const NO_SENDING = /\b(?:don't|do not|no need to) (?:\w+ ){0,3}(?:send|pay|transfer)\b(?! (?:by|with|via|through) (?:e-?transfer|interac|(?:a )?(?:credit|debit)|(?:a )?card|cash|cheque)\b)[^.!?]{0,30}(?:\$\s?\d|\b(?:money|payment|e-?transfer|balance|anything|now|yet)\b)/i;
/** "No deposit from the second driver": about somebody else than who pays. */
const OTHERS = /\b(?:from|for) (?:(?:a|an|the|your) )?(?:second|other|additional|extra|another) drivers?\b/i;
/** "Once the balance is paid", "if you do not pay the deposit": it still asks for the money. */
const STILL_ASKS = /\b(?:once|when|until|after|if|before|as soon as|unless)\b/i;
/** Why a message that says no money is needed is wrong for these bookings, or null. due: [{ number, owed_cents, deposit_cents }], what each still asks for. */
export function deniesMoney(body, due = []) {
  const dep = due.find((d) => d.deposit_cents > 0), bal = due.find((d) => d.owed_cents > 0);
  for (const s of tidy(body).split(/(?<=[.!?])\s+/)) {
    if (STILL_ASKS.test(s)) continue;
    if (dep && ((NO_DEPOSIT.test(s) && !OTHERS.test(s)) || NO_SENDING.test(s))) return `Booking ${dep.number} asks for a deposit of ${show(dep.deposit_cents)} by credit card or ${show(dep.deposit_cents * 2)} by debit, and it is not in yet. Never say that it is not needed.`;
    if (bal && (NO_BALANCE.test(s) || NO_SENDING.test(s))) return `Booking ${bal.number} still has ${show(bal.owed_cents)} to pay. Never say that nothing is owed.`;
  }
  return null;
}

/** The note on an offer or a decline (REQ-1464): the offer itself shows its price, deposit and dates, so the note names none and cannot differ. */
export function offerNote(words) {
  const x = tidy(words);
  const odd = /\$\s?\d[\d,.]*|\b\d[\d,.]* ?(?:(?:dollars|bucks|cad|percent)\b|%)|\b\d{1,2}(?::\d{2})? ?[ap]\.?m\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b/i.exec(x)?.[0] ?? NO_DEPOSIT.exec(x)?.[0];
  return odd ? `"${odd}": the offer shows the price, the deposit and the dates by itself. Leave amounts, percentages, days, times and the deposit out of its note.` : null;
}

const KEEPS = '(?:extend\\w*|extension|keep (?:it|(?:the|your|that) [\\w-]+)|stay longer)';
/** REQ-1473 (CC-10993, Dec 27): the same extension was refused twice because an unpaid offer followed. The renter who has the car keeps it, whoever
 *  is next. "We can't extend it until you pay" is a step and no refusal. */
const NO_EXTENSION = new RegExp(`\\b(?:can't|cannot|can not|couldn't|unable to|not able to|won't be able to|not possible to)\\b[^.!?]{0,25}\\b${KEEPS}\\b(?![^.!?]*\\b(?:until|till|unless|without|before you|by (?:text|phone|e-?transfer|cash)|twice|past|beyond)\\b)|\\b(?:isn't|is not|not) (?:\\w+ )?available\\b[^.!?]{0,30}\\b(?:${KEEPS}|after (?:your return|that|then)|those (?:extra )?days)|\\b(?:booked|reserved|taken)\\b[^.!?]{0,30}\\b(?:right after|after (?:you|your)|next)\\b[^!?]{0,80}\\b(?:back|return it|due)\\b|\\b(?:next|another|other) (?:renter|booking|customer|person)\\b[^!?]{0,80}\\b(?:(?:must|has to|have to|needs? to) (?:be|come|bring|return)|bring it back|due back)\\b`, 'i');
/** REQ-1518 (Dec 31): "the price is not set" and "don't send an e-Transfer" went to a renter whose page showed the price. ext: the bookings with an
 *  extension price: { number, page, open }. */
export function deniesExtension(body, ext = []) {
  const x = tidy(body), e = ext?.find((i) => i.open) ?? ext?.[0];
  if (!e) return null;
  const no = NO_EXTENSION.exec(x)?.[0];
  if (no) return `"${no}": the renter who has the car keeps it, whoever is booked next, paid or not (REQ-1473, REQ-1489). Say yes, give the price of get_booking (extension) and send ${e.page}.`;
  const noPrice = /\b(?:price|amount|cost|total)\b(?: (?:for|of) [^.!?$]{1,50}?)? (?:(?:is|has|was)(?: not|n't)(?: been)?|not)(?: yet)? (?:set|confirmed|ready|available|calculated|finali[sz]ed)\b|\bno (?:price|amount) (?:is |has been )?(?:set|yet)\b|\b(?:don't|do not) have (?:a|the|an|your)(?: \w+)? (?:price|amount)\b/i.test(x);
  // an order not to pay, not "you don't pay delivery again" or "don't send a second e-Transfer"
  const noPay = !!e.open && /(?:^|[.!?,:;] ?|\bplease |\bso |\bbut |\band )(?:please )?(?:(?:don't|do not) (?:send|pay|make)|hold off on (?:sending|paying|making))(?: (?:the|an?|any|your|us))*(?: (?:e-?transfer|payment|money|anything|it|yet|now|until))\b(?! (?:extra|again|twice|more))/i.test(x);
  return noPrice || noPay ? `The extension of ${e.number} has a price on their page. Read get_booking (extension), say that price and the new return, and send ${e.page}. Never tell them that no price is set or not to pay.` : null;
}

/** Why a message differs from this person's open bookings as they are now, or null (Dec 26: "$500", "a 3% fee" and "return Monday" went out
 *  after the booking had other values). cents: the amounts of the bookings. deposits: their deposits, by credit and by debit. seen and
 *  percents: what the records gave in this run (a listed rate, a promo code). */
export function differs(body, { bookings = [], cents = new Set(), deposits = new Set(), seen = new Set(), percents = new Set(), now = Date.now() } = {}) {
  if (String(body ?? '').length > 4000) return 'It is too long to check: at most 4,000 characters.';
  const x = tidy(body), are = [...deposits].map(show).join(' or ');
  for (const part of x.split(/(?<=[.!?])\s+(?=[A-Z])/)) {
    const about = /\bdeposits?\b/i.test(part);
    // beside the word deposit only the booking's own amounts count: a car's listed deposit is not the one that was agreed
    // a listed daily rate times the days the message names, before or with tax
    const days = [...part.matchAll(/\b(\d{1,2})[ -](days?|nights?|weeks?)\b/gi)].map((m) => Number(m[1]) * (/^w/i.test(m[2]) ? 7 : 1));
    const worked = (c) => !about && [...seen].some((r) => days.some((n) => c === r * n || c === Math.round(r * n * 1.13)));
    const odd = amountsIn(part).find((c) => !(worked(c) || cents.has(c) || (about ? !bookings.length && seen.has(c) : FIXED.includes(c) || seen.has(c))));
    if (odd !== undefined) return `${show(odd)} is not on ${bookings.length ? 'their booking now' : 'any record you read in this run'}${about && are ? `: the deposit is ${are}` : ''}.`;
    for (const m of part.matchAll(/\bdeposit(?: is| of| would be| will be|:)?(?: now| only| just)? \$ ?([\d,.]*\d)|\$ ?([\d,.]*\d) (?:security )?deposit\b/gi)) {
      const c = Math.round(Number((m[1] ?? m[2]).replace(/,/g, '')) * 100);
      if (deposits.size && !deposits.has(c)) return `The deposit is ${are} now, not ${show(c)}.`;
    }
  }
  const pc = [...x.matchAll(/(\d+(?:\.\d+)?) ?(?:%|percent\b|per cent\b)/gi)].find((m) => Number(m[1]) !== 13 && !percents.has(Number(m[1])));
  if (pc) return `"${pc[0]}" is on no record you read in this run. Leave the percentage out.`;
  const odd = strangeWhen(x, bookings, now);
  return odd ? `"${odd}" is not when their booking starts or ends now.` : null;
}
