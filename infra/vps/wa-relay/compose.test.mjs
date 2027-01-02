import test from 'node:test';
import assert from 'node:assert/strict';
import { BROWSER, answerFor, halfMade, pairAsk, messageFor, owed, postsFrom, MAX_LINES, pairExpired, PAIR_TTL_MS, siteReports } from './compose.mjs';

const rel = (date, staff) => ({ date, seq: 0, summary: 's', sections: staff ? { staff } : { owners: ['x'] } });

test('a release with staff words becomes one short post', () => {
  const m = messageFor('u20261212', rel('2026-12-12', ['One', 'Two']));
  assert.equal(m.id, 'u20261212');
  assert.match(m.text, /^CarmaCars update, December 12\n\n• One\n• Two\n\nOpen What's new/);
  assert.ok(!/[\u2013\u2014]/.test(m.text));
});
test('a release with nothing for staff is not posted', () => {
  assert.equal(messageFor('u20261212', rel('2026-12-12', null)), null);
});
test('a long release is cut to the first lines with a count', () => {
  const items = Array.from({ length: MAX_LINES + 3 }, (_, i) => `Item ${i}`);
  const m = messageFor('u20261212', rel('2026-12-12', items));
  assert.match(m.text, /• and 3 more/);
  assert.ok(!m.text.includes(`Item ${MAX_LINES}`));
});
test('owed: only per-day releases since the date, not already on the server, oldest first', () => {
  const data = { releases: { r50: rel('2026-11-24', ['old']), u20261211: rel('2026-12-11', ['a']), u20261212: rel('2026-12-12', ['b']), u20261213: rel('2026-12-13', ['c']) } };
  assert.deepEqual(owed(data, '2026-12-12', [{ dir: 'sent', id: 'u20261213' }]).map((m) => m.id), ['u20261212']);
  assert.deepEqual(owed(data, '2026-12-11', []).map((m) => m.id), ['u20261211', 'u20261212', 'u20261213']);
});
test('lines that ship later the same day are posted too, each line once (REQ-1042)', () => {
  const day = (...t) => ({ releases: { u20261224: rel('2026-12-24', t) } });
  const on = (dir, id, lines) => postsFrom(`${dir}/${id}.json:${JSON.stringify({ id, lines })}`)[0];
  assert.deepEqual(owed(day('a', 'b'), '2026-12-12', [on('outbox', 'u20261224', ['a'])]).map((m) => [m.id, m.lines]), [['u20261224', ['a', 'b']]]);
  const second = owed(day('a', 'b'), '2026-12-12', [on('sent', 'u20261224', ['a'])]);
  assert.deepEqual(second.map((m) => [m.id, m.lines]), [['u20261224-2', ['b']]]);
  assert.ok(!second[0].text.includes('• a'));
  assert.deepEqual(owed(day('a', 'b'), '2026-12-12', [on('sent', 'u20261224', ['a']), on('sent', 'u20261224-2', ['b'])]), []);
  assert.deepEqual(owed(day('a'), '2026-12-12', [on('outbox', 'u20261224', ['a'])]), []);
  assert.equal(owed(day('a', 'b'), '2026-12-12', [on('outbox', 'u20261224')])[0].id, 'u20261224', 'a waiting post from before is made whole');
});
test('a pair request is dropped after one pair run, so the server stops asking WhatsApp for codes (REQ-1215)', () => {
  assert.equal(pairExpired(0, PAIR_TTL_MS), false);
  assert.equal(pairExpired(0, PAIR_TTL_MS + 1), true);
});
test('in a partner\'s chat only an answer to our own question is read (REQ-1532)', () => {
  const one = [{ id: 'a', message: 'M1' }], two = [...one, { id: 'b', message: 'M2' }];
  const reply = (text, stanzaId) => ({ extendedTextMessage: { text, contextInfo: { stanzaId } } });
  assert.deepEqual(answerFor(reply('Yes', 'M2'), two), { id: 'b', text: 'Yes', quoted: true });
  assert.equal(answerFor(reply('Yes', 'OTHER'), one), null);
  assert.deepEqual(answerFor({ conversation: 'available' }, one), { id: 'a', text: 'available', quoted: false });
  assert.equal(answerFor({ conversation: 'available' }, two), null);
  assert.equal(answerFor({ conversation: 'x'.repeat(61) }, one), null);
  assert.equal(answerFor({ imageMessage: {} }, one), null);
  const after = [{ ...two[0], answered: true }, two[1]];
  assert.deepEqual(answerFor({ conversation: 'no' }, after), { id: 'b', text: 'no', quoted: false });
  assert.deepEqual(answerFor(reply('sorry, taken', 'M1'), after), { id: 'a', text: 'sorry, taken', quoted: true });
});
test('a message that went out is not sent again while the site has not heard of it, and no answer is lost (REQ-1532)', async () => {
  let up = false; const got = [];
  const site = siteReports(async (b) => { if (!up) throw new Error('down'); got.push(b.id ?? b.answer_to); return true; });
  site.answer({ answer_to: 'yes' }); site.report({ id: 'p1', ok: true });
  assert.equal(await site.flush(), false);
  assert.equal(site.unheard('p1'), true);
  up = true;
  assert.equal(await site.flush(), true);
  assert.deepEqual(got, ['p1', 'yes']);
  assert.equal(site.unheard('p1'), false);
});
test('two flushes at once lose no report (REQ-1532)', async () => {
  const got = [];
  const site = siteReports(async (b) => { await new Promise((r) => setTimeout(r, 5)); got.push(b.linked); return true; });
  site.answer({ linked: false }); site.answer({ linked: true });
  await Promise.all([site.flush(), site.flush()]);
  assert.deepEqual(got, [false, true]);
});
test('the poster asks for a pairing code as a system WhatsApp knows (REQ-1532)', () => {
  assert.ok(['Mac OS', 'Windows', 'Ubuntu'].includes(BROWSER[0]) && BROWSER[1] === 'Chrome');
});

test('REQ-1532: a code nobody typed leaves a half-made sign-in, a linked number does not', () => {
  assert.equal(halfMade({}), false);
  assert.equal(halfMade({ me: { id: 'x' }, registered: false }), true);
  assert.equal(halfMade({ me: { id: 'x' }, registered: true }), false);
  assert.equal(halfMade({ me: { id: 'x' }, registered: false, account: {} }), false);
});

test('REQ-1532: the pair file asks for a typed code or a picture, always with the number that may link', () => {
  assert.deepEqual(pairAsk('12895550000'), { phone: '12895550000', byQr: false });
  assert.deepEqual(pairAsk('qr 12895550000\n'), { phone: '12895550000', byQr: true });
  assert.deepEqual(pairAsk(''), { phone: '', byQr: false });
});
