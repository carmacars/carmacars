import type { Inbox, Run, Step } from './model.ts';
import { CARD_ACK, OPCF_ACK } from '../../protection/model.ts';
import { LATE_LABEL, type LateReturn } from '../../handover/late-return.ts';
import { CHARGE_REASONS } from '../../money/charge-reasons.ts';
import { CLEAN_CHOICES, CLEAN_SHOTS } from '../../fee-evidence/model.ts';
import { OUTCOME_LABEL } from '../../sales-leads/model.ts';
import { COVERAGE } from '../../offers/model.ts';

// REQ-794 (Dec 6): the job as it really goes, both sides. A run goes back and forth between the renter's phone (the website
// and the renter portal) and the staff portal, so the person sees what the renter sees after each of their own steps. The
// codes and messages the real system sends pop up on the sample phone. One booking run per coverage type, then the work
// that follows a booking (a changed offer, an extension, a late return, a lead called through the site, a live chat), and
// Finance's money after the trip (tolls and tickets, extra km, fuel, cleaning and smoking). The wording comes from the real
// files named in `labels` and from the real constants imported above (the coverage promises, the charge reasons, the
// cleanliness choices, the late return choices, the lead outcomes), so a change there changes the run too.

const NAME = 'Sam Practice';
const BOOKING = 'CC-PRACTICE-3';
const CAR = '2023 Toyota Corolla';
const REASONS = CHARGE_REASONS.map(([, l]) => l as string);
const reason = (code: string) => REASONS.findIndex((l) => l === CHARGE_REASONS.find(([c]) => c === code)![1]);
const reasonWhy = (code: string, words: string): Record<number, string> =>
  Object.fromEntries(REASONS.map((_, n) => [n, words]).filter(([n]) => n !== reason(code)));
const text = (to: 'renter' | 'staff', body: string, code?: string): Inbox => ({ to, via: 'text', from: 'CarmaCars', body, ...(code ? { code } : {}) });
const email = (to: 'renter' | 'staff', subject: string, body: string): Inbox => ({ to, via: 'email', from: 'CarmaCars', subject, body });

// ---------------------------------------------------------------- one booking per coverage type
type Cover = 'opcf' | 'card' | 'plan';
const COVER_OPTIONS = ['Option 1: OPCF 27 on my own auto policy', 'Option 2: my credit card rental coverage', 'Option 3: buy the CarmaCars Protection Plan'];
/** the words of the request form that name each option (RequestWizard covText) */
const COVER_LABEL: Record<Cover, string> = { opcf: 'Option 1: OPCF 27 on my own auto policy', card: 'Option 2: my credit card rental coverage', plan: 'Protection Plan, priced in your offer' };
const COVER_ANSWER: Record<Cover, number> = { opcf: 0, card: 1, plan: 2 };
const COVER_SITUATION: Record<Cover, Array<[string, string]>> = {
  opcf: [['Car insurance', 'Sam owns a car insured in Ontario'], ['Their broker', 'Added OPCF 27 (cover for a car they rent) last year']],
  card: [['Car insurance', 'Sam does not own a car'], ['Credit card', 'A card from the list that includes rental car coverage, in Sam\'s name']],
  plan: [['Car insurance', 'Sam does not own a car'], ['Credit card', 'None, Sam pays by e-Transfer']]
};
const COVER_WHY: Record<Cover, Record<number, string>> = {
  opcf: { 1: 'Sam has a policy with OPCF 27: that is option 1. Card coverage needs a card on our list.', 2: 'Sam is already covered by their own policy with OPCF 27: no need to buy the Protection Plan.' },
  card: { 0: 'Sam has no car insurance, so there is no OPCF 27.', 2: 'Sam\'s card includes rental car coverage: they can use it. The Protection Plan is for renters without either.' },
  plan: { 0: 'Sam has no car insurance, so there is no OPCF 27.', 1: 'Sam has no credit card: card coverage counts only on the card that paid.' }
};
const PRICE = (plan: boolean) => ({
  kind: 'price' as const, heading: 'Price', totalLabel: 'Total due at booking',
  lines: [{ charge_type: 'rental_charge', description: 'Rental, 3 days', amount_cents: 20700 }, ...(plan ? [{ charge_type: 'coverage_sold', description: 'Protection Plan, 3 days', amount_cents: 8400 }] : [])],
  hst: plan ? 3783 : 2691, total: plan ? 32883 : 23391
});

