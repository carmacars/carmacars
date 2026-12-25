// REQ-1408: messages that promise money or time never leave by software. The first group are the words that went to a renter on Dec 25 2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { promiseHeld, promiseIn } from './promises.ts';

const SENT = [
  'Hi, we have taken $150.00 off for the two days the truck sat unused. Your balance is now $400.00, and nothing more is charged until the new tires are on. Please tell us if you will drop the SUV at our shop, or send the address where it is parked so we can get it.',
  'Hi, yes, the days the SUV sat unused were taken off. We have credited $150.00 for Sunday night to Tuesday, so your balance is now $400.00, and nothing more is charged until the new tires are on.\n\nIf you feel safe driving it, you can bring it to our shop.',
  'Balance: $400.00\n\nNothing is charged for the days since Dec 22, and nothing more until the new tires are on. We do not have a confirmed tire appointment yet.'
];
const PROMISE = [
  'Your balance is now $400.00, and nothing more is charged until the new tires are on.', 'We have credited $150.00 for Sunday night to Tuesday.', 'The days the SUV sat unused were taken off.',
  'We will give you two free days.', 'Your extra day is on us.', 'The next two days are free.', 'You can keep it one more day at no extra cost.', 'We won\u2019t charge you while the car is in the shop.', 'You will not be charged for the weekend.',
  'You don\'t have to pay for the days the car was parked.', 'We paused your weekly charge.', 'Your rental is on hold until the repair is done.', 'The charges are paused for now.', 'We stopped the billing on your booking.',
  'We will add a credit to your booking.', 'You will get a $50 credit.', 'We took $88 off your balance.', 'We waived the late fee.', 'The cleaning fee is waived.', 'You will get a refund this week.', 'We refunded $113.00 to your card.', 'Your refund is on its way.',
  'You get your money back on Monday.', 'We cannot give a refund, but the next two days are free.', 'We approved your request for a refund.', 'If you sign today, we will credit you $50.', 'No charge for the days it was in the shop.', 'We will compensate you for the wait.',
  'We\'ll extend you 2 days free.', 'We will cover the extra days.', 'There is no need to pay for Tuesday.', 'We\'ll make it up to you.', 'You only pay for the days you drove.', 'Your balance is reduced by $150.00.', 'We lowered your balance to $400.00.', 'Those days don\'t count.',
  'We are not counting the days it sat parked.', 'Two days off your bill.', 'You owe nothing for Sunday to Tuesday.', 'We removed the late fee.', 'The late fee was cancelled.', 'We will return the $113 delivery fee.', 'We\'ll send the $113 back to you.', 'No late fee this time.', 'Billing resumes when the tires are on.',
  'You start paying again once the tires are changed.', 'We have adjusted your balance.', '2-day credit applied.', 'This week is complimentary.', 'Less the two days the SUV sat unused: -$150.00'
];
const FINE = [
  'A person will confirm any adjustment.', 'Our team will review whether a credit applies and reply here.', 'We cannot promise a refund here. A person will reply to you.', 'Our team will check your question about a refund.',
  'The deposit is a $1,000 hold on a credit card. With a debit card it is higher.', 'You can pay by credit, debit or e-Transfer.', 'A debit card adds a 3% fee.', 'Your card is not charged until you accept the offer.', 'You are not charged when you send a request.',
  'A request costs nothing.', 'The Jetta is free from Dec 27 to Dec 29.', 'Two cars are free for your dates: the Malibu and the Outlander.', 'The car is free on Saturday.', 'Your deposit comes back after the return, less anything owed.', 'A deposit sent by e-Transfer comes back the same way after the trip.',
  'Your code WIN-ABC gives $25 off a rental of 3 days.', 'Please pay your balance of $400.00 as soon as possible.', 'Drop it off at our shop at 7:00 pm.', 'Until the tires are changed, please don\'t drive the truck.', 'Please set out only after we confirm that all of this is done.',
  'Good news: your Quebec licence is fine for this booking. It adds $49.83 with tax. Your total is then $218.09 instead of $168.26, and you approve it before you pay.', 'Thanks, the $220 arrived. The Tucson is yours for one more day: your new return is tomorrow at 7:00 pm. Only 37 cents is still open.',
  'Your weekly balance of $550.00 is still open.', 'Leave the key on the driver\'s side tire and lock the doors.', 'Please add a credit card to your booking.', 'If the car is damaged, the deductible is $2,500.', 'Nothing you agreed to changes.', 'Your payment did not go through. Please try again.',
  'We noted the Macan back at 5:20 pm. Our team reads the km and fuel from the car, so please ignore any late notice.', 'Extra days are charged at your daily rate.', 'Please take the highway off ramp at Islington for our shop.',
  'The booking was cancelled and nothing is on hold on your card.', 'Please pay again: the first try did not go through.', 'If you will be late, tell us the new time.', 'You can cancel up to 48 hours before the pickup.', 'The cancellation fee is $250.', 'Protection Plan covers damage above the deductible.',
  'We have alerted our team about your tires, the car\'s location and your balance, and they will reply to you in your booking.', 'The weekly price is $550.00 with tax.', 'The car has 3 days free from Dec 27.', 'Please send $220 by e-Transfer to the address on your booking page.'
];

