import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unreturnedText } from './extra.ts';

// REQ-512 (Nov 9): "include somewhere discrete and hidden for renters how much renters have to pay for not returning the
// addon stuff like a charger, make it expensive": one sentence after the Schedule, with the price of each add-on.
test('REQ-512: the terms state what an unreturned add-on costs, charger first', () => {
  const t = unreturnedText({ ev_charger_cents: 90000, phone_mount_cents: 8000, child_seat_cents: 25000, booster_seat_cents: 15000, other_times: 3, other_min_cents: 20000 }, (c) => `$${(c / 100).toFixed(2)}`);
  for (const s of ['$900.00 for an EV charger', '$80.00 for a phone mount', '$250.00 for a child car seat', '$150.00 for a booster seat', '3 times its rental charge, at least $200.00']) assert.ok(t.includes(s), s);
});
