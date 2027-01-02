import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_LABEL, closest, isQuestion, labelled, pickAnswer, replyMime, robotEmail, notACustomer, worthAnswering, words, type FaqEntry, warnUnheld, NOT_HELD } from './faq.ts';
import { OWNER_ANSWERS, ownerEmailReply, ownerReply } from '../owner-help/help.ts';

const FAQ: FaqEntry[] = [
  { key: 'f1', q: 'How old do I have to be to rent?', a: 'You must be 21 or older. Drivers aged 18 to 20 can rent selected cars.' },
  { key: 'f2', q: 'Is there a security deposit?', a: 'Yes, a refundable deposit is held on your card and released after the trip.' },
  { key: 'f3', q: 'Do you deliver the car?', a: 'Yes, we deliver across the GTA and to Pearson airport for a fee.' }
];

test('the closest entries share the question\'s words; nothing for small talk', () => {
  assert.equal(closest('How old must I be to rent a car?', FAQ)[0]!.key, 'f1');
  assert.equal(closest('Can you deliver to the airport?', FAQ)[0]!.key, 'f3');
  assert.deepEqual(closest('thanks!', FAQ), []);
  assert.deepEqual(words('Deposits, please'), ['deposit']);
});

test('REQ-835: plain code picks the FAQ entry that clearly answers, else not sure', () => {
  const a = pickAnswer('How old must I be to rent a car?', FAQ, 'email');
  assert.deepEqual(a.faq, ['f1']);
  assert.equal(a.confident, true);
  assert.equal(a.confidence, 1, 'REQ-044: a pick that passes the rules clears any confidence bar of Program settings');
  assert.equal(a.answer, `${AI_LABEL.other.before}You must be 21 or older. Drivers aged 18 to 20 can rent selected cars.${AI_LABEL.other.after}`);
  assert.equal(pickAnswer('Can you deliver to the airport?', FAQ, 'sms').faq[0], 'f3');
  assert.equal(pickAnswer('Can I rent a tractor for my farm wedding?', FAQ, 'email').confident, false);
  assert.equal(pickAnswer('thanks!', FAQ, 'email').confident, false);
  const long = (a: string) => pickAnswer('deposit security', [{ key: 'x', q: 'Security deposit?', a }], 'sms');
  assert.match(long('The deposit is held on your card. '.repeat(20)).answer, /^CarmaCars automatic reply: The deposit .* card\. Anything else\? Just ask\.$/);
  assert.equal(long('word '.repeat(200)).confident, false, 'REQ-1459: no whole sentence fits in a text: somebody answers');
});

test('a question, not a keyword or a thank you', () => {
  assert.equal(isQuestion('STOP'), false);
  assert.equal(isQuestion('thanks'), false);
  assert.equal(isQuestion('do you deliver to pearson?'), true);
  // r40: only clear questions: a statement or a two-word note gets no automatic answer
  assert.equal(isQuestion('I am outside now'), false);
  assert.equal(isQuestion('deposit?'), false);
});

test('robots, lists, bounces and our own address never get an answer', () => {
  assert.equal(robotEmail({ 'auto-submitted': 'auto-replied' }, 'a@example.test'), true);
  assert.equal(robotEmail({ precedence: 'bulk' }, 'a@example.test'), true);
  assert.equal(robotEmail({ 'list-id': '<x>' }, 'a@example.test'), true);
  assert.equal(robotEmail({}, 'No Reply <noreply@example.test>'), true);
  assert.equal(robotEmail({}, 'TestFlight <testflight_no_reply@example.test>'), true); // REQ-1380
  assert.equal(robotEmail({}, 'Bruno <bruno.reply@people.example>'), false);
  assert.equal(robotEmail({}, 'Bills <billing-noreply@example.test>'), true);
  assert.equal(robotEmail({}, 'info@carmacars.ca'), true);
  assert.equal(robotEmail({}, 'Ana <ana@example.test>'), false);
});

