// REQ-1095: questions the live chat used to hand to a person ("A team member will help you with that") that the site
// already answers in plain words: rideshare and delivery work, licences from other provinces and countries, young drivers,
// returns outside office hours, withdrawing a request, driving outside Ontario, one-way returns, tolls and tickets,
// winter tires and baby seats, kilometres. One topic table in plain code, no model, the same words as the public pages
// (site-pages/copy.ts) and no amount that the database did not give (every reply still passes checkReply). Pure.
import { FOREIGN_LICENCE } from '../site-pages/copy.ts';
import { plain } from './words.ts';
import type { ChatFacts, FleetCar } from './agent.ts';
import { debitFeeWords } from '../../lib/pay-words.ts';

/** What the message is about (rules.ts readAsk): the cars named and the length of the rental. */
export interface About { cars: FleetCar[]; days?: number; text?: string }
type Topic = [name: string, re: RegExp, say: (f: ChatFacts, about?: About) => string, noTail?: boolean];

/** The licences we take, from the live settings: "a full Ontario licence (G)", or "an Ontario G or G2 licence" when a G2 is accepted. */
export const licenceWords = (l?: string[]) => { const all = l?.length ? l : ['G']; return all.includes('G2') ? `an Ontario ${all.join(' or ')} licence` : `a full Ontario licence (${all.join(', ')})`; };

/** The kilometres a day the cars really include (each car's own number), and what is over. */
export function kmWords(f: ChatFacts, about?: About): string {
  const over = 'Kilometres over that are billed per km: the rate is set per car and shown in your quote.';
  const of = (cs: FleetCar[]) => cs.filter((c) => c.km_per_day);
  const named = of(about?.cars ?? []);
  if (named.length) {
    const ks = [...new Set(named.map((c) => c.km_per_day!))].sort((a, b) => a - b), n = about?.days;
    const what = named.length === 1 ? `The ${named[0]!.name} includes` : `The ${named.length} we have of that model include`;
    return `${what} ${ks.length > 1 ? `${ks[0]} to ${ks[ks.length - 1]}` : ks[0]} km a day${n && n > 1 && ks.length === 1 ? `, so ${ks[0]! * n} km for your ${n} days` : ''}. ${over}`;
  }
  const all = of(f.fleet.filter((c) => c.taking_requests !== false)).map((c) => c.km_per_day!);
  if (!all.length) return 'Each car includes a number of kilometres a day, shown on its page. Extra kilometres are billed per km, set per car, and shown in your quote.';
  const lo = Math.min(...all), hi = Math.max(...all);
  return `Every car includes ${lo === hi ? lo : `${lo} to ${hi}`} km a day${lo === hi ? '' : ', shown on its page'}. It is not unlimited. ${over}`;
}

/** The answer for the age and the car a visitor named: "I'm 19, can I rent the Mustang?". */
function ageWords(f: ChatFacts, about?: About): string {
  const min = f.rules.min_age ?? 18, all = f.rules.standard_min_age ?? 21;
  const age = Number(about?.text?.match(/\b(1[0-9]|2[0-4])\b(?! ?(min|hour|hr|day|km|people|am|pm|th|st|nd|rd))/)?.[1]);
  if (!age || age >= all) return '';
  if (age < min) return `You need to be at least ${min} to rent. `;
  const car = about?.cars.length === 1 ? about.cars[0]! : undefined;
  return car ? (car.young_18_20 ? `Yes, the ${car.name} takes drivers ${min} to ${all - 1}. ` : `The ${car.name} is for drivers ${all} or older. `) : '';
}
/** Automatic or manual, from the cars themselves. */
function gearWords(f: ChatFacts): string {
  const cars = f.fleet.filter((c) => c.taking_requests !== false), auto = cars.filter((c) => /auto/i.test(c.transmission ?? '')).length;
  if (cars.length && auto === cars.length) return 'All our cars are automatic.';
  return `${auto > cars.length / 2 ? 'Most of our cars are automatic. ' : ''}Each car's page says if it is automatic or manual. Tell me the car and a team member confirms it in your offer.`;
}

