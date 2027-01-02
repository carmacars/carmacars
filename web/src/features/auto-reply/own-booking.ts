// REQ-1463: the first step of every answer: a plain question about the sender's own booking, answered in code from the booking itself. The whole
// message must be one of these questions; one word more ("... it smells like smoke") and it goes on to the next step, whole. Pure: faq.test.ts.

export interface OwnBooking {
  number: string; status: 'offered' | 'confirmed' | 'on_rent'; car: string; pickup: string; return: string;
  /** null: we bring or collect the car */
  pickup_place: string | null; return_place: string | null;
  owed_cents: number;
  /** REQ-1478: the renter before still has the car: no answer states the pickup time */
  car_out?: boolean;
  /** null: no card deposit is asked for (paid, waived, none, or cash or e-Transfer); debit null: a debit card is not taken for it */
  deposit_card_cents: number | null; deposit_debit_cents: number | null;
}
/** live alone: they have a booking, and code cannot answer from it. */
export type OwnFacts = { live: true } & Partial<OwnBooking>;

const money = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
/** REQ-1561: people stood in front of the building and could not find the unit. */
const at = (place: string) => (/1571 the queensway/i.test(place) && !/back/i.test(place) ? `${place}, at the back of the building` : place);
const CAR = String.raw`(?:it|the (?:car|vehicle|rental)|this (?:car|one)|my (?:car|rental))`;
const I = String.raw`(?:i|we)(?: (?:have|need|supposed) to)?`;
const TIME = String.raw`(?: (?:for|until|till|to|by|an?|one|two|three|another|more|the|few|couple|of|extra|longer|next|this|\d{1,2}(?:st|nd|rd|th)?|days?|weeks?|months?|weekend|tomorrow|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december|\d{1,2}(?::\d\d)? ?(?:am|pm)))*`;
const TOPICS: Array<[string, string]> = [
  ['pickup place', String.raw`where (?:do|should|can|am) ${I} (?:pick ${CAR} up|pick ?up(?: ${CAR})?)|where(?:'s| is) (?:the |my )?pick ?up(?: (?:place|location|spot|address))?|(?:what(?:'s| is) )?(?:the |my )?pick ?up (?:address|location)|(?:what(?:'s| is) )?the (?:address|location) for (?:the )?pick ?up`],
  ['return place', String.raw`where (?:do|should|can|am) ${I} (?:drop ${CAR} off|drop ?off(?: ${CAR})?|return(?: ${CAR})?|bring ${CAR}(?: back)?)|where(?:'s| is) (?:the |my )?(?:drop ?off|return)(?: (?:place|location|spot|address))?|(?:what(?:'s| is) )?(?:the |my )?(?:drop ?off|return) (?:address|location)|(?:what(?:'s| is) )?the (?:address|location) for (?:the )?(?:drop ?off|return)`],
  ['place', String.raw`(?:what(?:'s| is) )?(?:(?:the|your|ur) )?(?:address|location)|where are you(?: guys)? located`],
  ['return time', String.raw`(?:when|what time)(?:'s| is) ${CAR} due(?: back)?|(?:when|what time) (?:do|should|am) ${I} (?:return ${CAR}|bring ${CAR} back|drop ${CAR} off|drop off ${CAR})|(?:when|what time)(?:'s| is) (?:the |my )?(?:return|drop ?off)(?: time)?`],
  ['pickup time', String.raw`(?:when|what time) (?:do|should|am) ${I} (?:pick ${CAR} up|pick ?up(?: ${CAR})?)|(?:when|what time)(?:'s| is) (?:the |my )?pick ?up(?: time)?`],
  ['extend', String.raw`(?:(?:can|could|may) (?:i|we)|how (?:do|can) (?:i|we)|(?:i|we)(?: (?:want|need|would like)|'d like) to) (?:extend(?: ${CAR}| (?:my|the) booking)?|keep ${CAR} (?:longer|for|until|till|another))${TIME}`],
  ['pay', String.raw`(?:how|where) (?:do|can|should) (?:i|we) (?:pay(?: for (?:it|this|the (?:car|rental|booking)|my (?:rental|booking)))?|make (?:the|my|a) payment)|(?:the |my )?(?:payment|pay|offer) link`],
  ['owe', String.raw`how much do (?:i|we) (?:still )?owe(?: you)?|what(?:'s| is) my (?:remaining |current )?balance`],
  ['deposit', String.raw`how much(?:'s| is) the (?:security )?deposit|what(?:'s| is) the (?:security )?deposit(?: amount)?|how much deposit(?: do (?:i|we) need)?`]
];
const COMPILED = TOPICS.map(([k, re]) => [k, new RegExp(`^(?:${re})$`)] as const);
const BEFORE = /^(?:(?:hi|hey|hello|good (?:morning|evening|afternoon))(?: there| carmacars)?|please|so|also|sorry|ok|okay|quick question|(?:can|could) you (?:please )?(?:tell|send|give|text) me|(?:tell|send|give|text) me|can (?:i|we) (?:please )?(?:have|get)|do you know|what about)\b[\s,.!:]*/;
const AFTER = /[\s,.!?]*(?:\b(?:please|pls|plz|thanks|thank you|again|exactly))?[\s,.!?]*$/;

