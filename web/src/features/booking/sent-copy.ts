// The words of the request sent page (/book/sent/[number]), once for the website and the app (REQ-844). No imports:
// the app reads this file as it is. `t` holds the site's {{tokens}} already filled (reply, offerHours, verifyHours, depLead).
export type SentTokens = { brand: string; reply: string; offerHours: string; verifyHours: string; depLead: string; /** "at 8 am on pickup day" */ depWhen: string };
export const SENT = {
  requestNumber: 'Your request number', enquiryNumber: 'Your enquiry number',
  title: (first: string) => `Request sent${first ? `, ${first}` : ''}.`,
  enquiryTitle: (first: string) => `Enquiry sent${first ? `, ${first}` : ''}.`,
  lead: (t: SentTokens) => `A person at ${t.brand} is checking it now.`, // REQ-1000: the request notice below says it is not a booking, once
  enquiryMatch: 'The car you chose is an example of the cars we rent. We have a similar car for your dates; we’ll confirm it within 2 hours. Nothing is booked or charged.',
  enquiryLead: (t: SentTokens) => `The car you chose is an example of the cars we rent. A person at ${t.brand} is finding a similar real car for your dates. Nothing is booked or charged.`,
  instantNo: 'Sent as a request', instantNoBody: 'This car could not be booked instantly just now, so your booking came to us as a request. Nothing is charged: we reply with a pay link or an offer, by email and text.',
  /** REQ-985 (owner Dec 11): a request becomes a real offer when the profile is complete; a verified profile books instantly */
  turnOffer: 'Turn your request into an instant booking', turnOfferBody: ' Complete your profile and verify your ID. The moment it is complete, your request becomes an instant booking by itself if the car can be booked instantly, is still free and has the same price: we send you the offer to approve, sign and pay. Your profile page shows exactly what is missing.',
  turnOfferLink: 'See what is missing',
  licence: 'Optional: upload your driver’s licence now',
  licenceBody: 'You can send the request without it. If you send it now, we check it with your request and you can accept the offer at once: the front and back of your licence and a selfie holding it. It is needed before you can accept the offer. A licence already on file from an earlier rental counts while it is valid.',
  licenceButton: 'Upload your licence', licenceNote: 'Not signed in on this device? Open the link in the email we just sent you: it signs you in and brings you here.',
  next: 'What happens next',
  replyLine: (t: SentTokens) => ` ${t.reply}, day or night.`,
  offerLine: (t: SentTokens) => `The offer stays open for ${t.offerHours} hours and does not hold the car.`,
  takenLine: ' If someone else pays for the same car and dates first, we tell you and offer another car or other dates.',
  coverage: 'You send your coverage proof', coverageBody: (t: SentTokens) => `Your licence is already with your request. The proof of coverage, at least ${t.verifyHours} hours before pickup.`,
  coverageOption: { '1': ' For option 1, add the policy page or insurer letter that shows OPCF 27.', '2': ' For option 2, add your card’s benefits certificate, and pay with that card.', '3': ' For option 3, we send the Protection Plan’s terms and activate it once it is paid.' } as Record<string, string>,
  pickupDay: 'Pickup day', pickupDayBody: (t: SentTokens) => `We take the deposit ${t.depWhen}. Bring your original licence and, if you paid by card, that card. We walk around the car with you and hand over the keys.`,
  /** the second step's text follows "By email" and the address */
  enquirySteps: (t: SentTokens, match: boolean) => [
    [match ? 'We confirm the similar car' : 'We find a similar real car', `The same kind of car at a similar price, free for your dates. ${t.reply}, day or night.`, t.brand],
    ['You get the car and its price', ' or by phone, with every fee and HST. If you like it, we send the offer to approve.', t.brand],
    ['You decide', 'Nothing is booked until you approve, sign and pay. If it is not right, tell us and we look again.', 'You']
  ] as Array<[string, string, string]>,
  you: 'You', both: 'Both', byEmail: ' By email',
  asked: 'What you asked for', withUs: 'Your request is with us', withUsBody: 'The details are in the email we send you. Keep your request number for any question.',
  rows: { car: 'Car', pickup: 'Pickup', ret: 'Return', length: 'Length', total: 'Estimated total', deposit: (when: string) => `Deposit, ${when}`, delivered: ', delivered',
    totalNote: ' with HST. An estimate that may go up or down. Not charged.' },
  change: 'Need to change something?', questions: 'Questions?',
  emailWith: (what: 'request' | 'enquiry') => ` with your ${what} number`, orCall: ', or call ',
  back: 'Back to the fleet', how: 'How it works'
} as const;
