// REQ-211: "I want to be the first Google result every single time somebody complains about Turo." A static family of
// plain, factual pages for people who search Turo problems. Pure, relative imports only (the unit test runs in Node).
//
// Rules for every line here:
//  - Nothing about Turo or any person that a public source does not say. A claim about Turo cites its page (SOURCES) and
//    says what the page says, with its date where the page has one. No claim about how often anything goes wrong.
//  - Nothing about CarmaCars that its own pages do not say (/requirements, /how-it-works, /cancellation-policy). Every
//    amount, percentage, hour and day is a {{token}} filled by the page (lib/site fill); the copy types no number.
//  - Sources were opened Dec 4 2026. Turo changes its policies: each page says to check the linked page for today's rule.

export const TURO_HUB = '/turo-problems';
export const TURO_HUB_TITLE = 'Turo problems: what the rules say and what to do';
export const GUIDES_HUB = '/guides';

export interface Source { label: string; url: string }
export interface Section { heading: string; paras: string[] }
export interface Faq { question: string; answer: string }
export interface TuroPage { slug: string; h1: string; title: string; description: string; lead: string; rows: Array<[string, string]>; sections: Section[]; faq: Faq[]; sources: Source[] }

/** Public pages the copy relies on (opened Dec 4 2026). */
export const SOURCES = {
  cancellation: { label: 'Turo: cancellation policy', url: 'https://turo.com/us/en/policies/cancellation' },
  damageResponsibility: { label: 'Turo help: financial responsibility for vehicle damage (guests)', url: 'https://help.turo.com/guest-charges-for-damage-claims-BkPzrVgN9' },
  damageProcess: { label: 'Turo help: what to expect during the Turo damage claim process (guests)', url: 'https://help.turo.com/en_us/what-to-expect-during-the-turo-damage-claim-process-us-guests-HJhZBElNc' },
  hostCancel: { label: 'Turo help: trips canceled by hosts', url: 'https://help.turo.com/en_us/trips-canceled-by-hosts-B1wU44x4c' },
  hostPolicy2017: { label: 'Turo blog: new cancellation policy for Turo hosts (August 2017)', url: 'https://turo.com/blog/news/new-cancellation-policy-for-turo-hosts/' },
  insurance: { label: 'Turo help: understanding insurance and your physical damage contract', url: 'https://help.turo.com/understanding-insurance-and-your-physical-damage-contract-or-us-guests-BkXlH4xN9' },
  hostDamage: { label: 'Turo help: how to report damage (hosts)', url: 'https://help.turo.com/en_us/how-to-report-damage-hosts-Bk7aIWhHi' },
  p2pCanada: { label: 'CTV News Atlantic: peer-to-peer car sharing turns a corner', url: 'https://atlantic.ctvnews.ca/peer-to-peer-car-sharing-turns-a-corner-but-are-you-ready-to-rent-out-your-car-1.6505943' },
  toronto: { label: 'Moving2Canada: options for car sharing in Toronto', url: 'https://moving2canada.com/options-for-carsharing-in-toronto' },
  ridealike: { label: 'Venture Lab: RideAlike', url: 'https://venturelab.ca/portfolio/ridealike' }
} as const satisfies Record<string, Source>;

const CHECK = 'Turo changes its rules. Read the linked Turo page for the rule that applies to your trip today.';
const OURS = 'About {{brand}}: the rules below come from our own pages, /requirements, /how-it-works and /cancellation-policy.';

