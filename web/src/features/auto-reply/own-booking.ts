// REQ-1463: the first step of every answer: a plain question about the sender's own booking, answered in code from the booking itself. Only one
// short question that is clearly one of these; a message that says or asks anything else goes on to the next step, whole. Pure: faq.test.ts.

export interface OwnBooking {
  number: string; status: 'offered' | 'confirmed' | 'on_rent'; car: string; pickup: string; return: string; pickup_place: string | null; return_place: string | null;
  owed_cents: number;
  /** null: no deposit is asked for (paid, waived or none) */
  deposit_card_cents: number | null; deposit_debit_cents: number | null;
}

const money = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
/** Words that make it more than a plain question: something happened, something is wrong, a second person, or another car. */
const MORE = /\b(already|paid|sent|charged|not|never|wrong|instead|refund\w*|cancel\w*|accident|damage\w*|tickets?|tolls?|police|tow(ed)?|broke\w*|flat|tires?|warning|lights?|different|another car|other car|change|swap|switch|friend|wife|husband|brother|drivers?|insurance|coverage|late|early|earlier|deliver\w*|he|she|they)\b|n'?t\b/i;
const TOPICS: Array<[string, RegExp]> = [
  ['where', /\b(where (do|should|can|am|is|are|would) (i|we|you|the (office|shop|location|pick ?up))\b|(what'?s|what is|send me|send|have|get|need) (the|your|ur) (exact )?(address|location)\b)|^(the )?(address|location)( please| pls)?\W*$/i],
  ['when', /\b(when (is|do|am|should) (it|the car|my|i|we)\b.{0,30}\b(due|return|back|pick)|what time (is|do|am) (it|the car|my|i|we)\b.{0,30}\b(due|return|back|pick)|when is (the )?(return|drop ?off|pick ?up))/i],
  ['extend', /\b(extend|keep (it|the car|this car) (for )?(longer|another|until|till|one more|\d))\b/i],
  ['pay', /\b(how|where) (do|can|should|would) (i|we) (make (the|a|my) )?(pay|payment)\b|\b(pay(ment)?|offer|booking) link\b|\blink to (pay|sign|book)\b/i],
  ['owe', /\bhow much (do|would) (i|we) (still )?owe\b|\bwhat('?s| is) (my|the) (remaining )?balance\b|\bdo i (still )?owe\b/i],
  ['deposit', /\b(how much|what'?s|what is)\b(?!.*\bmy\b).{0,25}\bdeposit\b/i]
];
const RETURN = /\b(return|drop|back|due|bring)\b/i, PICKUP = /\bpick/i;
const HELLO = /^(hi|hey|hello|good (morning|evening|afternoon))( there| carmacars)?\W+/i;

/** The answer to a plain question about their own booking, or null (the next step has it). */
export function ownAnswer(text: string, b: OwnBooking | null): { topic: string; answer: string } | null {
  if (!b) return null;
  const t = text.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim().replace(HELLO, '');
  // one sentence, one question
  if (t.split(' ').length > 16 || /[.!?,;]\s+\S/.test(t) || /\band\b/i.test(t) || MORE.test(t)) return null;
  const hits = TOPICS.filter(([, re]) => re.test(t));
  if (hits.length !== 1) return null;
  const topic = hits[0]![0], page = `carmacars.ca/account/bookings/${b.number}`, out = b.status === 'on_rent';
  const say = (answer: string | null | false) => (answer ? { topic, answer } : null);
  const back = RETURN.test(t) && !PICKUP.test(t);
  switch (topic) {
    case 'where': {
      if (PICKUP.test(t) && out) return null;
      const place = out || back ? b.return_place : b.pickup_place;
      return say(!!place && (out || back ? `Bring the ${b.car} back to ${place}, ${b.return}.` : `Pickup is at ${place}, ${b.pickup}.`));
    }
    case 'when': return say(back ? `The ${b.car} is due back ${b.return}.` : !out && `Your ${b.car} pickup is ${b.pickup}.`);
    case 'extend': return say(out && `Pick your new return day here and see the price before you pay: ${page}/extend`);
    case 'pay': return say(b.status === 'offered' ? `Approve, sign and pay for the ${b.car} here: ${page}/offer` : b.owed_cents > 0 && `You have ${money(b.owed_cents)} to pay. Pay it here: ${page}`);
    case 'owe': return say(b.owed_cents > 0 && b.status !== 'offered' && `You have ${money(b.owed_cents)} to pay. Pay it here: ${page}`);
    default: {
      if (out || b.deposit_card_cents == null) return null;
      const debit = b.deposit_debit_cents && b.deposit_debit_cents !== b.deposit_card_cents ? `, or ${money(b.deposit_debit_cents)} by debit` : '';
      return say(`The deposit for the ${b.car} is ${money(b.deposit_card_cents)} on a credit card${debit}. It is separate from the rental price.`);
    }
  }
}