const CITY = 'montreal|quebec|ottawa|kingston|london|hamilton|niagara(?: falls)?|windsor|barrie|kitchener|waterloo|guelph|sudbury|vancouver|calgary|edmonton|new york|nyc|buffalo|detroit|mississauga|brampton|markham|oshawa|oakville|burlington|vaughan|scarborough|pearson|the airport';

const hours = (min?: number) => (min && min >= 60 ? `${Math.round(min / 60)} hour${Math.round(min / 60) === 1 ? '' : 's'}` : 'a short');

export const POLICY_TOPICS: Topic[] = [
  ['rideshare', /\b(uber|lyft|rideshare|ride[- ]share|doordash|door dash|skip the dishes|skipthedishes|instacart|delivery (driver|driving|work|job)|gig (work|driv\w+))\b/i,
    () => 'Welcome. Rideshare and delivery driving are allowed under the rental agreement. Tell us in your booking request; once booked, your booking page makes the documents the platforms ask for (Uber, Lyft, DoorDash, Uber Eats, Instacart and others). Check each platform\'s own vehicle rules too.'],
  ['licence_elsewhere', /\b(foreign|international|abroad|overseas|tourist|visitor|visiting|out of province|outside (of )?(ontario|canada)|licen[cs]e (from|in) (the )?[a-z ]{3,}|(french|spanish|italian|australian|irish|mexican|brazilian|nigerian|chinese|japanese|korean|dubai|uae|egyptian|lebanese|turkish|ukrainian|foreign) (driv\w+ )?(licen[cs]e|citizen)|(us|u\.s\.|usa|american|german|uk|british|european|quebec|alberta|calgary|bc|british columbia|manitoba|saskatchewan|nova scotia|new brunswick|indian|pakistani|iraqi) (driver'?s? )?licen[cs]e|(flying|coming|travel\w*|arriving) (in|into|to) (toronto|ontario|canada)|from the (us|states|united states)|german|nummer|international driving permit|idp)\b/i,
    () => FOREIGN_LICENCE],
  ['young_licence', /\b(g2|g1|n1|learner|new driver|(i'?m|i am|im|age) (1[5-9]|20|21|22|23|24)\b(?!\s*(min|minute|hour|hr|day|km|mile|k\b|%))|\b(1[5-9]|20) ?(yo|y\/o|years? old)|under (18|21|25)|(she|he)('?s| is) (1\d|20))\b/i,
    (f, about) => `${ageWords(f, about)}We rent to drivers ${f.rules.standard_min_age ?? 21} or older with ${licenceWords(f.rules.licences)}. Drivers 18 to 20 can rent only the cars marked so, with a young driver fee; under 18 cannot rent.${f.rules.licences?.includes('G2') ? '' : ' Other licence classes, like a G2, are reviewed by our staff: send a booking request and tell us your licence and age.'} A way to pay in your name is needed too.`],
  ['after_hours', /\b(office (is )?closed|after hours|after[- ]hours|late at night|midnight|overnight|weekend return|return (it |the car |the vehicle )?(late|early|at night)|drop (it )?off (late|early|at night)|pick ?up (late|early|at night)|what time (can|do) (i|we) (pick|return|drop))\b|\b(pick ?up|return|drop ?off|collect)\b[^.?!]{0,25}\b(\d{1,2}(:\d{2})? ?(am|pm|a\.m\.|p\.m\.)|midnight|\d{1,2}:\d{2})/i,
    (f) => `Pickup and return work any time, day or night, with at least ${hours(f.rules.notice_minutes)} notice. Put your time in the booking request and we confirm it in your offer.`],
  ['withdraw_request', /\b(cancel|withdraw|undo)\b.*\b(request|booking request)\b|\b(request|booking request)\b.*\b(cancel|withdraw)\b/i,
    () => 'A booking request takes no payment, and you can withdraw it at any time: sign in, open your request in your account and choose Withdraw. Then you can send a new one. Once an offer is paid, cancelling follows the refund times on our Cancellation page.'],
  ['ontario_only', /\b(drive (it |the car )?(to|in|into|outside)|take (it |the car )?(to|out of)|road ?trip|(to|into) (quebec|montreal|ottawa|new york|nyc|buffalo|michigan|detroit|usa|the us|the states|united states|vancouver|calgary)|cross(ing)? the border|border)\b/i,
    () => 'The car stays in Ontario unless we agree in writing first. Tell us your trip in the booking request and we answer before you pay.'],
  ['one_way', new RegExp(`\\b(one[- ]way|drop(ping)?( it| the car)? off (in|at|somewhere|elsewhere) (a|an|another|some|${CITY})|drop(ping)? it (in|at) (${CITY})|different (city|location|place|address)|return(ing)? (it |the car |the vehicle )?(in|at|to|from) (another|a different|some|${CITY})|(another|other) city)\\b`, 'i'),
    () => 'Return the car to the place we agreed, with all the keys: a car left anywhere else has not been returned. If you need a different return place, say so in the booking request and a salesperson tells you the price before you pay.'],
  ['return_how', /\b(how (do|can|should|would|to|does) (i |we |you )?(the )?(return|give|bring|drop)\w*( it| the car| the vehicle| off| back)*|how does (the )?return(ing)?( process)? work|where (do|can|should) (i|we) (return|drop|bring|leave)|what happens (at|when i) return|leave the (car|keys))\b/i,
    () => 'Bring the car to the return place in your booking, on time, with the same fuel or charge and all the keys. We check it with you there and compare it with the pickup photos. Or ask for pickup at the end in your request and we collect it from your address, for a fee shown in your offer.', true],
  ['tolls', /\b(407|tolls?|toll road|speeding (ticket|fine)|parking (ticket|fine)|tickets?|fines)\b/i,
    () => 'Tolls, tickets and fines are yours to pay, including Highway 407 ETR. We send you the notice when one arrives, with an admin fee on each one.'],
  ['seasonal_extras', /\b(winter tires?|snow tires?|child seats?|baby seats?|car seats?|boosters?( seats?)?|infant seats?)\b/i,
    () => 'Winter tires and baby seats are available on request. Ask for them in your booking request and the price is in your offer, before you pay.'],
  ['kilometres', /\b(unlimited|mileage|kilomet(re|er)s?|kms?|miles)\b/i, kmWords],
  // REQ-1316: asked in real chats
  ['upload_help', /\b(upload\w*|(licen[cs]e|id|selfie) (photo|picture|pic|scan)|verification (is |keeps |was )?(fail|not|stuck|won)\w*|(can'?t|cannot|won'?t) (verify|submit))\b/i,
    () => 'Try the photo again from your phone\'s own browser, on a steady connection, as a normal photo (JPEG or PNG) with the whole card in view. If it still stops, tap Talk to a person and a team member will check it with you.', true],
  ['no_credit_card', /\b((no|don'?t have (a|any)?|do not have (a|any)?|dont have (a|any)?|without (a|any)?|instead of (a|the|my)?) ?(credit ?card|cc)|(only|just) (have )?(a )?debit)\b/i,
    (f) => (f.pay && !f.pay.card_on ? 'You do not need a credit card: the rental and the deposit are paid by Interac e-Transfer, from an account in your name.'
      : debitFeeWords(`Yes, you can use a debit card in your own name: the deposit is higher than with a credit card and a fee is added, both shown before you pay. Or pay the rental by Interac e-Transfer. The deposit can be paid by e-Transfer too${(f.pay?.offline_multiplier ?? 1) > 1 ? `, and it is then ${Number(f.pay!.offline_multiplier)} times the amount on the car\'s page` : ''}. It comes back within ${f.pay?.release_days ?? f.rules.deposit_release_days ?? 7} business days after the return when nothing is owed.`, f.pay?.debit_fee !== false)), true],
  ['gearbox', /\b(automatic|manual|stick shift|transmission)\b/i, gearWords, true],
  ['hold_car', /\b(hold|save|keep) (it|the car|a car|this car|that car|one)( for me)?\b(?! (a bit |a little )?longer)/i,
    () => 'A request or an offer does not hold the car. It is yours once you accept the offer, sign and pay, so send your request soon. If someone else pays first for the same dates, we offer you another car or other dates.', true],
  ['included', /\b(what('?s| is| does)?( the)?( price)? includ\w*|includ\w* in the (price|rate)|extra (fees|charges|costs)|hidden (fees|charges|costs)|any fees)\b/i,
    () => 'The price for your dates has the rental, the kilometres of the car and HST. Delivery, extra drivers, a young driver fee and the Protection Plan are added only when they apply. Your offer lists each one before you pay.', true],
  ['hst', /\b((hst|tax|taxes|gst) (is |are )?(includ\w*|extra|on top)|(plus|with|before|includ\w*) (the )?(hst|tax|taxes)|(is|are) (the )?(hst|tax|taxes) includ\w*)\b/i,
    () => 'The daily price on a car\'s page is before HST. The total I give you for your dates has HST in it.', true],
  ['features', /\b(car ?play|android auto|bluetooth|heated seats?|sun ?roof|back ?up camera|aux|leather)\b/i,
    () => 'The features of each car, like Apple CarPlay or Bluetooth, are on its page. Need one for sure? Say so in your booking request and we confirm it in your offer.', true],
  ['condition', /\b(is|are) (the|your|this) (car|cars|vehicle|vehicles) (in )?(clean|good|new|safe|reliable|nice)|\bgood condition\b/i,
    () => 'We go through the car with you at pickup: photos of every side and a condition report you both sign, and the same again when you bring it back.', true],
  ['assistant', /\b(are (you|u) (a |an )?(bot|robot|ai|human|real person|machine|computer)|is this (a |an )?(bot|robot|ai|human|real person)|am i (talking|chatting) (to|with) (a |an )?(bot|robot|ai|machine)|chat ?gpt)\b/i,
    () => 'I am the CarmaCars assistant, a computer. I can price a car, check which are free and start a booking request. Tap Talk to a person any time and a team member takes over.', true],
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
  ['additional_driver', /\b((additional|extra|second|another|other) drivers?|add(ing)? (my )?(wife|husband|spouse|partner|friend|brother|sister|dad|mom|father|mother)|who can drive|share the driving|(wife|husband|spouse|partner|friend|girlfriend|boyfriend|gf|bf|brother|sister|dad|mom|son|daughter|cousin|parents?) (can |could |also |to )*(drive|share))\b/i,
    (f) => `Yes, you can add up to ${f.rules.max_additional_drivers ?? 4} additional drivers. Add each one in your booking request: they meet the same rules, are verified, and sign the agreement. Only you and the drivers on the booking may drive. The fee is a share of the daily rate per driver, shown in your offer.`, true],
  ['payment_method', /\b(how (do|can|should) i pay|pay(ment)? (method|option)s?|payment methods?|e-?transfer|interac|credit card|debit|visa|mastercard|amex|cash|apple pay|google pay|paypal|wire|do you (take|accept)(?! (a |an |my )?(g1|g2|g licen|licen|intern|foreign|driver))|accept(ed)? (card|cards|cash))\b/i,
    (f) => (f.pay && !f.pay.card_on
      ? 'You pay by Interac e-Transfer after you approve your offer, and the e-Transfer details come with the offer. We do not take cards right now.'
      : 'You pay online after you approve your offer, by credit card, debit card or Interac e-Transfer. Nothing is charged when you send a request.'), true],
  ['when_pay', /\b(when (do|will|am) (i|you) (pay|charge|charged)|charged (now|upfront|today|first)|pay (now|upfront|first|later|in advance)|upfront|pay at pickup)\b/i,
    () => 'Nothing is charged when you send a request. A team member sends an offer; you pay once you approve it. The deposit is paid shortly before pickup, never at request or booking.', true],
  ['discounts', /\b(discounts?|promo\w*|coupons?|deals?|(any|do it|make it|for) cheaper|last price|best (you|u) can do|lower (it|the price)|(can|could|will) (you|u) (do|take|accept) (it for )?\$?\d{2,4}\b(?! ?(people|days?|km))|i'?ll (give|pay)( you)? \$?\d+|(better|lower|best) (price|rate|deal)|too (high|expensive|pricey|much)|expensive|pricey|negotiat\w*|best price|any offers?|student|military|loyalty|referral|price match)\b/i,
    () => 'I cannot change prices in chat. A non-refundable booking is cheaper, and your offer shows the price for your dates before you pay. A salesperson reviews every request, so send one with your dates.', true],
  ['location', /\b(where (are|r) (you|u)|where (you|u) at|where('s| is) (the |your )?(office|location|pickup|pick up)|your (address|location)|(specific|exact) (pick ?up )?(location|address)|pick ?up address|located|how (do|can) i get (to you|there)|by (ttc|transit|subway|bus)|directions|which (city|area)|do you serve|service area)\b/i,
    (f) => `We serve ${f.site.service_area ?? f.site.city ?? 'Toronto'}. You can collect the car at the place in your offer, or we deliver to you, day or night.`, true],
  ['offer_status', /\b((no ?one|nobody) (has |have |is |ever )?(contact|call|repl|answer|email|text|reach|respond)\w*|where('s| is) my (offer|request|booking|reservation)|(no|not (got|received|get)) (an )?(offer|reply|response|email)|(haven'?t|have not|has not|hasn'?t) (got|heard|received|had)|still waiting|status of my|how long (does|will|do|until|before) (it|you|the offer)?|when (will|do) (i|you) (get|reply|respond|send))\b/i,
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
  ['cleaning', /\b(cleaning|clean (it|the (car|vehicle))|wash(ed|ing)?|dirty|vacuum)\b/i,
    () => 'Return the car in a standard clean state. Anything beyond that is billed as a cleaning fee.', true],
  ['not_allowed', /\b(trailer|hitch|u-?haul|racing|race|track day|off[- ]?road|drift\w*)\b/i,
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

/** The topics a message is about, in plain words (words.ts), each question once: "no credit card" is not also "how do I pay". */
function topicsIn(text: string): Topic[] {
  const p = plain(text);
  let hits = POLICY_TOPICS.filter(([, re]) => re.test(text) || re.test(p));
  const has = (n: string) => hits.some((h) => h[0] === n);
  const drop = (...n: string[]) => { hits = hits.filter((h) => !n.includes(h[0])); };
  if (has('no_credit_card')) drop('payment_method');
  if (has('one_way')) drop('return_how', 'ontario_only', 'after_hours');
  if (has('upload_help')) drop('what_to_bring');
  if (has('assistant')) drop('about_us');
  return hits;
}
/** REQ-1316: the answers to the other questions of a message that asks a price on dates ("... and can I bring my dog?"). Its pickup time and its dates are no question. */
export function policyExtra(f: ChatFacts, text: string): string | null {
  const hits = topicsIn(text).filter((h) => !['after_hours', 'change_booking', 'kilometres', 'max_days', 'offer_status', 'discounts'].includes(h[0]));
  return hits.length && hits.length <= 2 ? hits.map((h) => h[2](f)).join(' ') : null;
}
/** The answer to a message about one or two of the topics above, or null. A message of 400 characters or less. */
export function policyReply(f: ChatFacts, text: string, also?: { topic: string; reply: string } | null, about?: About): { topic: string; reply: string } | null {
  const t = text.trim();
  if (!t || t.length > 400) return null;
  const hits = topicsIn(t);
  if (!hits.length || hits.length > 2) return null;
  if (also && !hits.some((h) => ['no_credit_card', 'young_licence', 'licence_elsewhere', 'one_way', 'return_how', 'upload_help'].includes(h[0]))) hits.push([also.topic, /./, () => also.reply]);
  const dated = /\b\d{4}-\d{2}-\d{2}\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b(today|tomorrow|tonight|next week)\b/i.test(t);
  const tail = hits.every((h) => h[3]) ? '' : ` ${dated ? 'Tell me which car you want and I will check those dates.' : 'Tell me your dates and I can check which cars are free.'}`;
  // REQ-1158: a short warm opener (the same one for the same words, so a test is stable)
  const open = hits.length === 1 ? OPENERS[[...t].reduce((n, c) => n + c.charCodeAt(0), 0) % OPENERS.length]! : '';
  return { topic: hits.map((h) => h[0]).join('+'), reply: `${open}${hits.map((h) => h[2](f, { cars: [], ...about, text: t })).join(' ')}${tail}` };
}
const OPENERS = ['Good question. ', 'Happy to help. ', 'Sure. ', ''];
