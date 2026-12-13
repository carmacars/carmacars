// REQ-1095: questions the live chat used to hand to a person ("A team member will help you with that") that the site
// already answers in plain words: rideshare and delivery work, licences from other provinces and countries, young drivers,
// returns outside office hours, withdrawing a request, driving outside Ontario, one-way returns, tolls and tickets,
// winter tires and baby seats, kilometres. One topic table in plain code, no model, the same words as the public pages
// (site-pages/copy.ts) and no amount that the database did not give (every reply still passes checkReply). Pure.
import { FOREIGN_LICENCE } from '../site-pages/copy.ts';
import type { ChatFacts } from './agent.ts';

type Topic = [name: string, re: RegExp, say: (f: ChatFacts) => string];

const hours = (min?: number) => (min && min >= 60 ? `${Math.round(min / 60)} hour${Math.round(min / 60) === 1 ? '' : 's'}` : 'a short');

export const POLICY_TOPICS: Topic[] = [
  ['rideshare', /\b(uber|lyft|rideshare|ride[- ]share|doordash|door dash|skip the dishes|skipthedishes|instacart|delivery (driver|driving|work|job)|gig (work|driv\w+))\b/i,
    () => 'Welcome. Rideshare and delivery driving are allowed under the rental agreement. Tell us in your booking request; once booked, your booking page makes the documents the platforms ask for (Uber, Lyft, DoorDash, Uber Eats, Instacart and others). Check each platform\'s own vehicle rules too.'],
  ['licence_elsewhere', /\b(foreign|international|abroad|overseas|tourist|visitor|visiting|out of province|outside (of )?(ontario|canada)|licen[cs]e (from|in) (the )?[a-z ]{3,}|(us|u\.s\.|usa|american|german|uk|british|european|quebec|alberta|calgary|bc|british columbia|manitoba|saskatchewan|nova scotia|new brunswick|indian|pakistani|iraqi) (driver'?s? )?licen[cs]e|(flying|coming|travel\w*|arriving) (in|into|to) (toronto|ontario|canada)|from the (us|states|united states)|german|nummer|international driving permit|idp)\b/i,
    () => FOREIGN_LICENCE],
  ['young_licence', /\b(g2|g1|n1|learner|new driver|(i'?m|i am|im|age) (1[5-9]|20|21|22|23|24)\b(?!\s*(min|minute|hour|hr|day|km|mile|k\b|%))|\b(1[5-9]|20) ?(yo|y\/o|years? old)|under (18|21|25))\b/i,
    (f) => `We rent to drivers ${f.rules.standard_min_age ?? 21} or older with a full Ontario licence (${(f.rules.licences ?? ['G']).join(', ')}). Drivers 18 to 20 can rent only the cars marked so, with a young driver fee. Other licence classes, like a G2, are reviewed by our staff: send a booking request and tell us your licence and age. A way to pay in your name is needed too.`],
  ['after_hours', /\b(office (is )?closed|after hours|after[- ]hours|late at night|midnight|overnight|weekend return|return (it |the car |the vehicle )?(late|early|at night)|drop (it )?off (late|early|at night)|pick ?up (late|early|at night)|what time (can|do) (i|we) (pick|return|drop))\b/i,
    (f) => `Pickup and return work any time, day or night, with at least ${hours(f.rules.notice_minutes)} notice. Put your time in the booking request and we confirm it in your offer.`],
  ['withdraw_request', /\b(cancel|withdraw|undo)\b.*\b(request|booking request)\b|\b(request|booking request)\b.*\b(cancel|withdraw)\b/i,
    () => 'A booking request takes no payment, and you can withdraw it at any time: sign in, open your request in your account and choose Withdraw. Then you can send a new one. Once an offer is paid, cancelling follows the refund times on our Cancellation page.'],
  ['ontario_only', /\b(drive (it |the car )?(to|in|into|outside)|take (it |the car )?(to|out of)|road ?trip|(to|into) (quebec|montreal|ottawa|new york|nyc|buffalo|michigan|detroit|usa|the us|the states|united states|vancouver|calgary)|cross(ing)? the border|border)\b/i,
    () => 'The car stays in Ontario unless we agree in writing first. Tell us your trip in the booking request and we answer before you pay.'],
  ['one_way', /\b(one[- ]way|drop(ping)?( it| the car)? off (in|at|somewhere|elsewhere)|different (city|location)|return (it |the car )?(in|at) (another|a different))\b/i,
    () => 'Return the car to the place we agreed, with all the keys: a car left anywhere else has not been returned. If you need a different return place, say so in the booking request and a salesperson tells you the price before you pay.'],
  ['tolls', /\b(407|tolls?|toll road|speeding (ticket|fine)|parking (ticket|fine)|tickets?|fines)\b/i,
    () => 'Tolls, tickets and fines are yours to pay, including Highway 407 ETR. We send you the notice when one arrives, with an admin fee on each one.'],
  ['seasonal_extras', /\b(winter tires?|snow tires?|child seat|baby seat|car seat|booster)\b/i,
    () => 'Winter tires and baby seats are available on request. Ask for them in your booking request and the price is in your offer, before you pay.'],
  ['kilometres', /\b(unlimited|mileage|kilomet(re|er)s?|kms?)\b/i,
    () => 'Each car includes a number of kilometres a day, shown on its page. Extra kilometres are billed per km, set per car, and shown in your quote.']
];

/** The answer to a message about one or two of the topics above, or null. A message of 400 characters or less. */
export function policyReply(f: ChatFacts, text: string, also?: { topic: string; reply: string } | null): { topic: string; reply: string } | null {
  const t = text.trim();
  if (!t || t.length > 400) return null;
  const hits = POLICY_TOPICS.filter(([, re]) => re.test(t));
  if (!hits.length || hits.length > 2) return null;
  if (also) hits.push([also.topic, /./, () => also.reply]);
  const dated = /\b\d{4}-\d{2}-\d{2}\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b(today|tomorrow|tonight|next week)\b/i.test(t);
  return { topic: hits.map((h) => h[0]).join('+'), reply: `${hits.map((h) => h[2](f)).join(' ')} ${dated ? 'Tell me which car you want and I will check those dates.' : 'Tell me your dates and I can check which cars are free.'}` };
}