const guest: TuroPage = {
  slug: 'guest-problems', h1: 'Turo guest problems: what to do when a trip goes wrong',
  title: 'Turo guest problems and what to do about them',
  description: 'A trip on Turo went wrong? What Turo’s own help pages say about cancellations, host cancellations and damage, and how to keep your records.',
  lead: 'Most Turo problems come down to three things: a cancelled or changed trip, a charge after the trip, or a car that was not as described. Here is what Turo’s published rules say about each, and the steps that protect you.',
  rows: [['Cancelled by the host', 'Turo says you can rebook a similar car with the funds from the cancelled trip'], ['A charge after the trip', 'Turo says you are responsible for eligible damage during a trip'], ['First step', 'Keep photos, messages and receipts from the trip'], ['Rules change', 'Check Turo’s page for your trip']],
  sections: [
    { heading: 'Before you pick up the car', paras: ['Take photos of every side of the car, the inside, the fuel or charge level and the odometer, with the time showing. Save the booking messages. If the car is not as described, say so in the app before you drive, not after.'] },
    { heading: 'If the host cancels', paras: ['Turo’s help page for trips cancelled by hosts says you can quickly rebook a similar car with the funds from the cancelled trip. Read the page for the refund details.', CHECK] },
    { heading: 'If you are charged after the trip', paras: ['Turo’s help page on guest financial responsibility says you are responsible for any eligible damage that occurs during a trip. Turo also publishes a page on what to expect during a damage claim. Read both, then answer any claim in writing with your photos.', 'Our page on damage and insurance claim disputes lists the records to keep.'] },
    { heading: 'If you want a different kind of rental', paras: ['A local rental company sets one set of rules for every car, so you read one policy and deal with one company. See how {{brand}} compares on our renting from a local company page.'] }
  ],
  faq: [
    { question: 'What can I do if my Turo host cancels my trip?', answer: 'Turo’s help page for trips cancelled by hosts says you can rebook a similar car with the funds from the cancelled trip. Read that page for the refund details that apply to you.' },
    { question: 'Am I responsible for damage on a Turo trip?', answer: 'Turo’s help page says you are responsible for any eligible damage that occurs during a trip. What counts as eligible, and what your protection plan covers, are set out on Turo’s pages.' },
    { question: 'What records should I keep from a rental?', answer: 'Photos of every side, the inside, the fuel or charge level and the odometer at pickup and at return, with the time showing, plus all messages and receipts.' }
  ],
  sources: [SOURCES.hostCancel, SOURCES.damageResponsibility, SOURCES.damageProcess]
};

const host: TuroPage = {
  slug: 'host-problems', h1: 'Turo host problems: cancellations, damage and what to keep',
  title: 'Turo host problems: cancellations and damage claims',
  description: 'Hosting a car on Turo? What Turo’s help pages say about host cancellations and reporting damage, and the records that help a claim.',
  lead: 'Hosts most often ask about two things: what happens when they cancel, and how to report damage to their car. This page repeats what Turo’s own pages say and links to them.',
  rows: [['Host cancellations', 'Turo has published host cancellation rules; the 2017 post says hosts must not ask a guest to cancel'], ['Reporting damage', 'Turo has a help page for hosts on how to report damage'], ['Keep', 'Dated photos before and after every trip'], ['Rules change', 'Check Turo’s page for today’s rule']],
  sections: [
    { heading: 'Cancelling a trip as a host', paras: ['Turo’s August 2017 post on its host cancellation policy says hosts pay a fee taken from their next payout, and tells hosts never to ask a guest to cancel the trip for them: the host cancels. That post is old. Turo’s current host rules are on its help pages, so check them before you cancel.', CHECK] },
    { heading: 'Reporting damage', paras: ['Turo has a help page for hosts called how to report damage. Report soon after the trip ends and attach photos taken before and after the trip, with the date and time showing.'] },
    { heading: 'Keep your own records', paras: ['Whatever platform you use, keep your own dated photos, the trip messages and any repair estimates. They settle most disputes.'] },
    { heading: 'Managing a car on more than one site', paras: ['{{brand}} also runs Turo listings and trips for car owners for a management fee. Ask us how it works on the owner pages.'] }
  ],
  faq: [
    { question: 'Can a Turo host ask the guest to cancel?', answer: 'Turo’s 2017 host cancellation post says hosts must notify the guest and cancel the trip themselves, and never ask the guest to cancel for them. Check Turo’s current help pages, because the policy may have changed.' },
    { question: 'How does a Turo host report damage?', answer: 'Turo’s help page for hosts on how to report damage explains the steps. Photos taken before and after the trip help.' }
  ],
  sources: [SOURCES.hostPolicy2017, SOURCES.hostDamage, SOURCES.hostCancel]
};

