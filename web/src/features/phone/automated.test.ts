import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAutomated, isCodeText, isMachineSender } from './automated.ts';

test('code texts are automated', () => {
  for (const t of ['123456', 'G-482910', 'Your Airwallex verification code is 482910', 'Your Google verification code is 482910. Do not share it.',
    '482910 is your Apple ID Code. Don\'t share it with anyone.', 'Use code 318-204 to log in. Expires in 10 minutes', 'Your one-time passcode: 5521', 'Your RBC security code is 123456',
    '123456 is your OTP for Example Pay', 'Use 482910 to verify your account', 'Your OTP: 5521', 'Votre code de vérification : 482910', 'The code for your Example login is 482910', '<#> Enter 4829 to sign in'])
    assert.equal(isCodeText(t), true, t);
});
test('real messages are not code texts', () => {
  for (const t of ['Hi, is the Civic available on Friday?', 'My unit number is 1204 and I need a car', 'Can I pick up at 4:30 pm? Booking CC-10482', 'Thanks!', 'Rental 10819 ends tomorrow, can I extend?',
    'Enter CC-10482 to confirm my booking please, unit 1204', 'My budget is 1500 and I want to use it to book a car',
    'Use my card ending 4242 to confirm', 'Can I enter 2500 as the deposit to confirm?', 'I drive a G-5500, can you fix it?', 'G-2024 Mercedes', ''])
    assert.equal(isCodeText(t), false, t);
});
test('machine senders', () => {
  assert.equal(isMachineSender('22395'), true);
  assert.equal(isMachineSender('AIRWALLEX'), true);
  assert.equal(isMachineSender('+14165550123'), false);
  assert.equal(isMachineSender('no-reply@accounts.google.com'), true);
  assert.equal(isMachineSender('noreply@airwallex.com'), true);
  assert.equal(isMachineSender('alerts@bank.ca'), true);
  assert.equal(isMachineSender('Sam <sam@gmail.com>'), false);
});
test('a known person is never automated', () => {
  assert.equal(isAutomated('+14165550123', '123456', true), false);
  assert.equal(isAutomated('+14165550123', '123456'), true);
});