test('the reply email answers the message and says it is automatic', () => {
  const m = replyMime({ from: 'help@in.carmacars.ca', to: 'ana@example.test', subject: 'Deposit?', text: 'Yes.\nThanks', inReplyTo: '<abc@x>', id: 'r1@in.carmacars.ca', date: new Date('2026-11-11T12:00:00Z') });
  assert.match(m, /^From: help@in\.carmacars\.ca\r\nTo: ana@example\.test\r\nSubject: Re: Deposit\?/);
  assert.match(m, /In-Reply-To: <abc@x>\r\nReferences: <abc@x>/);
  assert.match(m, /Auto-Submitted: auto-replied/);
  assert.match(m, /\r\n\r\nYes\.\r\nThanks/);
  assert.match(replyMime({ from: 'a', to: 'b', subject: 'Dépôt', text: 'x', inReplyTo: null, id: 'i', date: new Date() }), /Subject: =\?UTF-8\?B\?/);
});

test('REQ-1145: a message that asks for something is answered, not only a question; "ok" and STOP are not', () => {
  assert.equal(worthAnswering('I want a 7 seater mini van on the 23rd'), true);
  assert.equal(worthAnswering('Where is your actual office'), true);
  for (const t of ['ok', 'Thanks', 'STOP', 'Lemme check']) assert.equal(worthAnswering(t), false, t);
  // REQ-1459: a text is at most 300 characters, in whole sentences, and names one car with the link to the rest
  const car = (n: string) => `\u2022 2024 ${n} (5 seats, economy) from $59.00 a day, Deposit $500.00`;
  const list = labelled(`We have:\n${['Kia Forte GT', 'Honda Civic', 'Mazda 3', 'Toyota Corolla'].map(car).join('\n')}\nWhat are your pickup and return dates? I will check which are available and give you the total with HST.`, 'sms');
  assert.ok(list.length <= 300, String(list.length));
  assert.match(list, /We have: 2024 Kia Forte GT \(5 seats, economy\) from \$59\.00 a day, Deposit \$500\.00\. See the rest: carmacars\.ca\/cars\. What are your pickup and return dates\? .*Just ask\.$/);
  assert.doesNotMatch(list, /Civic|Mazda|Corolla|\u2026|\.\.\./);
  assert.match(labelled('We have:\n\u2022 A\n\u2022 B', 'whatsapp'), /\u2022 B/, 'only a text is cut to one');
});

test('REQ-266: a booking, payment or complaint never gets an automatic answer; a basic question can', async () => {
  const { needsPerson } = await import('./faq.ts');
  for (const q of ['Can I extend my booking to Sunday?', 'When will my deposit come back?', 'Did you take my credit card?', 'Why was I charged twice?',
    'I want to complain about the car', 'What is the status of CC-10677?', 'How do I cancel?']) assert.equal(needsPerson(q), true, q);
  for (const q of ['What age do I need to be to rent?', 'Do you deliver to the airport?', 'Is insurance included in the price?']) assert.equal(needsPerson(q), false, q);
});

test('REQ-1295: government, marketing and hiring emails make no lead; a renter does', async () => {
  const { notACustomer, toInsuranceDesk } = await import('./faq.ts');
  assert.equal(toInsuranceDesk({ to: 'Rentals <blindspotdesk@example.test>' }), true, 'the insurance desk sends no automatic answer');
  assert.equal(toInsuranceDesk({ to: 'rent@example.test' }), false);
  assert.equal(notACustomer('newbusinessregistry@ontario.ca', 'Payment Receipt'), true);
  assert.equal(notACustomer('affiliates@example.test', 'Join the waitlist'), true);
  assert.equal(notACustomer('a@example.test', 'Re: Reminder: your CarmaCars interview'), true);
  assert.equal(notACustomer('a@example.test', 'Quote request: Toronto to Ottawa'), false);
});

