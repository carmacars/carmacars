// 5350 (REQ-038, REQ-127): the bank's e-Transfer notices read into the fields the database matches.   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { isDeposited, isReceivedNotice, parseEtransferNotice, senderChecked } from './etransfer-notice.ts';
import { interacSigned } from './interac-dkim.ts';

test('an Interac deposit email gives the amount, the sender, the message and the reference', () => {
  const n = parseEtransferNotice('INTERAC e-Transfer: Your money has been automatically deposited.',
    'Hi CARMACARS,\n\nNORA CARD sent you $1,240.50 (CAD) and the money has been automatically deposited into your bank account.\n\nMessage: CC-10482\n\nReference Number: CA1AbCdEfGh2\n');
  assert.deepEqual(n, { amount_cents: 124050, sender_name: 'NORA CARD', memo: 'CC-10482', bank_reference: 'CA1AbCdEfGh2' });
});

test('an Interac text to the Quo line is read the same way', () => {
  const n = parseEtransferNotice('', 'INTERAC e-Transfer: Nora Card sent you $600.00 (CAD). Message: booking cc 10482. Deposited to your account.');
  assert.equal(n?.amount_cents, 60000);
  assert.equal(n?.sender_name, 'Nora Card');
  assert.match(n?.memo ?? '', /cc 10482/);
});

test('money we sent, requests, reminders and cancellations are never read as received', () => {
  assert.equal(isReceivedNotice('INTERAC e-Transfer: You sent $50.00 to Jane'), false);
  assert.equal(isReceivedNotice('INTERAC e-Transfer: Reminder: Jane sent you $50.00'), false);
  assert.equal(isReceivedNotice('INTERAC e-Transfer: the transfer has been cancelled'), false);
  assert.equal(parseEtransferNotice('Your statement is ready', 'You have received a new statement'), null);
});

test('no amount, or an amount over $100,000, is not a notice', () => {
  assert.equal(parseEtransferNotice('INTERAC e-Transfer', 'Nora sent you money. Deposited.'), null);
  assert.equal(parseEtransferNotice('INTERAC e-Transfer', 'Nora sent you $200,000.00. Deposited.'), null);
});

test('the sender is checked only by the first Authentication-Results header, added by Google', () => {
  const ok = 'Authentication-Results: mx.google.com;\n       dkim=pass header.i=@payments.interac.ca header.s=s1;\n       spf=pass\nFrom: notify@payments.interac.ca\n\nbody';
  assert.equal(senderChecked(ok), true);
  const forged = 'Authentication-Results: mx.google.com; dkim=fail header.i=@example.test\nAuthentication-Results: mx.google.com; dkim=pass header.i=@payments.interac.ca\n\nbody';
  assert.equal(senderChecked(forged), false);
  assert.equal(senderChecked('Authentication-Results: mx.google.com; dkim=pass header.i=@payments.interac.ca.evil.example.test;\n\nbody'), false, 'a longer domain is not Interac');
  assert.equal(senderChecked('Authentication-Results: mx.google.com; dkim=pass header.d=interac.ca\n\nbody'), true);
  assert.equal(senderChecked('Authentication-Results: evil.example.test; dkim=pass header.i=@payments.interac.ca\n\nbody'), false);
  assert.equal(senderChecked('From: x@example.test\n\nAuthentication-Results: mx.google.com; dkim=pass header.i=@payments.interac.ca'), false);
});

test('REQ-999: the "automatically deposited" notice gives the sender as typed, lower case too', () => {
  const body = 'Hi 18122211 CANADA INC.,\n\nFunds Deposited!\n\n$1,000.00\n\nTransfer Details\n\nDate:\n\nDec 12, 2026\n\nReference Number:\n\nC1AP9h2kAY3e\n\nSent From:\n\nparth\n\nAmount:\n\n$1,000.00 (CAD)\n';
  const n = parseEtransferNotice("Interac e-Transfer: You've received $1,000.00 from parth and it has been automatically deposited.", body);
  assert.deepEqual(n, { amount_cents: 100000, sender_name: 'parth', memo: null, bank_reference: 'C1AP9h2kAY3e' });
});

