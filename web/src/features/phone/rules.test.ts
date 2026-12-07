import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftReply, summarizeCall } from './rules.ts';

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