const cancel: TuroPage = {
  slug: 'cancellation-and-fees', h1: 'Turo cancellation and fees: what the policy says',
  title: 'Turo cancellation policy and fees explained',
  description: 'The Turo guest cancellation policy in plain words, from Turo’s own page, next to the cancellation policy of a local Toronto rental company.',
  lead: 'Turo’s policy page says guests may cancel free of charge up to 24 hours before the trip starts. After that, a partial refund applies. Here is the policy as Turo publishes it, and ours beside it.',
  rows: [['Turo, free cancellation', 'Up to 24 hours before the trip starts, as Turo’s policy page says'], ['Turo, later cancellation', 'A partial refund: trip price and trip fee, minus an average day or part of one'], ['Turo, no-show', 'A partial refund; the no-show window in Canada is two hours after the scheduled start'], ['{{brand}}', '{{c2}} back at {{cEarly}} hours or more before pickup, {{c3}} from {{cLate}} to {{cEarly}} hours, none inside {{cLate}} hours']],
  sections: [
    { heading: 'What Turo’s policy page says', paras: ['Guests may cancel free of charge up to 24 hours before the scheduled trip start time. A trip booked within 24 hours of the start can be cancelled free within one hour of booking.', 'Outside the free period the guest gets a partial refund. For trips over two days it is the trip price and trip fee minus the average cost of one day; for trips of two days or less, minus half the average cost of one day. The protection plan, extras, security deposit and young driver fee are refunded in full, and half of any delivery fee.', 'For a no-show, the page gives a window of two hours after the scheduled start in the US, Canada or the UK. Early returns get no refund unless a shorter trip was requested and approved. Non-refundable trips cancelled after the 24-hour grace period get no refund.', CHECK] },
    { heading: 'What our policy says', paras: [OURS, 'Refunds: {{c1}} within {{cGrace}} hours of booking if pickup is {{cEarly}} or more hours away, {{c2}} at {{cEarly}} hours or more before pickup, {{c3}} from {{cLate}} to {{cEarly}} hours, and none inside {{cLate}} hours. A non-refundable booking takes {{nonRef}} off the rental charge and has no refund. If {{brand}} cancels, you get all of it back. Refunds go to your original card within {{refundDays}}.', 'The deposit is a hold on your card, placed {{depWhen}}, and it is released when you cancel. Our policy does not limit your rights under the Ontario Consumer Protection Act.'] }
  ],
  faq: [
    { question: 'How late can I cancel a Turo trip for free?', answer: 'Turo’s policy page says guests may cancel free of charge up to 24 hours before the scheduled trip start. Special rules apply to trips booked within 24 hours of the start and to non-refundable trips. Read the policy page for your trip.' },
    { question: 'Does Turo refund the deposit and protection plan on a late cancellation?', answer: 'Turo’s policy page says the protection plan, extras, security deposit and young driver fee are refunded in full on a partial-refund cancellation, and half of any delivery fee.' },
    { question: 'What is the {{brand}} cancellation policy?', answer: '{{c2}} back at {{cEarly}} hours or more before pickup, {{c3}} from {{cLate}} to {{cEarly}} hours, and none inside {{cLate}} hours. Refunds reach your card within {{refundDays}}. Our cancellation policy page has the full rules.' }
  ],
  sources: [SOURCES.cancellation]
};

const damage: TuroPage = {
  slug: 'damage-and-insurance-claims', h1: 'Turo damage and insurance claim disputes: records and steps',
  title: 'Turo damage claim and insurance disputes: what to do',
  description: 'Charged for damage after a Turo trip? What Turo’s help pages say, the records that matter, and how a local rental company handles damage.',
  lead: 'Turo’s help page says a guest is responsible for any eligible damage that occurs during a trip. If you disagree with a charge, the records you kept at pickup and return decide the outcome. We are a rental company, not a law firm: this is general information.',
  rows: [['Turo says', 'Guests are responsible for eligible damage during a trip'], ['Turo process', 'Turo publishes a page on what to expect during a damage claim'], ['Your best evidence', 'Dated photos at pickup and return, and the trip messages'], ['Insurance', 'Ask your own insurer and read Turo’s insurance page before you travel']],
  sections: [
    { heading: 'What Turo publishes', paras: ['Turo’s guest help page on financial responsibility says you are responsible for any eligible damage that occurs during a trip. A second Turo page describes what to expect during a damage claim, and a third explains insurance and your physical damage contract. Read all three for the steps and the dates that apply to you.', CHECK] },
    { heading: 'Records that help in a dispute', paras: ['Photos of every side, the roof, the wheels, the inside and the dashboard at pickup and at return, with the time showing. Messages with the host. The fuel or charge level and the odometer. Any repair estimate you are shown. Answer any claim in writing and attach these.'] },
    { heading: 'Your own insurance', paras: ['Whether your own policy or your credit card covers a rental depends on the policy. Ask your broker or card issuer before you travel, and keep their answer in writing. We do not give legal or insurance advice.'] },
    { heading: 'How {{brand}} handles damage coverage', paras: [OURS, 'You are responsible for damage to the car, so one of these must be in place before pickup: the OPCF 27 endorsement on your own active auto policy, rental coverage through a qualifying credit card paid with that card, or the {{brand}} Protection Plan bought with your booking. The deposit is a hold on your card of {{depTiers}} depending on the car, and it is not a cap on what you owe.'] }
  ],
  faq: [
    { question: 'Can I dispute a Turo damage charge?', answer: 'Turo’s help pages describe its damage claim process. Reply in writing, attach your dated photos from pickup and return, and read Turo’s page on what to expect during a claim. For legal advice, speak to a lawyer.' },
    { question: 'Who is responsible for damage on a Turo trip?', answer: 'Turo’s help page says the guest is responsible for any eligible damage that occurs during a trip. Your protection plan and your own insurance may change what you pay. Read Turo’s pages for the details.' },
    { question: 'What coverage do I need to rent from {{brand}}?', answer: 'One of three before pickup: OPCF 27 on your own active auto policy, rental coverage through a qualifying credit card paid with that card, or the {{brand}} Protection Plan. Our requirements page has the full list.' }
  ],
  sources: [SOURCES.damageResponsibility, SOURCES.damageProcess, SOURCES.insurance]
};

