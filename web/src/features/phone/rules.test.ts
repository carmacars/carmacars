import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftReply, summarizeCall } from './rules.ts';
import { plainWords } from '../api-access/plain-words.mjs';
import { dress, planReply, topicOf, withAnswer, type MissedCall } from './missed-reply.ts';

// REQ-835: staff-facing call summaries and reply drafts come from plain rules, never invent a price or promise.
test('a call summary names the topic and what we promised', () => {
  assert.equal(summarizeCall('Caller: I need a car for this weekend, is the Corolla available?\nCarmaCars: Yes, I will send you an offer by email.'), 'Caller asked about availability or a booking; an offer will be sent.');
  assert.match(summarizeCall('Caller: hello hello'), /^Very short call/);
  assert.equal(summarizeCall(''), '');
});
test('a draft answers the kind of message, with no price and no promise', () => {
  const d = draftReply({ who: 'Maya Chen', booking: { booking_number: 'CC-10001' }, messages: [{ from: 'customer', text: 'Can I extend until Friday?' }] });
  assert.match(d!, /^Hi Maya, thanks for letting us know \(booking CC-10001\)/);
  assert.ok(d!.endsWith('CarmaCars') && !/\$|insurance|coverage/i.test(d!));
  assert.equal(draftReply({ who: 'x', booking: null, messages: [{ from: 'us', text: 'hi' }] }), null);
});

