// REQ-1550 (the owner, Jan 1 2027: "Stop referring to available cars as free. ... just refer to them as available."): the words that
// call a car, a date or a time "free". "Free delivery" and other no-charge uses stay. Read by the message check (plain-words.mjs),
// which refuses them in what an agent or a thread writes, and by the lint over every string in the site, the app and the briefs.
const VERB = String.raw`(?:'s|'re| (?:is|are|was|were|be|stays?|sits?|looks?|shows?|turns?)| (?:must|will|may|might|can|should)(?: still| only| not)? be)`;
// what is asked or told about no charge, not about a car: "Delivery to the airport is free for your dates", "the first day is free"
const CHARGED = String.raw`(?:delivery|cancell?ation|cancelling|pick ?up|collection|parking|tolls?|seat|upgrade|first day|charging|tracker|listing|signing up|account|app|quote|requests?|location|lead)`;
const AVAILABLE = [
  // "the RAV4 is free", "both are free", "is the Malibu free?"
  new RegExp(String.raw`[\w}]${VERB}(?: (?:not|still|also|both|now|currently))* free\b(?![- ](?:to\b|of\b|delivery|with|for (?:our|owners|the first|vehicle owners)))`),
  /\b(?:is|are) (?:the|our|your|this|that) (?:[\w.-]+ ){1,4}free\b(?=\s*(?:\?|$|(?:on|for|from|this|tomorrow|today)\b))/,
  // "a free car", "free cars", "free dates", "a free time"
  /\bfree (?:(?:similar|real|other|example|small) )?(?:cars?|vehicles?|SUVs?|vans?|dates|times?|stretch(?:es)?|one of)\b(?!-)/,
  // "free now", "free on those dates", "free from Friday", "free these days"
  /\bfree (?:now|today|tomorrow|tonight|then|again|these (?:days|weeks)|that day|those days|this (?:week|weekend)|right now|later|sooner|until|till|every day|(?:from|for|on|between) (?:\$|\d|the\b|those|these|that|your|their|its|dates|today|tomorrow|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday))/,
  // "the car is not free", "which cars are free", "cars that are free", "if it is still free"
  new RegExp(String.raw`(?:\b(?:cars?|vehicles?|dates?|time|slot|days?|which|what|who|it|they|one|ones|none of them|corolla|civic|model)\b|\$\{x\})(?: that| who)?${VERB}(?: (?:not|still|also|all|both|now|only|currently|completely))* free\b(?![- ](?:to\b|delivery|with|for (?:our|owners|the first|vehicle owners)))`),
  /\b(?:is|are) (?:the |our |any |a |an )?(?:\$\{x\}|[a-z0-9$][\w-]*(?: [a-z0-9][\w-]*){0,2}) free (?:this|on|from|for|tomorrow|today)\b/,
  /\b(?:not free|free or not|free or taken|it's free|nearest free|next free|show(?:s)? (?:it |as )?free|says free|marked free|car free|free and busy|going out and free)\b/,
  /\b(?:cars?|vehicles?) free\b|\bnone free\b|\bfree ·|\bwhite: free\b|\bsuggest a similar free\b|\bclosest free\b/,
  /^free (?:now|today|this weekend|until|tomorrow|for these dates)\b|^(?:not free|free every day shown)\b/,
];
// no charge, not availability: these words stay
const NO_CHARGE = /free and not required|free days?\b|(?:and|today;|day;) it is free|it is free(?:, and| and it|: )|\bfree of\b|free allowance|send it free|literally free|free car rental leads|next free from|free: there is nothing|(?:request|quote|asking|pickup|delivery|collecting[^.]*) (?:itself )?is (?:always )?free|car rental is free|free (?:upgrade|request|replay|games?|rental days?|months?|visit|extra|plan|source)|your own use is free|free when (?:not booked|the vehicle)|free under a rental|free some space|next free from|the free number|free it\b|(?:dates )?to free\b|free for the (?:first|fleet)|free (?:daily )?(?:use|quota)|free AI\b|leads really free/;

const NO_CHARGE_OF = new RegExp(String.raw`\b${CHARGED}s?(?: (?!(?:the |our |your )?(?:car|vehicle)s?\b)[\w']+){0,3}?${VERB}(?: (?:not|still|also|always|now|both))* free\b|\bcancell?(?:ation|ing)\b[^.!?]{0,30}\bfree\b|\b(?:is|are) (?:the |our |your )?${CHARGED}s? free\b`);

/** The places in these words where "free" is said of availability. */
export function freeSpots(words) {
  const x = String(words).replace(/[‘’]/g, "'").toLowerCase();
  const spans = (list) => list.flatMap((re) => [...x.matchAll(new RegExp(re.source, 'gi'))].map((m) => [m.index, m.index + m[0].length]));
  const yes = spans(AVAILABLE), no = spans([NO_CHARGE, NO_CHARGE_OF]);
  return [...x.matchAll(/\bfree\b/g)].map((m) => m.index).filter((i) => yes.some(([a, b]) => i >= a && i < b) && !no.some(([a, b]) => i >= a && i < b));
}
/** "free" used of availability in these words, or null. */
export function freeSaid(words) {
  const [i] = freeSpots(words);
  return i === undefined ? null : String(words).slice(Math.max(0, i - 30), i + 25).replace(/\s+/g, ' ').trim();
}
/** The same words with "available" in each of those places ("a free car": "an available car"). */
export function asAvailable(words) {
  let x = String(words);
  for (const i of freeSpots(x).reverse()) x = x.slice(0, i).replace(/\b([Aa]) $/, '$1n ') + 'available' + x.slice(i + 4);
  return x;
}