/** Which plain question the whole message is, or null. */
export function ownTopic(text: string): string | null {
  let t = text.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\b(what|where|when|how)s\b/g, "$1's").replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 4; i++) t = t.replace(BEFORE, '');
  for (let i = 0; i < 2; i++) t = t.replace(AFTER, '');
  return COMPILED.find(([, re]) => re.test(t))?.[0] ?? null;
}

/** REQ-1478: what every automatic text says in place of a pickup time while the car is not back: the pickup is on, and no time. */
export const WRITE_WHEN_READY = "We'll write to you as soon as the car is ready.";
export const pickupLine = (car: string, pickup: string | null, carOut?: boolean) => (carOut ? `Your ${car} pickup is on. ${WRITE_WHEN_READY}` : `Your ${car} pickup is ${pickup}.`);

/** The answer to a plain question about their own booking, or null (the next step has it). */
export function ownAnswer(text: string, facts: OwnFacts | null): string | null {
  if (!facts?.number) return null;
  const b = facts as OwnBooking, page = `carmacars.ca/account/bookings/${b.number}`, out = b.status === 'on_rent';
  // an offer is not a booking yet: the first to pay gets the car
  const offered = b.status === 'offered' ? ` First to pay gets it: ${page}/offer` : '';
  const where = b.pickup_place ? at(b.pickup_place) : '';
  const pickup = !out && b.pickup_place ? b.car_out ? `Pickup is at ${where}. ${WRITE_WHEN_READY}` : `Pickup is at ${where}, ${b.pickup}.${offered}` : null;
  const back = !offered && b.return_place ? `Bring the ${b.car} back to ${at(b.return_place)}, ${b.return}.` : null;
  const left = b.owed_cents > 0 ? `${money(b.owed_cents)} is left to pay for the rental. Pay it here: ${page}` : null;
  switch (ownTopic(text)) {
    case 'pickup place': return pickup;
    case 'return place': return back;
    case 'place': return out ? back : pickup;
    case 'return time': return offered ? null : `The ${b.car} is due back ${b.return}.`;
    case 'pickup time': return out ? null : offered ? `The ${b.car} is offered to you from ${b.pickup}.${offered}` : pickupLine(b.car, b.pickup, b.car_out);
    case 'extend': return out ? `Pick your new return day here and see the price before you pay: ${page}/extend` : null;
    // a car that is out may have more to pay than the rental: an agent reads it all
    case 'pay': return b.status === 'offered' ? `Approve, sign and pay for the ${b.car} here: ${page}/offer` : out ? null : left;
    case 'owe': return b.status === 'confirmed' ? left : null;
    case 'deposit': return out || b.deposit_card_cents == null ? null
      : `The deposit for the ${b.car} is ${money(b.deposit_card_cents)} on a credit card${b.deposit_debit_cents && b.deposit_debit_cents !== b.deposit_card_cents ? `, or ${money(b.deposit_debit_cents)} by debit` : ''}. It is separate from the rental price.`;
    default: return null;
  }
}
