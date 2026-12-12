import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toView } from './model.ts';

// REQ-1090: a person on rent sits where the rented car is (its tracker), else where the visit or home city puts them
test('an on-rent pin takes the tracker position of its car', () => {
  const raw = { at: '', days: 1, cap: 500, live_minutes: 5, kpi: {}, totals: {}, failed: [],
    fleet: [{ vehicle_id: 'v1', code: null, name: 'Car', lat: 43.7, lng: -79.4, heading: null, speed: null, status: 'on_rent', updated_at: '', photo: null }],
    pins: [{ id: 'a', type: 'on_rent', types: ['on_rent'], at: '', detail: null, booking_number: null, renter_id: null, session_id: null, name: 'Sam Lee', email: null, phone: null,
      city: 'Ajax', lat: 43.85, lng: -79.02, precision: 'home_city', online: false, device: null, from_ad: false, facts: {}, car: { id: 'v1', code: null, name: 'Car', daily_cents: null, photo: null, how: 'on_rent' } }] };
  const v = toView(raw as never, false);
  assert.equal(v.pins[0]?.lat, 43.7);
  assert.equal(v.pins[0]?.lng, -79.4);
  assert.equal(v.pins[0]?.precision, 'tracker');
});