test('REQ-1374: owners get the list or their next step; money owed, problems and unclear messages go to a person', () => {
  const k = (t: string) => { const r = ownerReply(t); return r ? (r.kind === 'next' ? 'next' : r.key) : null; };
  assert.deepEqual(['hi', 'what do I do now?', 'Is my application approved yet?', 'Hi team, any updates?', 'Hello! What is next?'].map(k), ['next', 'next', 'next', 'next', 'next']);
  assert.deepEqual(['When do I get paid?', 'Do I lose ownership of my car?', 'can I stop my insurance now', 'What are the monthly fees?'].map(k), ['payday', 'do-i-lose-my-car', 'my-insurance', 'fees']);
  for (const x of OWNER_ANSWERS) assert.equal(k(`Hello, ${x.q.toLowerCase()}`), x.key, x.q);
  for (const t of ['My car broke down, what do I do now?', 'My plate was seized. What should I do now?', 'you still owe me, when will I be paid', 'The bank says no, any update?', 'I did not get paid', 'where is my payout', 'The renter damaged my car', 'stop emailing me', 'Hello, please call me', 'My lender refused. What now?', 'I never got paid, when will I get paid?', 'Can you call me tomorrow at 5?', 'thanks', 'When do I get paid? And what are the fees?', 'my payment is not in my bank', 'payout bounced bank', 'my insurance cancelled my policy', 'The car was in a collision, who insures it?',
    'who pays for repairs? my brakes failed on the highway', 'the lender is repossessing my leased car', 'who pays for maintenance and repairs? the engine died', 'Can I still drive my own car? It was stolen']) assert.equal(k(t), null, t);
  // by email the subject counts too, and a file is for a person
  const m = (subject: string, text = 'what do I do now?', files = false) => { const r = ownerEmailReply(subject, text, files); return r ? r.re ?? r.reply.kind : null; };
  assert.deepEqual([m(''), m('Question'), m('When do I get paid?'), m('Re: Your next step'), m('Hi', 'When do I get paid?\n\nSent from my iPhone'), m('Hi', 'what do I do now?\n\nOn Thu, Dec 24, 2026 at 5:12 PM CarmaCars <x@y.test> wrote:\n> Hello')], ['next', 'next', 'next', 'Your next step', 'answer', 'next']);
  assert.deepEqual([m('Accident with my car'), m('Fwd: Your next step'), m('Hi', 'my car was hit'), m('Hi', 'what do I do now?', true), m('Hi', 'what now?\n> can you say when?\nThe renter wrecked it'), m('Hi', 'what now?\nSent from my iPhone\nMy car was hit'),
    m('Hi', 'what now?\n\nOn Monday my car was hit and the police wrote:\nat fault'), m('Hi', 'what now?\n\nSent from my car after someone smashed into it')], Array(8).fill(null));
  assert.deepEqual([m('Re: Hi'), m('Re: Hi', 'what now?\n\nOn Thu, Dec 24, 2026 at 5:12 PM CarmaCars <x@y.test>\nwrote:\n\n> Hello')], ['next', 'next']);
  // no amount, phone number or email address in an answer (REQ-613 and the owner's rule on amounts)
  for (const x of OWNER_ANSWERS) assert.doesNotMatch(x.a, /\$|@|\d{3}[- ]\d{3,4}|\u2014/, x.key);
});