const alts: TuroPage = {
  slug: 'alternatives-toronto', h1: 'Turo alternatives in Toronto',
  title: 'Turo alternatives in Toronto: where else to rent a car',
  description: 'Looking for a Turo alternative in Toronto? The kinds of rental there are, the questions to ask before you book, and a local company that delivers.',
  lead: 'If a Turo trip did not work out, you have other choices in Toronto: another peer-to-peer site, a car share by the hour, a big rental counter, or a local rental company. {{brand}} is a local one that delivers across {{deliveryArea}} to drivers {{minAge}} and older.',
  rows: [['Peer-to-peer sites', 'Turo and RideAlike both list cars owned by individuals in Toronto'], ['Car share by the hour', 'Zipcar and Enterprise CarShare are named in a Toronto car sharing guide'], ['Local rental company', '{{brand}}: one company, one set of rules, delivery across {{deliveryArea}}'], ['Compare', 'Cancellation, deposit, damage coverage, minimum age, who answers']],
  sections: [
    { heading: 'The kinds of rental in Toronto', paras: ['A guide to Toronto car sharing names Zipcar and Enterprise CarShare, and calls Turo the peer-to-peer provider. RideAlike describes itself as a peer-to-peer platform operating in Toronto. We have not compared their rules and do not say how any of them performs: read each company’s own terms.', 'A local rental company such as {{brand}} owns or manages its cars and sets one policy for all of them.'] },
    { heading: 'Questions to ask before you book anywhere', paras: ['How late can I cancel for free? How much is held on my card, and when is it released? What do I owe if the car is damaged, and what coverage is in place? What is the minimum age? Who do I call if the car breaks down at night?'] },
    { heading: 'What {{brand}} says about itself', paras: [OURS, 'Minimum age {{minAge}}. Deposit holds of {{depTiers}} by car, released within {{releaseDays}} after return. Cancellation: {{c2}} back at {{cEarly}} hours or more before pickup. Delivery across {{deliveryArea}}.'] }
  ],
  faq: [
    { question: 'What are the alternatives to Turo in Toronto?', answer: 'Another peer-to-peer site such as RideAlike, a car share such as Zipcar or Enterprise CarShare, a rental counter, or a local rental company such as {{brand}}. Compare cancellation, deposit, damage coverage and minimum age. People looking for a Turo alternative also search for it as Luup or RideAlike; we have not compared their rules.' },
    { question: 'Does {{brand}} deliver in Toronto?', answer: 'Yes: delivery across {{deliveryArea}}. Our how it works page has the steps.' }
  ],
  sources: [SOURCES.toronto, SOURCES.ridealike, SOURCES.p2pCanada]
};