function booking(cover: Cover): Run {
  const title = { opcf: 'A booking with OPCF 27', card: 'A booking with credit card coverage', plan: 'A booking with the Protection Plan' }[cover];
  const after: Step[] = cover === 'opcf' ? [
    { id: 'upload', side: 'renter', at: `/account/bookings/${BOOKING}`, heading: 'Your checklist: proof of coverage', say: 'As Sam: upload the two pages of the policy. The car is not handed over until they are approved.',
      widgets: [{ kind: 'info', heading: 'What Sam promised in the request', rows: [['Promise', OPCF_ACK]] },
        { kind: 'photos', id: 'proof', label: 'Upload the pages', shots: ['Pink slip (liability card)', 'OPCF 27 endorsement page'], hint: 'Upload both pages: the pink slip and the OPCF 27 page.' }],
      buttons: [{ label: 'Send', right: true, tone: 'primary' }] },
    { id: 'review', at: `/staff/bookings/${BOOKING}`, heading: 'Renter documents', say: 'Back in the portal: open the documents. Check the insurer, the policy number and that the policy is valid after the return date, then approve.',
      inbox: [text('staff', `New documents to review on ${BOOKING}.`)],
      widgets: [{ kind: 'info', heading: 'Coverage: OPCF 27', rows: [['Insurer', 'Sample Mutual Insurance'], ['Policy', 'SAMPLE-0001, valid to next May (after the return: fine)'], ['Page 1', 'Pink slip, Sam Practice'], ['Page 2', 'OPCF 27 endorsement page']] },
        { kind: 'choice', id: 'valid', label: 'Is the proof good?', options: ['Yes: both pages, Sam\'s name, valid after the return', 'No: reject it'], answer: 0, why: { 1: 'Both pages are there, in Sam\'s name, and the policy runs past the return. Reject only what is wrong, with the reason.' }, hint: 'Say whether the proof is good.' }],
      buttons: [{ label: 'Approve all', right: true, tone: 'primary' }, { label: 'Reject this one', why: 'Nothing is wrong with these pages. Reject only a page that is wrong, with the reason the renter will read.' }],
      result: 'In the real portal the coverage is now confirmed and Sam\'s checklist shows it.' }
  ] : cover === 'card' ? [
    { id: 'review', at: `/staff/bookings/${BOOKING}`, heading: 'Coverage review', say: 'Card coverage: check the card that paid is a credit card in Sam\'s name, and that Sam confirmed it covers this car for these days.',
      widgets: [{ kind: 'info', heading: 'Coverage: Option 2', rows: [['Card', 'A credit card in the renter\'s name (matches the renter)'], ['Sam confirmed', CARD_ACK], ['Car value', '$29,000, under the card\'s $65,000 limit'], ['Days', '3, the card allows up to 31']] },
        { kind: 'choice', id: 'ok', label: 'Is the card coverage good?', options: ['Yes: a credit card in Sam\'s name, the car and the days are within its limits', 'No: ask for the Protection Plan'], answer: 0, why: { 1: 'Everything checks out. Ask for another option only when the card is debit, in another name, or the car or the days are over its limits.' }, hint: 'Say whether the card coverage is good.' }],
      buttons: [{ label: 'Approve all', right: true, tone: 'primary' }, { label: 'Reject this one', why: 'Nothing is wrong. Reject only with a reason the renter can fix.' }],
      result: 'In the real portal the coverage is now confirmed. Never tell a renter they are covered: their card\'s issuer decides that.' }
  ] : [
    { id: 'review', at: `/staff/bookings/${BOOKING}`, heading: 'Renter documents', say: 'The Protection Plan is on the booking and waits to be confirmed active: it is part of Approve all, with the licence.',
      widgets: [{ kind: 'info', heading: 'Coverage: Option 3', rows: [['Plan', 'The Protection Plan is on the booking and waits to be confirmed active (included in Approve all).'], ['Licence', 'Sam Practice, valid, photo matches']] }],
      buttons: [{ label: 'Approve all', right: true, tone: 'primary' }, { label: 'Reject this one', why: 'Nothing is wrong. Reject only with a reason the renter can fix.' }],
      result: 'In the real portal the licence is approved and the plan confirmed active.' }
  ];
  return {
    code: `book_${cover}`, title, role: 'Customer service', real: 'the request form, the offer and the renter portal', renter: NAME, group: 'Bookings, both sides',
    blurb: `From the website to the confirmed booking, as ${NAME} and as you: the request, the code by text, your offer, the approval, the signature and the coverage check.`,
    paths: ['cs', 'sales_in_person', 'sales_remote'], guides: ['book-step-1', 'book-step-3', 'book-submit', 'offer-coverage', 'offer-send'],
    labels: [['features/booking/wizard-copy.ts', 'Continue to driver details'], ['features/booking/wizard-copy.ts', 'How will the car be covered?'], ['features/booking/wizard-copy.ts', COVER_LABEL[cover]],
      ['features/booking/wizard-copy.ts', 'Continue to add-ons'], ['features/booking/wizard-copy.ts', 'Send request'], ['features/phone-gate/PhoneGateDialog.tsx', 'Check your texts'],
      ['features/offers/OfferComposer.tsx', 'How damage is covered'], ['features/offers/OfferComposer.tsx', 'Send the offer'], ['features/portal/OfferActions.tsx', 'Approve and continue'],
      ['features/signing/EsignFlow.tsx', '6-digit code'], ['features/admin/doc-approve.ts', 'Approve all'], ['features/admin/DocumentReview.tsx', 'Reject this one']],
    steps: [
      { id: 'dates', side: 'renter', at: '/book', heading: 'Your dates', say: `You are ${NAME} on the website. Pick the ${CAR}, Friday 10:00 to Monday 10:00, then continue.`,
        widgets: [{ kind: 'dates', id: 'trip', from: 'Pickup', to: 'Return', hint: 'Set the pickup and a return after it.' }],
        buttons: [{ label: 'Continue to driver details', right: true, tone: 'primary' }] },
      { id: 'code', side: 'renter', at: '/book', heading: 'Check your texts', say: 'The site texts a 6-digit code to the mobile number. It just popped up on the phone: type it.',
        inbox: [text('renter', 'Your CarmaCars code is 482913. It works for 5 minutes.', '482913')],
        widgets: [{ kind: 'text', id: 'code', label: '6-digit code', type: 'number', expect: '482913', hint: 'Type the 6-digit code from the text on the phone: 482913.' }],
        buttons: [{ label: 'Thanks', right: true, tone: 'primary' }, { label: 'Skip the code', why: 'Practise the real path: type the code from the text.' }] },
      { id: 'cover', side: 'renter', at: '/book', heading: 'Licence and coverage', say: 'Choose how the car is covered, the way Sam really is.',
        widgets: [{ kind: 'info', heading: 'Sam', rows: COVER_SITUATION[cover] },
          { kind: 'choice', id: 'cover', label: 'How will the car be covered?', options: COVER_OPTIONS, answer: COVER_ANSWER[cover], why: COVER_WHY[cover], hint: 'Pick the option that fits Sam.' },
          ...(cover === 'card' ? [{ kind: 'check' as const, id: 'ack', label: CARD_ACK, hint: 'Tick the promise: the coverage counts only on the card that paid.' }]
            : cover === 'opcf' ? [{ kind: 'check' as const, id: 'ack', label: OPCF_ACK, hint: 'Tick the promise to upload the policy pages.' }] : [])],
        buttons: [{ label: 'Continue to add-ons', right: true, tone: 'primary' }] },
      { id: 'send', side: 'renter', at: '/book', heading: 'Check it and send', say: 'Read the request once more and send it. It is not a booking: the price is an estimate that may go up or down, and a salesperson sends an offer to accept.',
        widgets: [], buttons: [{ label: 'Send request', right: true, tone: 'primary' }], result: 'The request reaches the team. Nothing is paid yet.' },
      { id: 'offer', at: '/staff/offers/new', heading: 'How damage is covered', say: `Back to you. The request is in your queue. In the offer, check the coverage matches what ${NAME} chose, then send it.`,
        inbox: [text('staff', `New request ${BOOKING}: ${CAR}, Friday to Monday.`)],
        widgets: [{ kind: 'choice', id: 'cov', label: 'How damage is covered', options: COVERAGE.map(([, l]) => l), answer: COVER_ANSWER[cover],
          why: Object.fromEntries([0, 1, 2].filter((n) => n !== COVER_ANSWER[cover]).map((n) => [n, `${NAME} chose ${COVER_OPTIONS[COVER_ANSWER[cover]]!.replace(/:.*/, '')} in the request. Keep what they chose unless they ask to change it.`])), hint: 'Keep the coverage the renter chose.' },
          ...(cover === 'plan' ? [{ kind: 'info' as const, heading: 'The Protection Plan', rows: [['Priced', '$28.00 a day for this car and Sam\'s age'] as [string, string]] }] : [])],
        buttons: [{ label: 'Send the offer', right: true, tone: 'primary' }], result: `The offer goes to ${NAME} by text and email.` },
      { id: 'approve', side: 'renter', at: `/account/bookings/${BOOKING}/offer`, heading: `Your offer for the ${CAR}`, say: 'As Sam: the offer arrived. Read the price and approve it.',
        inbox: [email('renter', `Your offer for the ${CAR}`, `Review and approve your offer for ${BOOKING}. It is open for 24 hours.`)],
        widgets: [PRICE(cover === 'plan')],
        buttons: [{ label: 'Approve and continue', right: true, tone: 'primary' }, { label: 'Ask for a change', why: 'Sam is happy with this offer: approve it. (A changed offer is its own practice run.)' }, { label: 'Decline offer', why: 'Sam wants the car: approve it.' }] },
      { id: 'sign', side: 'renter', at: `/account/bookings/${BOOKING}/sign`, heading: 'Sign the rental agreement', say: 'To sign, the site sends a 6-digit code. Type the code from the text.',
        inbox: [text('renter', 'Your CarmaCars signing code is 615204.', '615204')],
        widgets: [{ kind: 'text', id: 'sign', label: '6-digit code', type: 'number', expect: '615204', hint: 'Type the signing code from the text: 615204.' }],
        buttons: [{ label: 'Confirm', right: true, tone: 'primary' }], result: 'Signed. Sam pays by e-Transfer, with the booking number in the message, as the page says.' },
      ...after
    ]
  };
}