test('REQ-1412: pitches, job mail and bank notices are not customers', () => {
  assert.equal(notACustomer('business@pitch.example', 'A free gift for your passengers: 7 days free', 'Hello, I am Sara from the Partnerships Team at Example.'), true);
  assert.equal(notACustomer('mary@charity.example', 'HER | A donation collection partnership with CarmaCars', 'Hello CarmaCars team'), true);
  assert.equal(notACustomer('a@people.example', 'Application / Inquiry: Sales Supervisor (Scarborough)', 'I am writing to apply'), true);
  assert.equal(notACustomer('notify@payments.interac.ca', 'Interac e-Transfer', ''), true);
});
test('REQ-1412: bank notices about money we sent and sellers to our office are not customers', () => {
  assert.equal(notACustomer('ibanking@ib.rbc.com', 'Interac e-Transfer: Your $5.00 transfer to A B has been successfully deposited.', ''), true);
  assert.equal(notACustomer('a@freight.example', 'China to Canada shipping', 'Hi Carma Cars! Thank you for your email regarding shipping from China to Canada.'), true);
  assert.equal(notACustomer('b@freight.example', 'Re: Logistics Lead Collection Form', 'Hi CarmaCars Purchasing Team, thanks for reaching out. We will prepare the sea and air quotations.'), true);
  assert.equal(notACustomer('c@dealer.example', 'Internet Acceptance Email', 'Please confirm your preferred installation date and time.'), true);
  assert.equal(notACustomer('d@people.example', 'Cars', 'Our purchasing team asked me to write: we need to rent three cars.'), false);
  assert.equal(notACustomer('e@people.example', 'Interac e-Transfer: deposit for my rental', 'I sent it, can you confirm?'), false);
});
test('REQ-1412: a customer is never dropped by the pitch rules', () => {
  for (const [s, b] of [['Car rental', 'I am from the partnerships team at Example and we need to rent two SUVs'], ['My Tesla', 'Is there a partnership opportunity for my car?'],
    ['Re: your question', 'Our partnerships team will pay'], ['Quote request', 'What is the deposit and the weekly price?'], ['Luxury SUV, insurance replacement', 'I am exploring an extended rental'],
    ['Partnership opportunity', 'I have 3 Teslas and would like to list them'], ['Cars', 'We are the partnerships team at Example. Looking for 5 cars to rent'],
    ['Applying for a G licence, need a car', 'Hello'], ['Rental application for manager position', 'Hello'], ['Insurance application, rental car for my sales manager position', 'Hello']] as const)
    assert.equal(notACustomer('p@people.example', s, b), false, s);
});

test('REQ-1463: a plain question about their own booking is answered in code, anything more goes on', async () => {
  const { ownAnswer } = await import('./own-booking.ts');
  const b = { live: true as const, number: 'CC-1', status: 'confirmed' as const, car: 'Honda Civic', pickup: 'Sat Dec 26 at 4:00 pm', return: 'Wed Dec 30 at 10:00 am', pickup_place: '1571 The Queensway, Unit D', return_place: '1571 The Queensway, Unit D',
    owed_cents: 12050, deposit_card_cents: 30000, deposit_debit_cents: 60000 };
  const out = { ...b, status: 'on_rent' as const, deposit_card_cents: null, deposit_debit_cents: null }, offer = { ...b, status: 'offered' as const };
  const say = (t: string, x: Parameters<typeof ownAnswer>[1] = b) => ownAnswer(t, x);
  for (const t of ['Hi, what is the address?', 'Address?', 'Where do I pick it up', 'Can you send me the location please', 'whats the address']) assert.equal(say(t), 'Pickup is at 1571 The Queensway, Unit D, at the back of the building, Sat Dec 26 at 4:00 pm.', t);
  assert.equal(say('What time is pickup?', offer), 'The Honda Civic is offered to you from Sat Dec 26 at 4:00 pm. First to pay gets it: carmacars.ca/account/bookings/CC-1/offer');
  // REQ-1478: the renter before still has the car: the pickup is on, and no time is stated
  const late = { ...b, car_out: true };
  assert.equal(say('What time is pickup?', late), "Your Honda Civic pickup is on. We'll write to you as soon as the car is ready.");
  assert.equal(say('What is the address?', late), "Pickup is at 1571 The Queensway, Unit D, at the back of the building. We'll write to you as soon as the car is ready.");
  for (const q of ['Where do I return it?', 'What time is it due back?']) assert.equal(say(q, offer), null, q);
  assert.equal(say('Where do I drop it off?', out), 'Bring the Honda Civic back to 1571 The Queensway, Unit D, at the back of the building, Wed Dec 30 at 10:00 am.');
  assert.equal(say('when is it due back', out), 'The Honda Civic is due back Wed Dec 30 at 10:00 am.');
  for (const t of ['Can I extend it till Friday?', 'can i keep the car for 2 more days', 'I want to extend']) assert.match(say(t, out)!, /CC-1\/extend$/, t);
  assert.match(say('How do I pay?', offer)!, /CC-1\/offer$/);
  assert.equal(say('How much do I owe?'), '$120.50 is left to pay for the rental. Pay it here: carmacars.ca/account/bookings/CC-1');
  assert.equal(say('How much is the deposit?'), 'The deposit for the Honda Civic is $300 on a credit card, or $600 by debit. It is separate from the rental price.');
  assert.doesNotMatch(say('How much is the deposit?', { ...b, deposit_debit_cents: null })!, /debit/);
  for (const t of ['How much is the deposit and can my wife drive?', 'I already paid the deposit, how much is it', 'What is the address? Also can I come at 5?', 'Where is my refund?', 'Can I return it late?', 'Ok thanks', 'What is the address, I am outside',
    'how do i pay for the ticket', 'when can I get my deposit back', 'Where do I send the e-transfer?', 'Where do I park the car?', 'What is your address for mail?', 'How much do I owe for the gas?', 'How do I pay with cash?', 'When is the pickup location open?',
    'Where do I return the car it smells like smoke', 'How much is the deposit for the Tesla?', 'Can I extend without paying?', 'When do I get the car back from the shop?']) for (const x of [b, out, offer]) assert.equal(say(t, x), null, t);
  assert.equal(say('Can I extend?'), null, 'only a car that is out');
  assert.equal(say('How much do I owe?', out), null, 'a car that is out may owe more than the rental');
  assert.equal(say('What is the address?', { ...b, pickup_place: null }), null, 'we bring the car');
  assert.equal(say('What is the address?', { live: true }), null);
  assert.equal(say('What is the address?', null), null);
});

