import test from 'node:test';
import assert from 'node:assert/strict';
import { channelWord, inboxHref, type InboxRow } from './model.ts';

const row = (href: string): InboxRow => ({ key: 'k', source: 'lead', channel: 'form', who: 'A', preview: '', at: '2026-12-04T10:00:00Z', href, ref: null, state: null });

test('staff open the staff pages, Admins the Admin pages, field work no office page (REQ-698)', () => {
  assert.equal(inboxHref(row('/staff/leads?lead=1'), '/staff', 'sales'), '/staff/leads?lead=1');
  assert.equal(inboxHref(row('/staff/leads?lead=1'), '/admin', 'all'), '/admin/leads?lead=1');
  assert.equal(inboxHref(row('/staff/messages'), '/admin', 'all'), '/admin/chat');
  assert.equal(inboxHref(row('/staff/bookings/CC-1?tab=messages'), '/staff', 'field'), null);
});
test('channels read as words', () => { assert.equal(channelWord('sms'), 'Text'); assert.equal(channelWord('instagram'), 'Instagram'); assert.equal(channelWord('other'), 'other'); });