// ---------------------------------------------------------------- the work after a booking
const LATE: LateReturn = {
  booking_id: 'practice', booking_number: BOOKING, back: true, minutes_late: 220, grace_minutes: 30, late: true, late_text: '3 h 40 min',
  daily_cents: 6900, hourly_cents: null, hst_bps: 1300,
  options: [{ key: 'extension', days: 1, amount_cents: 6900 }, { key: 'extra_days', days: 1, max_days: 3, unit_cents: 6900 }, { key: 'late_fee', amount_cents: 7500, extra_days: 0, set: true }, { key: 'custom' }, { key: 'waive' }],
  decision: null, locked: false, may: { decide: true, admin: false, waive: false, limit_cents: 10000 }
};

export const JOB_RUNS: Run[] = [
  booking('card'), booking('opcf'), booking('plan'),
  {
    code: 'edit_offer', title: 'Change an offer the renter asked about', role: 'Customer service', real: 'the offer page and the booking', renter: NAME, group: 'Bookings, both sides',
    blurb: 'The renter asks for a change on their offer. You edit and resend it, and they see what changed.',
    paths: ['cs', 'sales_in_person', 'sales_remote'], guides: [],
    labels: [['features/portal/OfferActions.tsx', 'Ask for a change'], ['features/portal/OfferActions.tsx', 'What should we change?'], ['features/booking-page/BookingPage.tsx', 'Edit the offer'],
      ['features/offers/OfferComposer.tsx', 'Send the offer'], ['app/account/bookings/[number]/offer/page.tsx', 'What changed from your']],
    steps: [
      { id: 'ask', side: 'renter', at: `/account/bookings/${BOOKING}/offer`, heading: `Your offer for the ${CAR}`, say: 'As Sam: the offer says return Sunday 10:00, but Sam needs the car until Monday 10:00. Ask for a change.',
        widgets: [{ kind: 'price', heading: 'Price', totalLabel: 'Total due at booking', lines: [{ charge_type: 'rental_charge', description: 'Rental, 2 days', amount_cents: 13800 }], hst: 1794, total: 15594 }], buttons: [{ label: 'Ask for a change', right: true, tone: 'primary' }, { label: 'Approve and continue', why: 'The dates are wrong for Sam: ask for the change first.' }, { label: 'Decline offer', why: 'Sam still wants the car, just longer: ask for a change.' }] },
      { id: 'note', side: 'renter', at: `/account/bookings/${BOOKING}/offer`, heading: 'What should we change?', say: 'Say what to change, in 10 words or so.',
        widgets: [{ kind: 'text', id: 'note', label: 'What should we change?', expect: 'Monday', hint: 'Say the new return: Monday 10:00.', multiline: true }],
        buttons: [{ label: 'Send request', right: true, tone: 'primary' }], result: 'Sent. The team gets a To do and sends a new offer.' },
      { id: 'open', at: `/staff/bookings/${BOOKING}`, heading: `Booking ${BOOKING}`, say: 'Back to you: Sam asked for a change. Open Edit the offer.',
        inbox: [text('staff', `${NAME} asked for a change on ${BOOKING}: "Return Monday 10:00 please".`)],
        widgets: [], buttons: [{ label: 'Edit the offer', right: true, tone: 'primary' }, { label: 'Cancel booking', why: 'Sam only wants longer dates: edit the offer.' }] },
      { id: 'edit', at: `/staff/bookings/${BOOKING}?tab=review`, heading: 'Review and send the offer', say: 'Set the new return, check the car is still available, and send. The price follows the new dates.',
        widgets: [{ kind: 'info', heading: 'The car', rows: [[CAR, 'Available until Wednesday']] },
          { kind: 'choice', id: 'ret', label: 'Return', options: ['Sunday 10:00', 'Monday 10:00', 'Monday 18:00'], answer: 1, why: { 0: 'That is the old return. Sam asked for Monday 10:00.', 2: 'Sam asked for Monday 10:00: an extra 8 hours starts another day and costs more.' }, hint: 'Set the return Sam asked for: Monday 10:00.' }],
        buttons: [{ label: 'Send the offer', right: true, tone: 'primary' }] },
      { id: 'see', side: 'renter', at: `/account/bookings/${BOOKING}/offer`, heading: 'What changed from your last offer', say: 'As Sam again: the new offer shows before and after. Approve it.',
        inbox: [email('renter', 'Your updated offer', `We changed your offer for ${BOOKING}. Review and approve it.`)],
        widgets: [{ kind: 'changes', heading: 'What changed from your last offer', rows: [['Return', 'Sunday 10:00', 'Monday 10:00'], ['Rental', '$138.00', '$207.00']] }],
        buttons: [{ label: 'Approve and continue', right: true, tone: 'primary' }], result: 'In the real portal Sam now signs and pays the new offer. The old one is closed.' }
    ]
  },
  {
    code: 'extension', title: 'An extension', role: 'Customer service', real: 'the renter portal and the booking', renter: NAME, group: 'Bookings, both sides',
    blurb: 'A renter on a trip asks for more time. They ask in their portal, you approve it, they pay.',
    paths: ['cs'], guides: [],
    labels: [['app/account/bookings/[number]/extend/page.tsx', 'Extend your rental'], ['app/account/bookings/[number]/extend/page.tsx', 'How much longer do you need?'], ['features/portal/SelfService.tsx', 'See the price'],
      ['features/portal/SelfService.tsx', 'Request extension'], ['features/booking-page/BookingPage.tsx', 'Approve and send the pay link'], ['features/booking-page/BookingPage.tsx', 'Extensions'],
      ['app/account/bookings/[number]/extend/page.tsx', 'Pay for your extension by e-Transfer or direct deposit']],
    steps: [
      { id: 'ask', side: 'renter', at: `/account/bookings/${BOOKING}/extend`, heading: 'How much longer do you need?', say: 'As Sam, on the trip: the return is Monday 10:00 and Sam needs one more day. Pick the new return and see the price.',
        widgets: [{ kind: 'choice', id: 'when', label: 'New return', options: ['Monday 10:00 (no change)', 'Tuesday 10:00', 'Sunday 10:00'], answer: 1, why: { 0: 'That is the current return. Sam needs a day more.', 2: 'That is earlier. An extension makes the trip longer.' }, hint: 'Choose Tuesday 10:00.' }],
        buttons: [{ label: 'See the price', right: true, tone: 'primary' }] },
      { id: 'request', side: 'renter', at: `/account/bookings/${BOOKING}/extend`, heading: 'Extend your rental', say: 'One more day at the same rate. Send the request.',
        widgets: [{ kind: 'price', heading: 'Your extension', lines: [{ charge_type: 'extension', description: 'Extension, 1 day', amount_cents: 6900 }], hst: 897, total: 7797, totalLabel: 'Total' }],
        buttons: [{ label: 'Request extension', right: true, tone: 'primary' }], result: 'Sent. Most requests are approved at once and paid on the same page. This one waits: "Our team is looking at it now."' },
      { id: 'decide', at: `/staff/bookings/${BOOKING}`, heading: 'Extensions', say: 'Back to you. Check the car is available for the extra day, then approve.',
        inbox: [text('staff', `${NAME} asked to extend ${BOOKING} to Tuesday 10:00.`)],
        widgets: [{ kind: 'info', heading: 'The car', rows: [[CAR, 'Next booking Thursday: available on Tuesday']] }],
        buttons: [{ label: 'Approve and send the pay link', right: true, tone: 'primary' }, { label: 'Decline', why: 'The car is available and Sam asked in time: approve it. Decline only when the car is booked or the renter may not extend.' }] },
      { id: 'pay', side: 'renter', at: `/account/bookings/${BOOKING}/extend`, heading: 'Pay for your extension by e-Transfer or direct deposit', say: 'As Sam: the extension is approved. The page shows how to pay; Sam puts the booking number in the e-Transfer message.',
        inbox: [text('renter', `Your extension of ${BOOKING} to Tuesday 10:00 is approved. Pay for it in your booking.`)],
        widgets: [{ kind: 'text', id: 'msg', label: 'e-Transfer message', expect: BOOKING, hint: `Put the booking number in the message: ${BOOKING}.` }],
        buttons: [{ label: 'Done', right: true, tone: 'primary' }], result: 'In the real portal the return moves to Tuesday once the payment is recorded.' }
    ]
  },
  {
    code: 'late_return', title: 'A late return', role: 'Staff', real: 'the return screen and the booking', renter: NAME, group: 'After the trip',
    blurb: 'The car comes back late. Nothing is charged for a late return until someone chooses how. Choose it, and see what the renter gets.',
    paths: ['cs', 'finance', 'field', 'fleet'], guides: [],
    labels: [['features/handover/LateReturnChoice.tsx', 'How is the late return charged?'], ['features/handover/late-return.ts', LATE_LABEL.extension]],
    steps: [
      { id: 'late', side: 'renter', at: `/account/bookings/${BOOKING}`, heading: 'Your return time has passed', say: 'As Sam: the return was 10:00 and it is 13:40. The site texts Sam a late notice.',
        inbox: [text('renter', `Your return of ${BOOKING} was due at 10:00. Please bring the car back now or call us.`)],
        widgets: [{ kind: 'info', heading: 'Sam', rows: [['Back at', '13:40, 3 h 40 min late'], ['Asked for more time?', 'No']] }], buttons: [] },
      { id: 'choose', at: `/staff/bookings/${BOOKING}`, heading: 'Late return', say: 'Back to you. Your manager says: this renter did not ask for more time, so charge it as an extension. Choose that and read what it costs.',
        widgets: [{ kind: 'late', id: 'late', late: LATE, answer: 'extension', hint: `Choose ${LATE_LABEL.extension}.` }],
        buttons: [{ label: 'Save the choice', right: true, tone: 'primary' }], result: 'In the real portal the charge goes on the return statement and the renter gets a message that says so.' },
      { id: 'see', side: 'renter', at: `/account/bookings/${BOOKING}`, heading: 'Your return statement', say: 'As Sam: the statement shows the late return as one more day.',
        inbox: [email('renter', 'Your return statement', `The car came back 3 h 40 min late, charged as a one-day extension on ${BOOKING}.`)],
        widgets: [{ kind: 'price', heading: 'Return statement', lines: [{ charge_type: 'late_return', description: 'Late return, charged as an extension (1 day)', amount_cents: 6900 }], hst: 897, total: 7797, totalLabel: 'Total' }],
        buttons: [], result: 'Done. The amount is taken from the deposit, or asked from Sam if the deposit does not cover it.' }
    ]
  },
  {
    code: 'lead_call', title: 'Claim a lead and call through the site', role: 'Staff', real: 'Leads and the site phone', renter: NAME, group: 'Leads and chats',
    blurb: 'A new lead: claim it, call through the site (they see the CarmaCars number), then record the outcome.',
    paths: ['cs', 'sales_in_person', 'sales_remote', 'growth'], guides: [],
    labels: [['features/sales-leads/LeadActions.tsx', 'Claim'], ['features/sales-leads/LeadActions.tsx', 'Mark handled'], ['features/sales-leads/LeadActions.tsx', 'Outcome'],
      ['features/phone/VoiceDock.tsx', 'Calling from the CarmaCars number...'], ['features/phone/VoiceDock.tsx', 'They see the CarmaCars number.'], ['features/phone/VoiceDock.tsx', 'End call']],
    steps: [
      { id: 'claim', at: '/staff/sales-leads', heading: 'Leads', say: 'A new lead from the website, not claimed. Claim it so nobody else calls at the same time.',
        widgets: [{ kind: 'info', heading: 'New lead', rows: [['Name', NAME], ['Asked', `Is the ${CAR} available this weekend?`], ['Came in', '10 minutes ago, not claimed']] }],
        buttons: [{ label: 'Claim', right: true, tone: 'primary' }, { label: 'Mark handled', why: 'Nobody has talked to Sam yet. Claim it and call first.' }] },
      { id: 'call', at: '/staff/sales-leads', heading: 'Call', say: 'Press Call. The call goes through the site: Sam sees the CarmaCars number, never yours.',
        widgets: [{ kind: 'info', heading: 'The phone', rows: [['Calling', 'Calling from the CarmaCars number...'], ['Note', 'They see the CarmaCars number.']] }],
        buttons: [{ label: 'Call', right: true, tone: 'primary' }, { label: 'Text', why: 'Calls first, texts after: call the lead.' }] },
      { id: 'answer', side: 'renter', at: '/', heading: 'Incoming call', say: 'As Sam: the phone rings. It shows CarmaCars. Answer it.',
        inbox: [{ to: 'renter', via: 'call', from: 'CarmaCars', body: 'Incoming call' }],
        widgets: [], buttons: [{ label: 'Answer', right: true, tone: 'primary' }, { label: 'Decline', why: 'Answer, to hear the call from the renter\'s side.' }] },
      { id: 'talk', at: '/staff/sales-leads', heading: 'On the call', say: 'Back to you, on the call. Sam wants the car Friday to Monday and has no insurance. Say what you do next, then end the call.',
        widgets: [{ kind: 'choice', id: 'next', label: 'What next?', options: ['Send an offer with the Protection Plan', 'Tell Sam to send a request on the website and hang up', 'Give Sam your own mobile number'], answer: 0,
          why: { 1: 'You have Sam on the phone: send the offer yourself, now.', 2: 'Never give a customer a personal number. Every call and text goes through the CarmaCars number.' }, hint: 'Choose the next step.' }],
        buttons: [{ label: 'End call', right: true, tone: 'primary' }] },
      { id: 'outcome', at: '/staff/sales-leads', heading: 'Outcome', say: 'Record the outcome and a short note for the next person.',
        widgets: [{ kind: 'choice', id: 'out', label: 'Outcome', options: Object.values(OUTCOME_LABEL), answer: 0, why: { 1: 'No call was booked: you talked now.', 2: 'Sam did not apply for anything.', 3: 'Won is when Sam books. The offer is not approved yet.', 4: 'Sam wants the car: not lost.' }, hint: 'Choose Contacted.' },
          { kind: 'text', id: 'note', label: 'Note', forbid: 'contact', expect: 'offer', hint: 'Write a short note that says the offer was sent. No phone numbers or emails.', multiline: true }],
        buttons: [{ label: 'Save', right: true, tone: 'primary' }], result: 'In the real portal the lead shows Contacted with your note, and your offer is linked to it.' }
    ]
  },
  {
    code: 'chat_reply', title: 'Answer a live chat', role: 'Customer service', real: 'the website chat and Live chat', renter: NAME, group: 'Leads and chats',
    blurb: 'A visitor asks something the assistant cannot answer. Take over, reply, and see it arrive on their side.',
    paths: ['cs'], guides: [],
    labels: [['features/live/ChatInbox.tsx', 'Needs a reply'], ['features/live/ChatInbox.tsx', 'Take over'], ['features/live/ChatInbox.tsx', 'Write a reply'], ['features/live/ChatInbox.tsx', 'Hand back to the assistant']],
    steps: [
      { id: 'ask', side: 'renter', at: '/cars', heading: 'Chat with us', say: 'As Sam, on the website chat: ask whether you can pick up at the airport.',
        widgets: [{ kind: 'text', id: 'q', label: 'Message', expect: 'airport', hint: 'Ask about picking up at the airport.' }], buttons: [{ label: 'Send', right: true, tone: 'primary' }] },
      { id: 'take', at: '/staff/visitors?view=chat', heading: 'Needs a reply', say: 'Back to you: the chat is in Needs a reply. Take over from the assistant.',
        inbox: [text('staff', 'A chat needs a reply.')],
        widgets: [{ kind: 'info', heading: 'The chat', rows: [['Visitor', 'Can I pick up at the airport?'], ['Assistant', 'I will ask the team.']] }],
        buttons: [{ label: 'Take over', right: true, tone: 'primary' }, { label: 'Close', why: 'Sam is waiting for an answer: take over and reply.' }] },
      { id: 'reply', at: '/staff/visitors?view=chat', heading: 'Write a reply', say: 'Reply: yes, we deliver to the airport for a fee, priced in the offer. Never put a phone number or an email address in a chat.',
        widgets: [{ kind: 'text', id: 'a', label: 'Write a reply', forbid: 'contact', expect: 'airport', hint: 'Answer about the airport. No phone number or email address.', multiline: true }],
        buttons: [{ label: 'Send', right: true, tone: 'primary' }] },
      { id: 'see', side: 'renter', at: '/cars', heading: 'Chat with us', say: 'As Sam: the answer arrives in the chat, from a person.', widgets: [{ kind: 'info', heading: 'CarmaCars', rows: [['Reply', 'Your reply shows here, signed by the team']] }],
        buttons: [], result: 'In the real portal the chat stays yours until you hand it back to the assistant or close it.' }
    ]
  },
  {
    code: 'tolls_tickets', title: 'Tolls and tickets', role: 'Finance', real: '/staff/tolls', renter: NAME, group: 'Money after the trip',
    blurb: 'A parking ticket arrives for a car on a rental. Read it in, match it to the booking and charge the renter.',
    paths: ['finance'], guides: [],
    labels: [['app/staff/tolls/page.tsx', 'Tolls and tickets'], ['app/staff/tolls/page.tsx', 'Read a notice'], ['app/staff/tolls/page.tsx', 'Matched, not charged'], ['app/staff/tolls/page.tsx', 'Dispute'],
      ['features/tolls/TollReview.tsx', 'Notice number'], ['features/tolls/TollReview.tsx', 'Amount ($)'], ['features/tolls/TollReview.tsx', 'I checked these against the statement'], ['features/tolls/TollReview.tsx', 'Confirm and import']],
    steps: [
      { id: 'open', at: '/staff/tolls', heading: 'Tolls and tickets', say: 'A parking ticket came in the mail for the Corolla. Read it in.',
        widgets: [], buttons: [{ label: 'Read a notice', right: true, tone: 'primary' }, { label: 'Dispute', why: 'Dispute is for a notice that is wrong. Read this one in first.' }] },
      { id: 'read', at: '/staff/tolls/read', heading: 'Read a notice', say: 'Type what the notice says: its number and the amount.',
        widgets: [{ kind: 'info', heading: 'The ticket', rows: [['Issuer', 'City parking (sample)'], ['Notice number', 'PT-55021'], ['When', 'Saturday 14:12'], ['Amount', '$45.00'], ['Car', CAR]] },
          { kind: 'text', id: 'no', label: 'Notice number', expect: 'PT-55021', hint: 'Type the notice number: PT-55021.' }, { kind: 'text', id: 'amt', label: 'Amount ($)', expect: '45', hint: 'Type the amount: 45.00.' },
          { kind: 'check', id: 'checked', label: 'I checked these against the statement', hint: 'Tick it once you compared what you typed with the notice.' }],
        buttons: [{ label: 'Confirm and import', right: true, tone: 'primary' }] },
      { id: 'charge', at: '/staff/tolls?bucket=matched_not_charged', heading: 'Matched, not charged', say: `The ticket matched ${BOOKING}: Sam had the car on Saturday. Charge it to the renter.`,
        widgets: [{ kind: 'info', heading: 'Matched', rows: [['PT-55021', `$45.00, matched to ${BOOKING}`]] }],
        buttons: [{ label: 'Charge 1 matched', right: true, tone: 'primary' }, { label: 'Match again', why: 'The match is right: Sam had the car at that time. Charge it.' }] },
      { id: 'see', side: 'renter', at: `/account/bookings/${BOOKING}`, heading: 'A ticket from your rental', say: 'As Sam: the charge arrives with the notice attached.',
        inbox: [email('renter', 'A parking ticket from your rental', `A $45.00 parking ticket from Saturday 14:12 was charged to ${BOOKING}. The notice is attached.`)],
        widgets: [{ kind: 'price', heading: 'Charge', lines: [{ charge_type: 'tickets', description: 'Tickets/fines: parking, Saturday 14:12', amount_cents: 4500 }], hst: 0, total: 4500, totalLabel: 'Total' }],
        buttons: [], result: 'Done. In the real portal it is taken from the deposit, or asked from Sam if the deposit is already back.' }
    ]
  },
  {
    code: 'return_fees', title: 'Extra km, fuel, cleaning and smoking', role: 'Finance', real: 'the booking\'s Money tab', renter: NAME, group: 'Money after the trip',
    blurb: 'The car came back over its km, low on fuel and smelling of smoke. Charge each with its reason and its evidence.',
    paths: ['finance'], guides: ['pay-collect'],
    labels: [['features/money/BookingMoney.tsx', 'Charge the renter'], ['features/money/BookingMoney.tsx', 'Amount ($)'], ['features/fee-evidence/model.ts', 'Smoking evidence'], ['features/fee-evidence/model.ts', 'the $300 smoking fee']],
    steps: [
      { id: 'km', at: `/staff/bookings/${BOOKING}?tab=money`, heading: 'Charge the renter', say: 'The return readings are in. 300 km were included. Charge the extra km at the booking\'s rate.',
        widgets: [{ kind: 'info', heading: 'Readings', rows: [['Pickup', '48,213 km'], ['Return', '48,702 km (489 km driven)'], ['Included', '300 km, then $0.25 per km'], ['Extra', '189 km × $0.25 = $47.25']] },
          { kind: 'choice', id: 'r1', label: 'Reason', options: REASONS, answer: reason('mileage'), why: reasonWhy('mileage', 'This charge is for the extra km: choose Mileage overage.'), hint: 'Choose Mileage overage.' },
          { kind: 'text', id: 'a1', label: 'Amount ($)', expect: '47.25', hint: 'Type 47.25.' }],
        buttons: [{ label: 'Charge', right: true, tone: 'primary' }] },
      { id: 'fuel', at: `/staff/bookings/${BOOKING}?tab=money`, heading: 'Charge the renter', say: 'Fuel went from 3/4 to 1/4. The refuel on the statement draft is $68.40. Charge it.',
        widgets: [{ kind: 'choice', id: 'r2', label: 'Reason', options: REASONS, answer: reason('fuel'), why: reasonWhy('fuel', 'This charge is for the missing fuel: choose Fuel.'), hint: 'Choose Fuel.' },
          { kind: 'text', id: 'a2', label: 'Amount ($)', expect: '68.40', hint: 'Type 68.40.' }],
        buttons: [{ label: 'Charge', right: true, tone: 'primary' }] },
      { id: 'smoke', at: `/staff/bookings/${BOOKING}?tab=money`, heading: 'Cleanliness evidence', say: 'The field report says smoking. A smoking fee needs at least 3 evidence photos and a written description. Check them before you charge.',
        widgets: [{ kind: 'choice', id: 'clean', label: 'Cleanliness at the return', options: CLEAN_CHOICES.map(([, l]) => l), answer: CLEAN_CHOICES.findIndex(([k]) => k === 'smoking'),
          why: Object.fromEntries(CLEAN_CHOICES.map(([k], n) => [n, k]).filter(([, k]) => k !== 'smoking').map(([n]) => [n, 'The report shows ash and smoke: Smoking evidence.'])), hint: 'Choose Smoking evidence.' },
          { kind: 'photos', id: 'ev', label: 'Evidence photos', shots: CLEAN_SHOTS.slice(0, 3).map((s) => s.label), hint: 'Open each of the 3 evidence photos.' },
          { kind: 'text', id: 'desc', label: 'What was found (the renter sees it)', expect: 'smok', hint: 'Describe what was found, in a sentence: ash and a smoke smell, for example.', multiline: true },
          { kind: 'choice', id: 'r3', label: 'Reason', options: REASONS, answer: reason('smoking'), why: reasonWhy('smoking', 'This charge is for smoking in the car: choose Smoking.'), hint: 'Choose Smoking.' },
          { kind: 'text', id: 'a3', label: 'Amount ($)', expect: '300', hint: 'Type 300.00: the smoking fee.' }],
        buttons: [{ label: 'Charge', right: true, tone: 'primary' }] },
      { id: 'see', side: 'renter', at: `/account/bookings/${BOOKING}`, heading: 'Your return statement', say: 'As Sam: each charge shows its reason. The evidence is attached.',
        inbox: [email('renter', 'Your return statement', `Charges after your trip on ${BOOKING}: extra km, fuel and the smoking fee, with photos.`)],
        widgets: [{ kind: 'price', heading: 'Return statement', lines: [{ charge_type: 'mileage', description: 'Mileage overage: 189 km', amount_cents: 4725 }, { charge_type: 'fuel', description: 'Fuel: 3/4 to 1/4', amount_cents: 6840 }, { charge_type: 'smoking', description: 'Smoking', amount_cents: 30000 }], hst: 5403, total: 46968, totalLabel: 'Total' }],
        buttons: [], result: 'Done. In the real portal the total is taken from the deposit first, and any rest is asked from Sam.' }
    ]
  }
];