test('REQ-1463: a question about our rules may be answered from the FAQ; their own case never', async () => {
  const { needsPerson } = await import('./faq.ts');
  for (const t of ['Is there a security deposit?', 'Do you take debit cards?', 'Can I pay by e-transfer?']) assert.equal(needsPerson(t), false, t);
  for (const t of ['Where is my deposit?', 'I paid the deposit', 'Why was I charged a deposit?', 'Do you refund the deposit?', 'Can I cancel my booking?', 'I want to book a car', 'Why is the deposit so high?', 'Can you waive the deposit?', 'Can we pay the deposit later?']) assert.equal(needsPerson(t), true, t);
  assert.equal(needsPerson('How much is the deposit?', true), true, 'a renter asks about their own');
  const { notRenting } = await import('./faq.ts');
  for (const t of ['I am not comfortable transferring ownership of my vehicle or adding your company as a co-owner.', 'Owner rental program inquiry, 2024 SUV', 'I want to rent out my car with you', 'Once we have these details, we will be able to provide you with an accurate quote.']) assert.equal(notRenting(t), true, t);
  for (const t of ['I need a car while my car is in the shop', 'Do you have an SUV this weekend?', 'Can you send me a quote for a 7 seater?', 'We need a car for a week, can you give us your rates?', 'Can I rent my car from Friday to Sunday?', 'What car can I get for $60 a day?']) assert.equal(notRenting(t), false, t);
});

test('REQ-1570: an automatic answer that gives our address to somebody with no booking says to book first', () => {
  const where = labelled('We are at 1571 The Queensway, Unit D. Drive around to the back, our cars are parked by the garage doors.', 'sms');
  const out = warnUnheld(where, 'sms');
  assert.ok(out.includes(NOT_HELD) && out.includes('1571 The Queensway') && out.length <= 300, out);
  assert.equal(warnUnheld(labelled('We open at 9.', 'sms'), 'sms'), labelled('We open at 9.', 'sms'));
});