// REQ-1357, REQ-1358: the reply to a missed call or voicemail
const missed = (voicemail: string | null, over: Partial<MissedCall> = {}): MissedCall => ({ id: 'x', claim: '1', hold: null, calls: 1, name: 'Sample', voicemail, texted: false, booking: null, ...over });
const bk = { number: 'CC-10001', status: 'confirmed', car: '2024 Toyota RAV4', pickup: 'Thu Dec 24 at 3:00 pm', return: 'Mon Dec 28 at 3:00 pm', pickup_today: true, return_today: false };
test('missed call: a renter with a pickup today who says they paid gets their booking, no word on the payment, and a person now', () => {
  const p = planReply(missed('Hi, I sent the e-transfer of 400 dollars this morning and I am still stuck, can someone call me', { booking: bk }));
  assert.equal(p.topic, 'payment');
  assert.ok(p.person && p.urgent && !p.ask);
  assert.match(p.answer!, /^Hi Sample, it's CarmaCars' automatic reply\. We got your voicemail\. Your Toyota RAV4 pickup is Thu Dec 24 at 3:00 pm\./);
  assert.doesNotMatch(p.answer!, /400|received|you paid/i);
  const n = planReply(missed(null, { booking: bk, texted: true }));
  assert.ok(n.person && n.urgent && /RAV4 pickup/.test(n.answer!), 'no voicemail: the pickup today is enough');
  const r = planReply(missed(null, { booking: { ...bk, status: 'requested', pickup_today: false } }));
  assert.equal(r.answer, "Hi Sample, it's CarmaCars' automatic reply. Sorry we missed your call. Is it about the Toyota RAV4?");
  for (const v of ['where do I pick it up', 'my payment did not go through', 'this is terrible', null]) for (const status of ['requested', 'confirmed', 'on_rent'])
    assert.doesNotMatch(planReply(missed(v, { booking: { ...bk, status } })).answer!, /CC-\d|assistant|get back to you|call you/i, `REQ-1462: ${v}`);
});
test('REQ-1478: while the renter before still has the car, no reply states the pickup time, a refund, or that nobody is there', () => {
  const late = { ...bk, car_out: true };
  for (const v of [null, 'where do I pick it up', 'I am here and nobody is here', 'I paid the deposit', 'I will be running late', 'Hello it is me', 'I want to rent it longer, is it available'] as const) {
    const a = planReply(missed(v, { booking: late })).answer!;
    assert.match(a, /Your Toyota RAV4 pickup is on\. We'll write to you as soon as the car is ready\./, String(v));
    assert.doesNotMatch(a, /3:00|Dec 24|refund|credit|nobody|no one/i, String(v));
    assert.equal(plainWords(a), null, a);
  }
  assert.match(planReply(missed(null, { booking: bk })).answer!, /pickup is Thu Dec 24 at 3:00 pm/, 'the car is here: the time is stated');
});
test('missed call: an insurance company and a sales call get no message; the insurer goes to a person', () => {
  for (const v of ['Hi this is Jane, an adjuster with Example Mutual', 'My name is Sam calling from Example Insurance about a claim', 'This is the claims department']) {
    const p = planReply(missed(v)); assert.deepEqual([p.answer, p.person, p.ask], [null, true, false], v);
  }
  const s = planReply(missed('Your Google business listing is about to expire, press one')); assert.deepEqual([s.answer, s.person], [null, false]);
});
test('missed call: an accident says 911 first and alerts a person; a new renter is asked nothing we know, and may get the assistant', () => {
  const a = planReply(missed('I was in an accident with the car')); assert.ok(a.urgent && a.person && /call 911/.test(a.answer!));
  const r = planReply(missed('Hi, do you have an SUV available this weekend')); assert.ok(r.ask && !r.person && /carmacars\.ca\/cars/.test(r.answer!));
  assert.equal(planReply(missed(null, { texted: true })).answer, null, 'the phone line texted them: nothing more to say');
  const o = planReply(missed('Hey it is me again, thanks')); assert.ok(o.ask && o.person, 'unsure: the assistant, then a person');
  // REQ-1357: asking if the car will be late is no request to change the booking
  for (const v of ['Hi, just wondering if the car would be late', 'Is the delivery going to be late?', 'Are you guys running late?']) assert.equal(topicOf(v, bk), 'handover', v);
  for (const v of ['I am running late', "I'll be about an hour late", 'Can I return it late tonight?', 'I will bring the car back late']) assert.equal(topicOf(v, bk), 'change', v);
  assert.equal(topicOf('I want to keep it another week'), 'change');
  assert.ok(dress({ name: 'ACME LTD 22', voicemail: null }, 'word '.repeat(200)).length <= 300);
  assert.match(dress({ name: 'ACME LTD 22', voicemail: null }, 'x'), /^Hi, it's CarmaCars/);
});
test('REQ-1357: the police get no automatic message, and a person at once, whatever else the words sound like (Jan 1)', () => {
  for (const v of ['Hi, this is constable Sample, badge number 100. Your vehicle was impounded as the person renting your car was charged. Give me a call back', 'Good morning, it is Sam calling from the Example Provincial Police about a car', 'Detective Sample here, I have a ticket for your car']) {
    const p = planReply(missed(v)); assert.deepEqual([p.topic, p.answer, p.person, p.urgent, p.ask], ['police', null, true, true, false], v);
  }
  assert.equal(topicOf('I got a ticket from the police, do I pay it', { ...bk, status: 'on_rent' }), 'accident');
  assert.equal(topicOf('I was charged twice for the car'), 'payment');
});
test('REQ-1358: who needs a person now is never hidden by another word, and nothing is written to who may not get it', () => {
  const now = (v: string, o: Partial<MissedCall> = {}) => { const p = planReply(missed(v, o)); return [p.topic, p.urgent]; };
  assert.deepEqual(now('I just crashed your car, should I call my insurance company', { booking: { ...bk, status: 'on_rent', pickup_today: false } }), ['accident', true]);
  const unknown = planReply(missed('Someone hit me, there was an accident, my insurance company said to call you')); assert.deepEqual([unknown.answer, unknown.urgent], [null, true]);
  assert.deepEqual(now('I just listed my car with you, my car owner account', { booking: bk }), ['other', true]);
  assert.deepEqual(now('I do my payment, but I didn\'t go on next step'), ['payment', true]);
  assert.deepEqual(now('I was in an accident last week and need a rental'), ['rent', false]);
  assert.equal(topicOf("I'm from State Farm insurance"), 'insurer');
  assert.match(planReply(missed('Please cancel my booking', { booking: { ...bk, pickup_today: false } })).answer!, /about cancelling/);
  for (const hold of ['opted out of texts', 'an owner', 'an insurance company']) {
    const p = planReply(missed('The car is on fire, there was an accident', { hold })); assert.deepEqual([p.answer, p.person, p.ask, p.urgent], [null, true, false, hold !== 'an insurance company'], hold);
  }
  const again = planReply(missed(null, { calls: 3, hold: 'answered in the last two hours' })); assert.deepEqual([again.answer, again.person, again.urgent], [null, true, true]);
  const rent = { ...bk, status: 'on_rent', pickup_today: false };
  for (const v of ["The car does not start and I'm stuck at the mall", 'The battery is dead, I need help', 'There is a warning light on the dashboard', 'I got a flat, the tire blew out', "Somebody hit me, I'm on the side of the road", 'I hit a pole and the bumper is damaged']) assert.deepEqual(now(v, { booking: rent }), ['accident', true], v);
  assert.equal(planReply(missed('Hey it is me again, thanks', { booking: rent })).ask, false, 'a renter is never answered by the assistant');
  assert.deepEqual(now("I'm outside and nobody is here, the key box won't open", { booking: rent }), ['handover', true]);
  const topics: Array<[string, string]> = [['I was just returning your call', 'other'], ['I got a parking ticket from when I had your car, it says final notice', 'payment'], ['Karen here, I want to set up a rental for a client', 'insurer'],
    ['Do you take debit card', 'other'], ['How much do you pay owners', 'owner'], ["I have a Tesla I'd like to rent out with you", 'owner'], ['Do you have it in fire engine red', 'other']];
  for (const [v, t] of topics) assert.equal(topicOf(v), t, v);
  assert.equal(planReply(missed('Please do not text me, call me')).answer, null);
  assert.deepEqual([planReply(missed(null, { calls: 3 })).urgent, planReply(missed(null, { calls: 2 })).urgent], [true, false]);
});
test('REQ-1357: what callers really say on the voicemail: a call asked for is promised, urgent is urgent, dates are not asked twice', () => {
  const urgent = planReply(missed('Hello, please do call me back whenever you get my message. It is very urgent and necessary.'));
  assert.deepEqual([urgent.topic, urgent.person, urgent.urgent, urgent.ask], ['other', true, true, false]);
  const back = planReply(missed('Hi there. I want to rent a car. Can you please call me back whenever you guys are free?'));
  assert.ok(back.callBack && back.person && !back.urgent && back.ask && /will call you back/.test(back.answer!));
  const dates = planReply(missed("I'm looking to rent a vehicle for four days, the twenty fourth through to the twenty seventh"));
  assert.ok(!dates.person && !/your dates and/.test(dates.answer!), 'they gave their dates');
  assert.match(planReply(missed("Hi. How are you? I'm looking for a car to drive in.")).answer!, /your dates and the kind of car/);
  const own = planReply(missed('I want to list my car with you, please call me back')); assert.ok(own.topic === 'owner' && own.person && /will call you back/.test(own.answer!));
  assert.match(planReply(missed('I need a car, it is urgent')).answer!, /will call you back/);
  assert.equal(planReply(missed('Not call me, ok?')).answer, null);
  assert.equal(planReply(missed('Please do not call me anymore')).answer, null);
  for (const v of ["You don't call me back and I need to rent a car", 'Do not call me, text me about renting a car', 'You did not call me back']) assert.ok(planReply(missed(v)).answer, v);
  assert.equal(planReply(missed('It is not urgent, call me when you can')).urgent, false);
});
test('REQ-1357, REQ-1358: no call promised to who wants none, a person stays on who needs one, a silent pick-up is read like a voicemail', () => {
  const calm = ["No rush, it's not an emergency, I just want to ask about prices", "There's no emergency, just checking availability", 'A question about the emergency brake on a car I want to rent',
    'No need to call me back, I booked online', 'I will call back later about renting a car', 'Do not call me, text me about renting a car', 'Please don\u2019t call me, text me your prices'];
  for (const v of calm) { const p = planReply(missed(v)); assert.ok(!p.urgent && !p.callBack && p.answer && !/will call you/.test(p.answer), v); }
  for (const v of ["If I don't call by five I still want to rent the car", "I can't stop calling, is nobody there? I need my car keys"]) assert.ok(planReply(missed(v)).answer, v);
  for (const v of ['Please don\u2019t call me', 'I told you do not call me', "Don't call or text me", 'Do not call me or text me again']) assert.equal(planReply(missed(v)).answer, null, v);
  assert.ok(planReply(missed("No, it's an emergency")).urgent);
  const third = missed('how much is an SUV for a week', { calls: 3 }), kept = withAnswer(third, planReply(third), 'It depends on the dates.');
  assert.ok(kept.person && kept.urgent && /3 times/.test(kept.why!), 'an answer never takes the person off');
  const heard = (h: string) => planReply(missed(null, { heard: h }));
  for (const h of ['This is Jane from Example Insurance claims', 'Your Google business listing, press one', 'Do not call me']) assert.equal(heard(h).answer, null, h);
  assert.match(heard('Hello? Hello?').answer!, /Sorry we missed your call\. Which car and dates/);
  const h = heard('Hi, can you call me back'); assert.ok(h.person && /They said: "Hi, can you/.test(h.why!) && /missed your call/.test(h.answer!));
});
