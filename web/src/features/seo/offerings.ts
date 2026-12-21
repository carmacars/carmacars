// REQ-175 (the owner, Nov 28 20:19: "Like yes, we've given long term renters the car before after a long time of
// renting it."): rent to own is an offering, case by case. One wording, used by the rent to own landing page (place_terms
// rent-to-own-cars, migration 5320), the business block, the structured data and the chat answers. It promises no price,
// no term and no outcome: a long-term renter MAY be offered the car after a long rental, and staff decide each case.

export const RENT_TO_OWN_SLUG = 'rent-to-own-cars';
export const RENT_TO_OWN_PATH = '/buy/rent-to-own-cars';

/** The one sentence everything else repeats (plain, no token). */
export const RENT_TO_OWN_SENTENCE = 'Rent to own is offered case by case: a long-term renter may be offered the car after a long rental. There is no set price or term, and nothing is promised up front.';

/** The landing page note (place_terms.intent_note); {{maxDays}} is filled by the page. */
export const RENT_TO_OWN_NOTE = 'Rent to own is offered case by case: a long-term renter may be offered the car after a long rental. There is no set price or term, and nothing is promised up front. Start with a monthly rental, renewed with a new agreement up to {{maxDays}} days at a time.';

/** The question and answer of the landing page and the chat. */
export const RENT_TO_OWN_FAQ = {
  question: 'Do you offer rent to own?',
  answer: 'Yes, case by case. A long-term renter may be offered the car after a long rental. There is no set price or term and nothing is promised up front: send a request and a person replies.'
};

/** The offering as a row of the business block. */
export const RENT_TO_OWN_ROW: [string, string] = ['Rent to own', 'Case by case: a long-term renter may be offered the car after a long rental, with no set price or term'];

/** The structured data of the offering: a Service of the business, with no price (none is promised). */
export function rentToOwnServiceLd(base: string) {
  return { '@type': 'Service', '@id': `${base}${RENT_TO_OWN_PATH}#service`, name: 'Rent to own', serviceType: 'Rent to own', url: base + RENT_TO_OWN_PATH,
    description: RENT_TO_OWN_SENTENCE, provider: { '@id': `${base}/#business` } };
}

/** The chat reply to a question about rent to own (no model call). */
export const RENT_TO_OWN_ASK = /\b(rent[- ]?to[- ]?own|rent[- ]?2[- ]?own|rto|lease[- ]?to[- ]?own|own the car after|buy the car after)\b/i;