// REQ-1354: only an email Interac signed, unchanged and sent to us, may record money
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const dns = async (name: string) => (name === 's1._domainkey.payments.interac.ca' ? [['v=DKIM1; k=rsa; p=', publicKey.export({ type: 'spki', format: 'der' }).toString('base64')]] : []);
function signedMail(o: { to?: string; from?: string; d?: string; h?: string; extra?: string } = {}) {
  const from = o.from ?? 'Interac e-Transfer <notify@payments.interac.ca>', to = o.to ?? 'rent@carmacars.ca', subject = "You've received $10.00 from parth and it has been automatically deposited.";
  const body = 'Funds  Deposited! \r\nReference Number: C1AP9h2kAY3e\r\n\r\n\r\n';
  const bh = createHash('sha256').update('Funds Deposited!\r\nReference Number: C1AP9h2kAY3e\r\n').digest('base64');
  const h = o.h ?? 'from:to:subject';
  const sig = `v=1; a=rsa-sha256; c=relaxed/relaxed; d=${o.d ?? 'payments.interac.ca'}; s=s1; h=${h}; bh=${bh};${o.extra ?? ''} b=`;
  const lines: Record<string, string> = { from: `from:${from}`, to: `to:${to}`, subject: `subject:${subject}` };
  const b = sign('sha256', Buffer.from([...h.split(':').map((n) => lines[n]!), `dkim-signature:${sig}`].join('\r\n')), privateKey).toString('base64');
  return `Received: by relay\r\nDKIM-Signature: ${sig.replace('; h=', ';\r\n\th=')}${b.slice(0, 60)}\r\n\t${b.slice(60)}\r\nFrom: ${from}\r\nTo:  ${to}\r\nSubject: ${subject.replace(' from', '\r\n from')}\r\n\r\n${body}`;
}

test('REQ-1354: Interac\'s signature is accepted; anything changed, forwarded from someone else or half signed is not', async () => {
  assert.deepEqual(await interacSigned(signedMail(), dns), { ok: true, why: 'signed by payments.interac.ca' });
  assert.equal((await interacSigned(signedMail().replace(/\r\n/g, '\n'), dns)).ok, true, 'line ends changed on the way');
  assert.equal((await interacSigned(signedMail().replace('$10.00', '$90.00'), dns)).ok, false, 'another amount');
  assert.equal((await interacSigned(signedMail().replace('C1AP9h2kAY3e', 'C1AP9h2kAY3f'), dns)).ok, false, 'another body');
  assert.equal((await interacSigned(signedMail({ to: 'thief@example.test' }), dns)).ok, false, 'a real notice of someone else');
  assert.equal((await interacSigned(signedMail({ d: 'example.test' }), dns)).ok, false, 'signed by another domain');
  assert.equal((await interacSigned(signedMail({ from: 'Interac <x@example.test>' }), dns)).ok, false, 'another sender');
  assert.equal((await interacSigned(signedMail({ h: 'from:subject' }), dns)).ok, false, 'the recipient is not signed');
  assert.equal((await interacSigned(signedMail({ extra: ' l=5;' }), dns)).ok, false, 'only a part of the body is signed');
  assert.equal((await interacSigned(`Subject: $99.00\r\n${signedMail()}`, dns)).ok, false, 'a second subject on top');
  assert.equal((await interacSigned(signedMail(), async () => { throw new Error('dns'); })).ok, false);
});

test('REQ-1354: only an automatic deposit counts as money in the account', () => {
  assert.equal(isDeposited("Interac e-Transfer: You've received $10.00 from parth and it has been automatically deposited."), true);
  assert.equal(isDeposited('Interac e-Transfer: parth sent you $10.00. Deposit your money'), false);
  assert.equal(isDeposited('INTERAC e-Transfer: You sent $50.00 to Jane and it has been automatically deposited'), false);
});