const local: TuroPage = {
  slug: 'rent-from-a-local-company', h1: 'Rent from a local company instead of a peer-to-peer host',
  title: 'Renting from a local Toronto company instead of Turo',
  description: 'How renting from one local company differs from renting from an individual host: one policy, one deposit rule, one phone line. Our own terms, in numbers.',
  lead: 'On a peer-to-peer site you rent from an individual host under the site’s rules. With a local company you rent from the company under its own rules. Neither is right for everyone. These are ours.',
  rows: [['Who you rent from', 'The company, under one written policy'], ['Minimum age', '{{minAge}} or older at pickup'], ['Deposit', 'A hold of {{depTiers}} by car, released within {{releaseDays}} after return'], ['Cancellation', '{{c2}} back at {{cEarly}} hours or more before pickup'], ['Refunds', 'To your original card within {{refundDays}}']],
  sections: [
    { heading: 'What stays the same on every car', paras: [OURS, 'You need a valid Ontario G2 or G licence for the whole rental, or another licence we review before we confirm your booking. Third-party liability and basic roadside assistance are included. Damage to the car is your responsibility, so you bring OPCF 27, a qualifying credit card, or buy the Protection Plan.'] },
    { heading: 'How it works', paras: ['Pick a car, book online, and we deliver it or you collect it. Our how it works page lists the steps, and our requirements page lists what you need.'] },
    { heading: 'Where we are not the best fit', paras: ['If you want one specific model that we do not have, a peer-to-peer site may list it. Ask us first: we can look for the car you want.'] }
  ],
  faq: [
    { question: 'Is renting from a company different from renting on Turo?', answer: 'On a peer-to-peer site you rent from an individual host under the platform’s rules. With {{brand}} you rent from the company, and one policy covers every car. Read both sets of terms before you decide.' },
    { question: 'How old do I need to be to rent from {{brand}}?', answer: '{{minAge}} or older at pickup, on every car.' }
  ],
  sources: []
};

export const TURO_PAGES: ReadonlyArray<TuroPage> = [guest, host, cancel, damage, alts, local];

export const turoPath = (slug: string) => `${TURO_HUB}/${slug}`;
export const findTuroPage = (slug: string) => TURO_PAGES.find((p) => p.slug === slug) ?? null;

/** Every address of the family, for the pages sitemap file (static: no database read can fail it). */
export const TURO_PATHS: string[] = [TURO_HUB, ...TURO_PAGES.map((p) => turoPath(p.slug))];

/** Entries for the site's fact list (the parent wires them into features/seo/facts.ts). */
export const TURO_FACT_ENTRIES: ReadonlyArray<{ name: string; path: string; note: string }> = [
  { name: 'Turo problems', path: TURO_HUB, note: 'Factual guide for people who have a problem with a Turo trip: what the published rules say and what to do, with sources' },
  ...TURO_PAGES.map((p) => ({ name: p.title, path: turoPath(p.slug), note: p.lead }))
];

export const HUB_LEAD = 'Had a problem with a Turo trip? These pages say what Turo’s own help pages publish, link to the source, and show what to keep and who to ask. We are a car rental company in Toronto and say so.';
export const HUB_ROWS: Array<[string, string]> = [['Who this is for', 'Turo guests and hosts with a problem'], ['What it says', 'Only what Turo and news sources publish, with links'], ['Rules change', 'Read the linked Turo page for today’s rule'], ['Who we are', '{{brand}}, a local car rental company']];
export const HUB_FAQ: Faq[] = [
  { question: 'Is this page from Turo?', answer: 'No. {{brand}} is a separate car rental company. We repeat what Turo’s public help pages say and link to each one. We cannot change a Turo charge or decision.' },
  { question: 'Who should I contact about a Turo problem?', answer: 'Use the help and messaging in your Turo account first, and keep your photos and messages. For legal advice, speak to a lawyer.' }
];

/** The tokens the copy may use; the page fills them with lib/site (the test checks nothing else appears). */
export const TURO_TOKENS = ['brand', 'c1', 'c2', 'c3', 'cGrace', 'cEarly', 'cLate', 'nonRef', 'refundDays', 'depWhen', 'depTiers', 'releaseDays', 'minAge', 'deliveryArea'] as const;

/** Every text of the family, for checks. */
export function allTuroText(): string {
  return [TURO_HUB_TITLE, HUB_LEAD, ...HUB_ROWS.flat(), ...HUB_FAQ.flatMap((f) => [f.question, f.answer]),
    ...TURO_PAGES.flatMap((p) => [p.h1, p.title, p.description, p.lead, ...p.rows.flat(), ...p.sections.flatMap((s) => [s.heading, ...s.paras]), ...p.faq.flatMap((f) => [f.question, f.answer])])].join('\n');
}