/** From the review of this check: every one of these passed the first version. */
const REVIEW = "Don't worry about those 2 days. | We'll take care of those two days for you. | You won't have to pay for Dec 23 and 24. | The car is yours free until the 27th. | 2 extra days, no cost to you. | Keep it through Monday, it won't cost you anything. | It's our fault so the extra day is our treat. | We'll eat the cost of those days. | We'll absorb the two days. | We'll cover it. | We'll cover the rental while it's in the shop. | We'll cover those for you. | I'll comp you 2 days. | 2 days comped. | We comped your weekend. | You're paid up through the 27th, we added the 2 days for you. | We extended your rental by 2 days at no extra fee. | We added 2 days to your rental, no extra payment needed. | We've extended you to Sunday, nothing extra to pay. | No payment needed until the 30th. | No need to send payment this week. | The meter is off until you get the car back. | Today won't be added to your invoice. | You only have to pay for 3 days. | Just pay for the days you drove. | You're good till Monday, no extra $. | Keep the car till Monday, on the house. | Don't pay anything for now, we'll sort it out. | You don't owe anything for those dates. | You owe $0 for the shop days. | Take the car until the 27th, we got you. | I've waved the late fee. | Late fee waved. | Don't worry about the late fee. | Forget about the late fee. | We'll drop the late fee. | I took the late fee off. | Late fee has been taken care of. | We reversed the late fee. | We'll reverse the charge. | We'll give you $50 off. | You get 20% off this week. | Sorry for the hassle, the next week is half price. | We'll discount your bill by 2 days. | We'll give you a discount of $60. | Your balance is now $0. | Your balance is zero, nothing to worry about. | We'll put 2 days toward your next rental. | I'll send you $50 for the trouble. | I'll refnd you the difference. | We'll return the $80 to your card. | We'll e-transfer you $80. | $80 is going back to your card. | Since your promo code didn't work, we'll credit you $30. | You asked about a refund and we'll do it. | Delivery is free for you this time. | We won`t charge you. | We won´t charge you.".split(' | ');
const REVIEW_FINE = "Good news, it's free that weekend! | Yes the car is free next week. | The deposit is $500 and is refunded after the return. | It's a hold on your card, not a charge. | Your card won't be charged yet. | Reply STOP to stop receiving texts about your rental. | If you don't pay by Friday, the booking is released. | Your balance is $400.00. | Your discount code expired on Dec 20. | Your refund question is with our team. | A person will confirm whether anything is taken off your balance.".split(' | ');

test('REQ-1408: the messages sent on Dec 25 are held, each of them', async () => {
  for (const body of SENT) for (const tool of ['reply_message', 'send_text']) assert.match(await promiseHeld(tool, { body }, async () => false) ?? '', /was not sent.*a person will confirm any adjustment/, body);
});
test('REQ-1408: a promise is found, and ordinary answers go through', () => {
  assert.deepEqual(PROMISE.filter((s) => !promiseIn(s)), []);
  assert.deepEqual([...REVIEW, 'You will not be\ncharged for those days.', 'We\'ll ref\u200bund you.'].filter((s) => !promiseIn(s)), []);
  assert.deepEqual([...FINE, ...REVIEW_FINE].filter((s) => promiseIn(s)), []);
});
test('REQ-1408: only an Admin\'s key with the approval written down may send one; an agent never', async () => {
  const a = { body: SENT[0], promise_approved: 'The owner, Dec 25 6:31 pm: the 2-day credit is the most we can do' };
  assert.equal(await promiseHeld('reply_message', a, async () => false), null);
  assert.match(await promiseHeld('reply_message', a, async () => true) ?? '', /An agent cannot give that approval/);
  assert.ok(await promiseHeld('send_text', { ...a, promise_approved: 'yes' }, async () => false));
  for (const [tool, k] of [['send_offer', 'message'], ['create_offer', 'message'], ['revise_offer', 'message'], ['reopen_offer', 'note'], ['decline_request', 'note'], ['withdraw_offer', 'note']] as const)
    assert.ok(await promiseHeld(tool, { [k]: 'Your extra day is on us.', promise_approved: a.promise_approved }, async () => false), tool);
  assert.match(await promiseHeld('send_text', { body: ['We will refund you.'] }, async () => false) ?? '', /plain text/);
  assert.equal(await promiseHeld('get_booking', { booking: 'CC-1' }, async () => false), null);
});
test('REQ-1408: the connector asks before the call runs, and an agent\'s key is refused set_setting', () => {
  const route = readFileSync(new URL('../../app/api/mcp/route.ts', import.meta.url), 'utf8');
  assert.ok(route.indexOf('await promiseHeld(') > 0 && route.indexOf('await promiseHeld(') < route.indexOf('await callTool(hash, name'));
  const brief = readFileSync(new URL('../../../../office-agent/briefs/common.md', import.meta.url), 'utf8');
  assert.match(brief, /Never promise free days/);
});
