// Unit tests for where a task opens (tasks.ts, migration 0078): an assistant's task opens its working screen (a chat
// waiting for a person opens that chat, a Protection Plan request the identity and coverage review), and the same task
// on the Admin's side opens the Admin screen where its work is done, never the task sheet when a record is known.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminTaskHref, taskHref, type Task } from './tasks.ts';

const base: Task = { id: 't1', task_type: 'x', title: 'T', queue: 'cs', priority: 'normal', status: 'open', due_at: null, created_at: '2026-10-21T12:00:00Z' };
const chat = '7b0d9f0e-1111-4222-8333-944445555666';

test('an assistant: a chat waiting for a person opens that chat', () => {
  assert.equal(taskHref({ ...base, task_type: 'live_chat_waiting', related_table: 'chat_conversations', related_id: chat }), `/staff/visitors?view=chat&id=${chat}`);
  assert.equal(taskHref({ ...base, task_type: 'live_chat_waiting' }), '/staff/visitors?view=chat');
});

test('an assistant: coverage and Protection Plan tasks open the identity and coverage review', () => {
  assert.equal(taskHref({ ...base, task_type: 'protection_plan_request', booking_number: 'CC-1042' }), '/staff/verify/CC-1042?task=t1');
  assert.equal(taskHref({ ...base, task_type: 'verify_renter', booking_number: 'CC-1042' }), '/staff/verify/CC-1042?task=t1');
});

test('an assistant: a booking request opens on the Send button of its review', () => {
  assert.equal(taskHref({ ...base, task_type: 'booking_request', booking_number: 'CC-1042' }), '/staff/bookings/CC-1042?tab=review&task=t1#rv-send');
});

test('an assistant: the other kinds keep their screens', () => {
  assert.equal(taskHref({ ...base, task_type: 'collect_upfront' }), '/staff/money');
  assert.equal(taskHref({ ...base, task_type: 'opening_checks' }), '/staff/checks?kind=opening');
  assert.equal(taskHref({ ...base, task_type: 'unknown_kind' }), '/staff/tasks/t1');
});

test('the Admin: each task opens where its work is done', () => {
  const t = { task_type: '', booking_number: null, vehicle_id: null, related_table: null, related_id: null };
  assert.equal(adminTaskHref({ ...t, task_type: 'live_chat_waiting', related_table: 'chat_conversations', related_id: chat }), `/admin/visitors?view=chat&id=${chat}`);
  assert.equal(adminTaskHref({ ...t, task_type: 'verify_renter', booking_number: 'CC-1042' }), '/admin/bookings/CC-1042?tab=documents');
  assert.equal(adminTaskHref({ ...t, task_type: 'staff_offboarding', related_table: 'staff_resignations', related_id: chat }), '/admin/settings/staff');
  // REQ-1338: what staff ask for opens where Approve and Decline are
  assert.equal(adminTaskHref({ ...t, task_type: 'name_change_approve', related_table: 'name_change_requests', related_id: chat }), '/admin');
  assert.equal(adminTaskHref({ ...t, task_type: 'commission_request', related_table: 'commission_requests', related_id: chat }), '/admin/commission-requests');
  assert.equal(adminTaskHref({ ...t, task_type: 'owner_recruit_request', owner_id: 'o1' }), '/admin/money/commissions?tab=owners');
  assert.equal(adminTaskHref({ ...t, task_type: 'owner_application_staff', owner_id: 'o1', related_table: 'owner_applications', related_id: chat }), `/admin/applications/${chat}`);
  assert.equal(adminTaskHref({ ...t, task_type: 'approve_refund', booking_number: 'CC-1042' }), '/admin/bookings/CC-1042?tab=money');
  assert.equal(adminTaskHref({ ...t, task_type: 'referral_partner_past', related_table: 'referral_partners', related_id: chat }), `/admin/referral-partners/${chat}`);
  assert.equal(adminTaskHref({ ...t, task_type: 'booking_request', booking_number: 'CC-1042' }), '/admin/bookings/CC-1042?tab=review');
  assert.equal(adminTaskHref({ ...t, task_type: 'collect_upfront', invoice_number: 'INV-1052' }), '/admin/invoices/INV-1052');
  assert.equal(adminTaskHref({ ...t, task_type: 'collect_upfront', owner_id: 'o1' }), '/admin/owners/o1?tab=invoices');
  // REQ-1186: cars without a registration open the bulk permit upload
  assert.equal(adminTaskHref({ ...t, task_type: 'registration_needed' }), '/admin/ownership-documents');
  assert.equal(adminTaskHref({ ...t, task_type: 'owner_intake', owner_id: 'o1' }), '/admin/owners/o1');
  assert.equal(adminTaskHref({ ...t, task_type: 'first_last_decide', owner_id: 'o1' }), '/admin/owners/o1?tab=terms');
  assert.equal(adminTaskHref({ ...t, task_type: 'owner_invoice_skipped', owner_id: 'o1' }), '/admin/owners/o1?tab=terms');  // REQ-1200
  assert.equal(adminTaskHref({ ...t, task_type: 'live_rental_insurance', vehicle_id: 'v1' }), '/admin/vehicles/v1?tab=listing');
  assert.equal(adminTaskHref({ ...t, task_type: 'fleet_minimum' }), '/admin/overview');
});

test('the Admin: an unknown kind falls back to its record, then to Tasks', () => {
  const t = { task_type: 'something_new', booking_number: null, vehicle_id: null, related_table: null, related_id: null };
  assert.equal(adminTaskHref({ ...t, booking_number: 'CC-9' }), '/admin/bookings/CC-9');
  assert.equal(adminTaskHref({ ...t, vehicle_id: 'v9' }), '/admin/vehicles/v9');
  assert.equal(adminTaskHref(t), '/admin/tasks');
});

test('the Admin: a renter who wrote opens the booking\'s messages, where the Admin emails them back (0187)', () => {
  assert.equal(adminTaskHref({ task_type: 'renter_message', booking_number: 'CC-1001', vehicle_id: null, related_table: 'messages', related_id: null }), '/admin/bookings/CC-1001?tab=messages');
});
