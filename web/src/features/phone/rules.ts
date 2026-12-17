// REQ-835: call summaries and suggested text replies in plain code (no model). Topic words pick what the caller wanted; what we
// promised comes from our own lines of the transcript. Pure, so the site and the unit tests share it (rules.test.ts).

const TOPICS: Array<[string, RegExp]> = [
  ['an accident, damage or a claim', /\b(accident|crash|collision|damage[d]?|dent|scratch|claim|adjuster|police|tow(ed)?)\b/i],
  ['a payment, refund or deposit', /\b(refund|deposit|charged|charge|payment|pay|e-?transfer|invoice|receipt)\b/i],
  ['cancelling or changing a booking', /\b(cancel|change (my|the) (booking|reservation|dates?)|reschedul\w*|extend|extension)\b/i],
  ['a pickup or a return', /\b(pick ?up|pick-up|drop ?off|return(ing)?|check-?in|check-?out|keys?)\b/i],
  ['delivery', /\b(deliver\w*|airport|bring (it|the car))\b/i],
  ['a price or a quote', /\b(price|prices|quote|how much|rate|rates|cost|per day)\b/i],
  ['availability or a booking', /\b(available|availability|book(ing)?|reserve|reservation|rent(al)?|need a car|looking for a car)\b/i],
  ['rent to own', /\b(rent to own|rent-to-own|buy the car|lease)\b/i],
  ['a complaint', /\b(complain\w*|unacceptable|terrible|not happy|disappointed|rude)\b/i],
  ['a job', /\b(job|hiring|interview|apply|application|work for)\b/i]
];
const PROMISES: Array<[string, RegExp]> = [
  ['an offer will be sent', /\b(send (you )?(the |an )?offer|offer (will|is going to) (be|come)|email you the offer)\b/i],
  ['a call back was promised', /\b(call (you )?back|ring you back|give you a call|we('| wi)ll call)\b/i],
  ['a text or email will follow', /\b(text you|email you|send you an email|send you a text|follow up)\b/i],
  ['a person will look into it', /\b(look into|check on|find out|get back to you|someone will)\b/i]
];

/** One plain sentence (at most about 20 words) for a call transcript ("CarmaCars: ..." and "Caller: ..." lines). */
export function summarizeCall(transcript: string): string {
  const text = transcript.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const callerLines = transcript.split('\n').filter((l) => /^Caller:/i.test(l)).map((l) => l.replace(/^Caller:\s*/i, '')).join(' ');
  const ours = transcript.split('\n').filter((l) => /^CarmaCars:/i.test(l)).map((l) => l.replace(/^CarmaCars:\s*/i, '')).join(' ');
  // a site call is one block of both sides: no speaker label, so every word counts as both
  const heard = callerLines || text;
  const said = ours || text;
  const topics = TOPICS.filter(([, re]) => re.test(heard)).map(([t]) => t).slice(0, 2);
  const promise = PROMISES.find(([, re]) => re.test(said))?.[0] ?? null;
  const words = text.split(' ').length;
  if (!topics.length) {
    const first = (callerLines || text).split(' ').slice(0, 14).join(' ');
    return `${words < 12 ? 'Very short call' : 'Call'}: "${first.replace(/["—]/g, '')}"${words > 14 ? '...' : ''}`.slice(0, 200);
  }
  return `Caller asked about ${topics.join(' and ')}${promise ? `; ${promise}` : ''}.`;
}

export interface DraftInput { who: string; booking: Record<string, unknown> | null; messages: Array<{ from?: unknown; text?: unknown }> }

/** A short text reply a staff member can send or edit: it answers the kind of message, promises nothing and quotes no price. */
export function draftReply(c: DraftInput): string | null {
  const last = [...c.messages].reverse().find((m) => m.from === 'customer');
  const body = typeof last?.text === 'string' ? last.text : '';
  if (!body.trim()) return null;
  const first = (c.who ?? '').trim().split(/\s+/)[0] ?? '';
  const hi = /^[A-Za-z][A-Za-z'-]{1,20}$/.test(first) ? `Hi ${first}, ` : 'Hi, ';
  const num = typeof c.booking?.booking_number === 'string' ? ` (booking ${c.booking.booking_number})` : '';
  let t: string;
  if (/^\s*(thanks|thank you|thx|ok|okay|great|perfect|got it)\b/i.test(body)) t = `${hi}you are welcome. Message us any time.`;
  else if (/\b(accident|crash|damage|claim|police|tow)/i.test(body)) t = `${hi}we are sorry to hear that. A team member will call you as soon as possible. Are you safe?`;
  else if (/\b(refund|deposit|charged|payment)\b/i.test(body)) t = `${hi}thanks for your message${num}. A team member is checking this and will reply shortly with an update.`;
  else if (/\b(cancel|extend|extension|change)\b/i.test(body)) t = `${hi}thanks for letting us know${num}. A team member will confirm the change with you shortly.`;
  else if (/\b(pick ?up|drop ?off|return|keys?|where|what time|address)\b/i.test(body)) t = `${hi}thanks${num}. A team member will confirm the pickup and return details with you shortly.`;
  else if (/\b(price|quote|how much|available|availability|book)/i.test(body)) t = `${hi}thanks for your interest. A team member will check and send you the details shortly.`;
  else t = `${hi}thanks for your message${num}. A team member will reply shortly.`;
  return `${t} CarmaCars`.slice(0, 300);
}
