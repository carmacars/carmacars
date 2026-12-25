// REQ-1095: questions the live chat used to hand to a person ("A team member will help you with that") that the site
// already answers in plain words: rideshare and delivery work, licences from other provinces and countries, young drivers,
// returns outside office hours, withdrawing a request, driving outside Ontario, one-way returns, tolls and tickets,
// winter tires and baby seats, kilometres. One topic table in plain code, no model, the same words as the public pages
// (site-pages/copy.ts) and no amount that the database did not give (every reply still passes checkReply). Pure.
import { FOREIGN_LICENCE } from '../site-pages/copy.ts';
import type { ChatFacts } from './agent.ts';

type Topic = [name: string, re: RegExp, say: (f: ChatFacts) => string, noTail?: boolean];

const hours = (min?: number) => (min && min >= 60 ? `${Math.round(min / 60)} hour${Math.round(min / 60) === 1 ? '' : 's'}` : 'a short');

export const POLICY_TOPICS: Topic[] = [
  ['rideshare', /\b(uber|lyft|rideshare|ride[- ]share|doordash|door dash|skip the dishes|skipthedishes|instacart|delivery (driver|driving|work|job)|gig (work|driv\w+))\b/i,
    () => 'Welcome. Rideshare and delivery driving are allowed under the rental agreement. Tell us in your booking request; once booked, your booking page makes the documents the platforms ask for (Uber, Lyft, DoorDash, Uber Eats, Instacart and others). Check each platform\'s own vehicle rules too.'],
  ['licence_elsewhere', /\b(foreign|international|abroad|overseas|tourist|visitor|visiting|out of province|outside (of )?(ontario|canada)|licen[cs]e (from|in) (the )?[a-z ]{3,}|(us|u\.s\.|usa|american|german|uk|british|european|quebec|alberta|calgary|bc|british columbia|manitoba|saskatchewan|nova scotia|new brunswick|indian|pakistani|iraqi) (driver'?s? )?licen[cs]e|(flying|coming|travel\w*|arriving) (in|into|to) (toronto|ontario|canada)|from the (us|states|united states)|german|nummer|international driving permit|idp)\b/i,
    () => FOREIGN_LICENCE],
  ['young_licence', /\b(g2|g1|n1|learner|new driver|(i'?m|i am|im|age) (1[5-9]|20|21|22|23|24)\b(?!\s*(min|minute|hour|hr|day|km|mile|k\b|%))|\b(1[5-9]|20) ?(yo|y\/o|years? old)|under (18|21|25))\b/i,
    (f) => `We rent to drivers ${f.rules.standard_min_age ?? 21} or older with a full Ontario licence (${(f.rules.licences ?? ['G']).join(', ')}). Drivers 18 to 20 can rent only the cars marked so, with a young driver fee. Other licence classes, like a G2, are reviewed by our staff: send a booking request and tell us your licence and age. A way to pay in your name is needed too.`],
  ['after_hours', /\b(office (is )?closed|after hours|after[- ]hours|late at night|midnight|overnight|weekend return|return (it |the car |the vehicle )?(late|early|at night)|drop (it )?off (late|early|at night)|pick ?up (late|early|at night)|what time (can|do) (i|we) (pick|return|drop))\b|\b(pick ?up|return|drop ?off|collect)\b[^.?!]{0,25}\b(\d{1,2}(:\d{2})? ?(am|pm|a\.m\.|p\.m\.)|midnight|\d{1,2}:\d{2})/i,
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
    () => 'Each car includes a number of kilometres a day, shown on its page. Extra kilometres are billed per km, set per car, and shown in your quote.'],
  // REQ-1158: the rest of what renters ask, in the site's own words (copy.ts REQ_RULES, REQ_DRIVERS, REQ_FEES, DELIVERY_RULES). No amount here:
  // an amount is in the offer, before the renter pays.
  ['smoking', /\b(smok\w*|vap(e|es|ing)|cigar\w*|hookah|weed|cannabis)\b/i,
    () => 'There is no smoking or vaping in any of our cars, and evidence of it is billed as a cleaning fee.', true],
  ['pets', /\b(pets?|dogs?|cats?|puppy|puppies|animals?)\b/i,
    () => 'Pets need our approval first, so mention yours in the booking request. Service animals are always welcome. Hair, odour or soiling is billed as a cleaning fee.', true],
  ['extension', /\b(extend|extension|keep it (a bit |a little )?longer|more days|add (a |an |one )?(day|days|week)|stay (a bit |a little )?longer|need it longer|(bit|little|few (more )?days?) longer|longer than (planned|expected))\b/i,
    () => 'Of course. Ask before your return time: we check that the car is free after your dates and tell you the extra price before you pay. Tap Talk to a person if it is urgent.', true],
  ['late_return', /\b(late (fee|charge|penalt\w*|return)|running late|if i('m| am) late|how late|grace period)\b/i,
    () => 'There is a short grace period at the end. After it, a late fee is billed per started hour, plus the extra day. If you are running late, tell us before your return time so we can extend the rental properly.', true],
  ['fuel', /\b(fuel|gas|petrol|gasoline|full tank|fill (it )?up|refuel\w*|recharg\w*|charging|charge (it|the (electric )?(car|vehicle|battery))|(fill|top up|fill up) the (tank|car))\b/i,
    () => 'Return the car with the same fuel or charge as at pickup. With less, we bill the fuel at pump price plus a small service fee; an electric car is billed for the charge it is short.', true],
  ['additional_driver', /\b((additional|extra|second|another|other) drivers?|add(ing)? (my )?(wife|husband|spouse|partner|friend|brother|sister|dad|mom|father|mother)|who can drive|share the driving|(wife|husband|spouse|partner|friend|brother|sister|dad|mom) (can |could )?drive)\b/i,
    (f) => `Yes, you can add up to ${f.rules.max_additional_drivers ?? 4} additional drivers. Add each one in your booking request: they meet the same rules, are verified, and sign the agreement. Only you and the drivers on the booking may drive. The fee is a share of the daily rate per driver, shown in your offer.`, true],
  ['payment_method', /\b(how (do|can|should) i pay|pay(ment)? (method|option)s?|payment methods?|e-?transfer|interac|credit card|debit|visa|mastercard|amex|cash|apple pay|google pay|paypal|wire|do you (take|accept)|accept(ed)? (card|cards|cash))\b/i,
    (f) => (f.pay && !f.pay.card_on
      ? 'You pay by Interac e-Transfer after you approve your offer, and the e-Transfer details come with the offer. We do not take cards right now.'
      : 'You pay online after you approve your offer, by card or by Interac e-Transfer. Nothing is charged when you send a request.'), true],
  ['when_pay', /\b(when (do|will|am) (i|you) (pay|charge|charged)|charged (now|upfront|today|first)|pay (now|upfront|first|later|in advance)|upfront|pay at pickup)\b/i,
    () => 'Nothing is charged when you send a request. A team member sends an offer; you pay once you approve it. The deposit is paid shortly before pickup, never at request or booking.', true],
  ['discounts', /\b(discounts?|promo\w*|coupons?|deals?|cheaper|(better|lower|best) (price|rate|deal)|negotiat\w*|best price|any offers?|student|military|loyalty|referral|price match)\b/i,
    () => 'I cannot change prices in chat. A non-refundable booking is cheaper, and your offer shows the price for your dates before you pay. A salesperson reviews every request, so send one with your dates.', true],
  ['location', /\b(where (are|is) you|where('s| is) (the |your )?(office|location|pickup|pick up)|your (address|location)|located|which (city|area)|do you serve|service area)\b/i,
    (f) => `We serve ${f.site.service_area ?? f.site.city ?? 'Toronto'}. You can collect the car at the place in your offer, or we deliver to you, day or night.`, true],
  ['offer_status', /\b((no ?one|nobody) (has )?(contacted|called|replied|answered|emailed|texted|reached)|where('s| is) my (offer|request|booking|reservation)|(no|not (got|received|get)) (an )?(offer|reply|response|email)|(haven'?t|have not|has not|hasn'?t) (got|heard|received|had)|still waiting|status of my|how long (does|will|do|until|before) (it|you|the offer)?|when (will|do) (i|you) (get|reply|respond|send))\b/i,
    (f) => `We reply to requests ${f.site.reply ?? 'quickly'}. Look for the offer in your email, spam folder too, or open your account to see your request. If it is later than that, tap Talk to a person and a team member will check.`, true],
  ['what_to_bring', /\b(what (do|should|must) i (bring|need to bring)|what to bring|bring (with|to)|documents? (needed|required)|id (needed|required)|passport)\b/i,
    () => 'Your original driver\'s licence. Before pickup, each driver sends a photo of the licence, front and back, and a selfie holding it, and we verify them.', true],
  ['tracking', /\b(track(ed|ing|ers?)|do you track|spy|monitor(ed|ing)?)\b/i,
    () => 'Every car has a GPS tracker that records its location during the rental, and the car\'s owner can see its location too.', true],
  ['max_days', /\b(minimum (rental|days?|period)|how many days can|longest|maximum (days|rental)|how long can i (rent|keep))\b/i,
    (f) => `A booking can run up to ${f.rules.max_days ?? 30} days. A booking longer than a month gets a new agreement and a new invoice for each month.`, true],
  ['change_booking', /\b(change|modify|edit|reschedule|move|update)\b.{0,30}\b(my )?(booking|dates?|reservation|pickup|return|car)\b/i,
    () => 'Tell us the new dates or the car you want in this chat, or tap Talk to a person. A salesperson updates it and shows any price difference before you pay.', true],
  ['lost_key', /\b(lost (the |my )?(key|keys|fob)|lose (the |my )?(key|keys|fob)|locked (myself )?out|spare key|key fob)\b/i,
    () => 'Tell a team member right away: tap Talk to a person. A lost key or fob is billed at its replacement cost plus an admin fee.', true],
  ['cleaning', /\b(clean(ing|ed)?|wash(ed|ing)?|dirty|vacuum)\b/i,
    () => 'Return the car in a standard clean state. Anything beyond that is billed as a cleaning fee.', true],
  ['not_allowed', /\b(trailer|hitch|u-?haul|racing|race|track day|off[- ]?road|drift\w*|moving (house|furniture))\b/i,
    () => 'Towing, racing, track use and driving off maintained roads are not allowed in our cars.', true],
  ['turo', /\b(turo|getaround|re-?rent|rent (it|the car) out|sublet|car[- ]?sharing)\b/i,
    () => 'Re-renting the car or listing it on a car-sharing platform is not allowed. Rideshare and delivery driving are welcome.', true],
  ['list_my_car', /\b((list|rent out|put|add) (my|our) (own )?(car|vehicle)|become an owner|earn (money )?with my car|make money (with|from) my car|i (own|have) a car (and|that|i))\b/i,
    () => 'You can list your car with us: see the List your car page, and a team member walks you through it.', true],
  ['jobs', /\b(jobs?|hiring|careers?|work for (you|carmacars)|employment|apply for work)\b/i,
    () => 'We hire at times. See the Careers page for open roles and how to apply.', true],
  ['about_us', /\b(legit|real company|trust (you|carmacars)|reliable|how long (have you|you been)|who are you|are you (a )?(real|registered))\b/i,
    () => 'CarmaCars is a Toronto car rental company. Every renter is verified, every rental has a signed agreement, and the car\'s condition is photographed with you at both ends.', true]
];

/** The answer to a message about one or two of the topics above, or null. A message of 400 characters or less. */
export function policyReply(f: ChatFacts, text: string, also?: { topic: string; reply: string } | null): { topic: string; reply: string } | null {
  const t = text.trim();
  if (!t || t.length > 400) return null;
  const hits = POLICY_TOPICS.filter(([, re]) => re.test(t));
  if (!hits.length || hits.length > 2) return null;
  if (also) hits.push([also.topic, /./, () => also.reply]);
  const dated = /\b\d{4}-\d{2}-\d{2}\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b(today|tomorrow|tonight|next week)\b/i.test(t);
  const tail = hits.every((h) => h[3]) ? '' : ` ${dated ? 'Tell me which car you want and I will check those dates.' : 'Tell me your dates and I can check which cars are free.'}`;
  // REQ-1158: a short warm opener (the same one for the same words, so a test is stable)
  const open = hits.length === 1 ? OPENERS[[...t].reduce((n, c) => n + c.charCodeAt(0), 0) % OPENERS.length]! : '';
  return { topic: hits.map((h) => h[0]).join('+'), reply: `${open}${hits.map((h) => h[2](f)).join(' ')}${tail}` };
}
const OPENERS = ['Good question. ', 'Happy to help. ', 'Sure. ', ''];
