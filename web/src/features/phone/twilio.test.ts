import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { bridgeTwiml, callToken, dialOutcome, extGatherTwiml, extNext, extPhoneTwiml, extScreenTwiml, extVoicemailTwiml, hangupTwiml, mainLineTwiml, identityUser, noAnswerTwiml, recordingKey, recordingReady, recordingUrls, ringBrowsersTwiml, signedUrlCandidates, staffIdentity, startCallForm, toE164,
  twilioReady, twilioSignature, verifyCallToken, verifyTwilioSignature, voiceAccessToken, voicemailKey } from './twilio.ts';

// Twilio's documented scheme, computed here independently with Node's own HMAC: the full URL, then each POST parameter
// sorted by name, each name followed by its value; HMAC-SHA1 with the Auth Token; base64.
const TOKEN = '12345';
const URL_ = 'https://mycompany.example.test/myapp.php?foo=1&bar=2';
const PARAMS = { CallSid: 'CA1234567890ABCDE', Caller: '+12349013030', Digits: '1234', From: '+12349013030', To: '+18005551212' };
const nodeSig = (token: string, url: string, p: Record<string, string>) =>
  createHmac('sha1', token).update(url + Object.keys(p).sort().map((k) => k + p[k]).join('')).digest('base64');

test('signature: the same as the documented scheme', async () => {
  assert.equal(await twilioSignature(TOKEN, URL_, PARAMS), nodeSig(TOKEN, URL_, PARAMS));
});

test('signature: the parameters are sorted by name, whatever order they came in', async () => {
  const shuffled = { To: PARAMS.To, Digits: PARAMS.Digits, CallSid: PARAMS.CallSid, From: PARAMS.From, Caller: PARAMS.Caller };
  assert.equal(await twilioSignature(TOKEN, URL_, shuffled), await twilioSignature(TOKEN, URL_, PARAMS));
});

test('signature check: a good one passes; a changed parameter, URL or token fails; no token or no header fails closed', async () => {
  const good = nodeSig(TOKEN, URL_, PARAMS);
  assert.equal(await verifyTwilioSignature(TOKEN, URL_, PARAMS, good), true);
  assert.equal(await verifyTwilioSignature(TOKEN, URL_, { ...PARAMS, Digits: '1235' }, good), false);
  assert.equal(await verifyTwilioSignature(TOKEN, URL_ + '&x=1', PARAMS, good), false);
  assert.equal(await verifyTwilioSignature('54321', URL_, PARAMS, good), false);
  assert.equal(await verifyTwilioSignature(null, URL_, PARAMS, good), false);
  assert.equal(await verifyTwilioSignature(TOKEN, URL_, PARAMS, null), false);
});

test('our call token: made from the call id and the secret only', async () => {
  const t = await callToken('a-server-secret', '1b2c3d4e-0000-4000-8000-000000000001');
  assert.match(t, /^[0-9a-f]{40}$/);
  assert.equal(await verifyCallToken('a-server-secret', '1b2c3d4e-0000-4000-8000-000000000001', t), true);
  assert.equal(await verifyCallToken('a-server-secret', '1b2c3d4e-0000-4000-8000-000000000002', t), false);
  assert.equal(await verifyCallToken('another-secret', '1b2c3d4e-0000-4000-8000-000000000001', t), false);
  assert.equal(await verifyCallToken(undefined, '1b2c3d4e-0000-4000-8000-000000000001', t), false);
});

test('TwiML: a short message, then the customer with the CarmaCars number as caller ID', () => {
  const x = bridgeTwiml({ to: '+16475550199', callerId: '+16475550100', actionUrl: 'https://carmacars.example.test/api/webhooks/twilio/dial?id=1&t=abc', say: 'Connecting you to R & D.' });
  assert.equal(x, '<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="alice" language="en-CA">Connecting you to R &amp; D.</Say>'
    + '<Dial callerId="+16475550100" timeout="30" answerOnBridge="true" action="https://carmacars.example.test/api/webhooks/twilio/dial?id=1&amp;t=abc" method="POST">'
    + '<Number>+16475550199</Number></Dial></Response>');
});

test('TwiML: refuses a number that is not E.164 (nothing typed reaches the dial)', () => {
  assert.throws(() => bridgeTwiml({ to: '647 555 0199', callerId: '+16475550100', actionUrl: 'https://x.example.test/' }), /E\.164/);
  assert.throws(() => bridgeTwiml({ to: '+16475550199</Number><Number>+19005550000', callerId: '+16475550100', actionUrl: 'https://x.example.test/' }), /E\.164/);
  assert.throws(() => bridgeTwiml({ to: '+16475550199', callerId: 'CarmaCars', actionUrl: 'https://x.example.test/' }), /caller ID/);
});

test('TwiML: hang up, with or without words', () => {
  assert.equal(hangupTwiml(), '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
  assert.match(hangupTwiml('Goodbye <now>'), /<Say[^>]*>Goodbye &lt;now&gt;<\/Say><Hangup\/>/);
});

test('the REST call: rings the staff cell from our number, with the status events', () => {
  const f = startCallForm({ staffNumber: '+16475550161', callerId: '+16475550100', voiceUrl: 'https://x.example.test/v', statusUrl: 'https://x.example.test/s' });
  assert.equal(f.get('To'), '+16475550161');
  assert.equal(f.get('From'), '+16475550100');
  assert.deepEqual(f.getAll('StatusCallbackEvent'), ['initiated', 'answered', 'completed']);
  assert.equal(f.get('Timeout'), '25');
});

test('ready: names the missing secrets, checks the account SID', () => {
  // r44: the Auth Token is required (every webhook is signed), and each value is checked for its form
  assert.deepEqual(twilioReady({}), { ready: false, why: 'Calling from the site is not set up yet (TWILIO_ACCOUNT_SID, TWILIO_API_KEY, TWILIO_API_SECRET, TWILIO_AUTH_TOKEN not saved).' });
  const good = { accountSid: 'AC' + '0'.repeat(32), apiKey: 'SK' + 'a'.repeat(32), apiSecret: 's', authToken: 't' };
  assert.equal(twilioReady({ ...good, accountSid: 'xx' }).ready, false);
  assert.match((twilioReady({ ...good, apiKey: 'AC' + '0'.repeat(32) }) as { why: string }).why, /TWILIO_API_KEY/);
  assert.equal(twilioReady({ ...good, authToken: undefined }).ready, false);
  assert.match((twilioReady({ ...good, callerId: 'the office' }) as { why: string }).why, /TWILIO_CALLER_ID/);
  assert.equal(twilioReady(good).ready, true);
  assert.equal(twilioReady({ ...good, callerId: '289-555-0123' }).ready, true);
});

test('outcome words', () => {
  assert.equal(dialOutcome('completed'), 'connected');
  assert.equal(dialOutcome('no-answer'), 'no answer');
  assert.equal(dialOutcome('failed'), 'did not connect');
});

// 1880: the recording of the customer leg and its callback
test('recording: the Dial records the customer leg and posts to the recording webhook', () => {
  const x = bridgeTwiml({ to: '+16475550199', callerId: '+16475550100', actionUrl: 'https://carmacars.example.test/api/webhooks/twilio/dial?id=1&t=abc',
    recordingUrl: 'https://carmacars.example.test/api/webhooks/twilio/recording?id=1&t=abc' });
  assert.match(x, / record="record-from-answer-dual" /);
  assert.match(x, /recordingStatusCallback="https:\/\/carmacars\.example\.test\/api\/webhooks\/twilio\/recording\?id=1&amp;t=abc"/);
  assert.match(x, /recordingStatusCallbackEvent="completed"/);
  assert.doesNotMatch(bridgeTwiml({ to: '+16475550199', callerId: '+16475550100', actionUrl: 'https://x.example.test/d' }), /record=/);
});
test('recording webhook: the signature covers the recording callback\'s parameters, and the per-call token is bound to the call', async () => {
  const url = 'https://carmacars.example.test/api/webhooks/twilio/recording?id=0b8f6a52-6c1e-4c3b-9d7e-2a1f3c4d5e6f&t=abc';
  const p = { AccountSid: 'AC' + '0'.repeat(32), CallSid: 'CA' + '1'.repeat(32), RecordingSid: 'RE' + 'a'.repeat(32), RecordingStatus: 'completed', RecordingDuration: '42', RecordingChannels: '2' };
  const sig = nodeSig(TOKEN, url, p);
  assert.equal(await verifyTwilioSignature(TOKEN, url, p, sig), true);
  assert.equal(await verifyTwilioSignature(TOKEN, url, { ...p, RecordingSid: 'RE' + 'b'.repeat(32) }, sig), false, 'another recording');
  assert.equal(await verifyTwilioSignature(TOKEN, url.replace('recording', 'dial'), p, sig), false, 'another webhook');
  assert.equal(await verifyTwilioSignature(null, url, p, sig), false, 'no token: closed');
  const id = '0b8f6a52-6c1e-4c3b-9d7e-2a1f3c4d5e6f';
  const t = await callToken('secret-1', id);
  assert.equal(await verifyCallToken('secret-1', id, t), true);
  assert.equal(await verifyCallToken('secret-1', id.replace('0b', '1b'), t), false, 'token of another call');
  assert.equal(await verifyCallToken('secret-2', id, t), false, 'another secret');
  assert.equal(await verifyCallToken('secret-1', id, null), false, 'no token');
});
test('recording: only a completed recording with a real SID is copied; its URLs and our key', () => {
  assert.deepEqual(recordingReady({ RecordingSid: 'RE' + 'a'.repeat(32), RecordingStatus: 'completed', RecordingDuration: '42' }), { sid: 'RE' + 'a'.repeat(32), seconds: 42 });
  assert.equal(recordingReady({ RecordingSid: 'RE' + 'a'.repeat(32), RecordingStatus: 'failed' }), null);
  assert.equal(recordingReady({ RecordingSid: '../../x', RecordingStatus: 'completed' }), null);
  const u = recordingUrls('AC' + '0'.repeat(32), 'RE' + 'a'.repeat(32));
  assert.equal(u.audio, `https://api.twilio.com/2010-04-01/Accounts/AC${'0'.repeat(32)}/Recordings/RE${'a'.repeat(32)}.mp3`);
  assert.ok(u.resource.endsWith('.json'));
  assert.equal(recordingKey('0B8F6A52-6C1E-4C3B-9D7E-2A1F3C4D5E6F'), 'calls/twilio/0b8f6a52-6c1e-4c3b-9d7e-2a1f3c4d5e6f.mp3');
  assert.throws(() => recordingKey('../x'));
});

// ================================================================ r44 (2790): calls in the browser

test('E.164: typed any way; not a number is null', () => {
  assert.equal(toE164('+1 (289) 555-0123'), '+12895550123');
  assert.equal(toE164('289-555-0123'), '+12895550123');
  assert.equal(toE164('12895550123'), '+12895550123');
  assert.equal(toE164('+63 917 555 0123'), '+639175550123');
  assert.equal(toE164('555-0123'), null);
  assert.equal(toE164('call me'), null);
  assert.equal(toE164(''), null);
});

test('identity: made from the user id only, and read back', () => {
  const id = '1b2c3d4e-0000-4000-8000-000000000001';
  const ident = staffIdentity(id);
  assert.match(ident, /^staff_[0-9a-f]{32}$/);
  assert.equal(identityUser(`client:${ident}`), id);
  assert.equal(identityUser(ident), id);
  assert.equal(identityUser('client:someone'), null);
  assert.equal(identityUser('+14165550100'), null);
  assert.throws(() => staffIdentity('not-an-id'));
});

test('access token: Twilio\'s JWT, signed HS256 with the API key secret, with the Voice grant', async () => {
  const t = await voiceAccessToken({ accountSid: 'AC' + '1'.repeat(32), apiKey: 'SK' + '2'.repeat(32), apiSecret: 'the-secret', appSid: 'AP' + '3'.repeat(32), identity: 'staff_' + 'a'.repeat(32), ring: true, ttlSeconds: 3600, now: 1_700_000_000_000 });
  const [h, p, s] = t.split('.');
  const dec = (x: string) => JSON.parse(Buffer.from(x, 'base64url').toString('utf8'));
  assert.deepEqual(dec(h!), { alg: 'HS256', typ: 'JWT', cty: 'twilio-fpa;v=1' });
  const body = dec(p!);
  assert.equal(body.iss, 'SK' + '2'.repeat(32));
  assert.equal(body.sub, 'AC' + '1'.repeat(32));
  assert.equal(body.exp - body.iat, 3600);
  assert.deepEqual(body.grants, { identity: 'staff_' + 'a'.repeat(32), voice: { outgoing: { application_sid: 'AP' + '3'.repeat(32) }, incoming: { allow: true } } });
  assert.equal(s, createHmac('sha256', 'the-secret').update(`${h}.${p}`).digest('base64url'));
  const quiet = await voiceAccessToken({ accountSid: 'AC' + '1'.repeat(32), apiKey: 'SK' + '2'.repeat(32), apiSecret: 'x', appSid: 'AP' + '3'.repeat(32), identity: 'staff_' + 'b'.repeat(32), ring: false });
  assert.equal(dec(quiet.split('.')[1]!).grants.voice.incoming, undefined, 'a person who does not ring gets no incoming grant');
});

test('ring the browsers: each shown the caller as they may see them, at most 10, never a bad identity', () => {
  const ring = Array.from({ length: 12 }, (_, i) => ({ identity: 'staff_' + String(i).padStart(32, '0'), who: i === 0 ? 'Jane <Doe>' : '(647) •••-••00' }));
  const x = ringBrowsersTwiml({ ring: [...ring, { identity: 'client:evil"', who: 'x' }], callerId: '+12895550123', actionUrl: 'https://carmacars.example.test/api/webhooks/twilio/ring-end', timeoutSeconds: 25 });
  assert.equal((x.match(/<Client>/g) ?? []).length, 10);
  assert.match(x, /callerId="\+12895550123"/);
  assert.match(x, /<Parameter name="who" value="Jane &lt;Doe&gt;"\/>/);
  assert.doesNotMatch(x, /evil/);
  assert.throws(() => ringBrowsersTwiml({ ring: [], callerId: null, actionUrl: 'https://x.example.test' }));
});

test('nobody answered: the message, or a forward to the number set (never anything else)', () => {
  assert.match(noAnswerTwiml({ message: 'We will call you back.' }), /<Say[^>]*>We will call you back\.<\/Say><Hangup\/>/);
  assert.match(noAnswerTwiml({ forwardTo: '+16475550100', callerId: '+14165550111' }), /<Dial callerId="\+14165550111"[^>]*><Number>\+16475550100<\/Number><\/Dial>/);
  assert.match(noAnswerTwiml({ forwardTo: 'my cell', callerId: '+14165550111' }), /<Hangup\/>/);
});

test('signed address: the site\'s own https address first, then the host it came to; never http', () => {
  assert.deepEqual(signedUrlCandidates('https://carmacars.example.test/', 'http://internal:8787/api/webhooks/twilio/incoming?a=1', 'carmacars.example.test'),
    ['https://carmacars.example.test/api/webhooks/twilio/incoming?a=1']);
  assert.deepEqual(signedUrlCandidates('https://carmacars.example.test', 'http://x/api/webhooks/twilio/client', 'www.carmacars.example.test'),
    ['https://carmacars.example.test/api/webhooks/twilio/client', 'https://www.carmacars.example.test/api/webhooks/twilio/client']);
  assert.equal(signedUrlCandidates('https://a.example.test', 'http://x/p', 'bad host/\\').length, 1);
});

// ================================================================ r48 CM: Test call
test('r48 CM: the account check names the failing step and the button', async () => {
  const { accountProblem, balanceProblem, callerIdProblem, appUrlProblem } = await import('./twilio.ts');
  assert.equal(accountProblem(401, { code: 20003, message: 'Authenticate' }).ok, false);
  assert.match(accountProblem(401, { code: 20003, message: 'Authenticate' }).fix ?? '', /API keys/);
  assert.match(accountProblem(200, { status: 'suspended', type: 'Full' }).detail, /suspended/);
  assert.match(accountProblem(200, { status: 'active', type: 'Trial' }).fix ?? '', /Upgrade/);
  assert.equal(accountProblem(200, { status: 'active', type: 'Full' }).ok, true);
  assert.equal(balanceProblem(200, { balance: '0.12', currency: 'USD' }).ok, false);
  assert.match(balanceProblem(200, { balance: '0.12', currency: 'USD' }).fix ?? '', /Add funds/);
  assert.equal(balanceProblem(401, null).ok, true, 'a balance the key cannot read is not a failure by itself');
  assert.equal(callerIdProblem('+12893125991', [], ['+12893125991']).ok, true);
  assert.equal(callerIdProblem('+12893125991', ['+12893125991'], []).ok, true);
  const bad = callerIdProblem('+12893125991', ['+16475550000'], []);
  assert.equal(bad.ok, false);
  assert.match(bad.fix ?? '', /Verified Caller IDs.*\+12893125991/);
  assert.equal(callerIdProblem(null, [], []).ok, false);
  assert.equal(appUrlProblem('https://carmacars.ca/api/webhooks/twilio/client', 'https://carmacars.ca/api/webhooks/twilio/client').ok, true);
  assert.match(appUrlProblem('https://new.carmacars.ca/api/webhooks/twilio/client', 'https://carmacars.ca/api/webhooks/twilio/client').detail, /new\.carmacars\.ca/);
});

test('r48 CM: the test call token is this person\'s, for 10 minutes; its TwiML dials nobody', async () => {
  const { testCallToken, verifyTestCallToken, testCallTwiml } = await import('./twilio.ts');
  const u = '11111111-2222-3333-4444-555555555555', now = Date.UTC(2026, 10, 20, 12, 0, 0);
  const t = await testCallToken('secret', u, now);
  assert.equal(await verifyTestCallToken('secret', u, t, now), true);
  assert.equal(await verifyTestCallToken('secret', u, t, now + 9 * 60_000), true);
  assert.equal(await verifyTestCallToken('secret', u, t, now + 25 * 60_000), false, 'expired');
  assert.equal(await verifyTestCallToken('secret', '11111111-2222-3333-4444-555555555556', t, now), false, 'another person');
  assert.equal(await verifyTestCallToken('other', u, t, now), false, 'another secret');
  assert.equal(await verifyTestCallToken('secret', u, null, now), false);
  assert.doesNotMatch(testCallTwiml(), /<Dial|<Number|record/);
  assert.match(testCallTwiml(), /<Hangup\/>/);
});

test('r48 CM: a Voice SDK error is named with its code', async () => {
  const { voiceErrorText } = await import('./twilio.ts');
  assert.match(voiceErrorText({ code: 20101 }), /token \(20101\)/);
  assert.match(voiceErrorText({ code: 31002 }), /call handler \(31002\)/);
  // REQ-715: an HTTP error with no message of its own is named, with its code
  const { httpReason } = await import('./twilio.ts');
  assert.match(httpReason(504, 'The call did not start'), /^The call did not start: the server is busy or down \(504\)/);
  assert.match(httpReason(403, 'The phone could not start'), /refused it \(403\)/);
  assert.match(httpReason(400, 'The phone could not start'), /\(400\)/);
  assert.match(voiceErrorText({ code: 31401 }), /microphone/);
  assert.match(voiceErrorText({ code: 18, message: 'The operation is insecure.' }), /Reload the page/, 'REQ-1172');
  assert.match(voiceErrorText({ code: 12345 }), /\(12345\)/);
  assert.match(voiceErrorText(null), /did not go through/);
});

// 5521 (REQ-543, REQ-544, REQ-729): staff extensions
test('the business number asks for an extension, and rings as before when none is entered', () => {
  const x = extGatherTwiml({ prompt: 'Enter the extension & wait', actionUrl: 'https://carmacars.ca/api/webhooks/twilio/ext', noInputUrl: 'https://carmacars.ca/api/webhooks/twilio/incoming?ext=none' });
  assert.match(x, /<Gather input="dtmf" timeout="5" finishOnKey="#" action="https:\/\/carmacars\.ca\/api\/webhooks\/twilio\/ext" method="POST"><Say[^>]*>Enter the extension &amp; wait<\/Say><\/Gather>/);
  assert.match(x, /<Redirect method="POST">https:\/\/carmacars\.ca\/api\/webhooks\/twilio\/incoming\?ext=none<\/Redirect><\/Response>$/);
});

test('an unanswered extension: the greeting and a voicemail, never another call leg (REQ-544)', () => {
  const x = extVoicemailTwiml({ greeting: 'Hello, thank you for calling my extension. My name is Sam Test, Sales at CarmaCars.', recordingUrl: 'https://carmacars.ca/api/webhooks/twilio/ext-vm?ext=12', doneUrl: 'https://carmacars.ca/api/webhooks/twilio/ext-vm-done' });
  assert.match(x, /^<\?xml[^>]*><Response><Say[^>]*>Hello, thank you for calling my extension\. My name is Sam Test, Sales at CarmaCars\.<\/Say><Record maxLength="120"/);
  assert.match(x, /recordingStatusCallback="https:\/\/carmacars\.ca\/api\/webhooks\/twilio\/ext-vm\?ext=12"/);
  assert.doesNotMatch(x, /<Dial|<Number|<Client|<Redirect/);
});

test('a voicemail is kept under its own id', () => {
  assert.equal(voicemailKey('0F8FAD5B-D9CB-469F-A165-70867728950E'), 'calls/voicemail/0f8fad5b-d9cb-469f-a165-70867728950e.mp3');
  assert.throws(() => voicemailKey('../x'));
});

// REQ-1499 (Dec 31 2026): extension calls went straight to voicemail because nobody had the portal open
test('an extension rings the portal and the app, then that person\'s phone, then voicemail', () => {
  const portal = { leg: 'portal', callStatus: 'in-progress', accepted: false, phone: '+14165550188' } as const;
  assert.equal(extNext({ ...portal, dialStatus: 'no-answer' }), 'phone');
  assert.equal(extNext({ ...portal, dialStatus: 'failed' }), 'phone');
  assert.equal(extNext({ ...portal, dialStatus: 'completed' }), 'done');
  assert.equal(extNext({ ...portal, dialStatus: 'busy' }), 'voicemail'); // declined, or on another call
  assert.equal(extNext({ ...portal, dialStatus: 'no-answer', phone: null }), 'voicemail');
  assert.equal(extNext({ ...portal, dialStatus: 'canceled', callStatus: 'completed' }), 'hung_up');
  const phone = { ...portal, leg: 'phone' } as const;
  assert.equal(extNext({ ...phone, dialStatus: 'completed', accepted: true }), 'done');
  assert.equal(extNext({ ...phone, dialStatus: 'completed' }), 'voicemail'); // a carrier's voicemail picked up: nobody pressed 1
  assert.equal(extNext({ ...phone, dialStatus: 'no-answer' }), 'voicemail'); // never a third ring, never the main line (REQ-544)
  const u = 'https://carmacars.ca/api/webhooks/twilio/';
  const x = extPhoneTwiml({ phone: '+14165550188', callerId: '+16475550100', actionUrl: `${u}ext-end?ext=12&leg=phone`, screenUrl: `${u}ext-screen?ext=12`, ringingUrl: `${u}ring-answer?leg=phone` });
  assert.match(x, /<Dial timeout="20" answerOnBridge="true" callerId="\+16475550100" action="[^"]*ext-end\?ext=12&amp;leg=phone"/);
  assert.match(x, /<Number url="[^"]*ext-screen\?ext=12" method="POST" statusCallbackEvent="ringing"[^>]*>\+14165550188<\/Number><\/Dial><\/Response>$/);
  assert.throws(() => extPhoneTwiml({ phone: '911', callerId: '+16475550100', actionUrl: u, screenUrl: u, ringingUrl: u }));
  assert.match(extScreenTwiml(`${u}ext-accept`), /<Gather input="dtmf" numDigits="1"[^>]*><Say[^>]*>CarmaCars call on your extension\. Press 1 to take it\.<\/Say>.*<\/Gather><Hangup\/>/);
  assert.match(ringBrowsersTwiml({ ring: [{ identity: `staff_${'a'.repeat(32)}`, who: 'Sam' }], callerId: null, actionUrl: u, answeredUrl: u, ringing: true }), /statusCallbackEvent="ringing answered"/);
});

// REQ-766 (Dec 4): no extension entered on the Twilio line: the Quo main line, no staff browser
test('a caller with no extension goes to the Quo main line', () => {
  const t = mainLineTwiml({ mainLine: '+16475550100', callerId: '+14165550111', ours: '+16475550199', actionUrl: 'https://x.test/api/webhooks/twilio/ring-end' });
  assert.match(t ?? '', /<Dial callerId="\+14165550111" timeout="60" action="https:\/\/x\.test\/api\/webhooks\/twilio\/ring-end" method="POST"><Number>\+16475550100<\/Number><\/Dial>/);
  assert.doesNotMatch(t ?? '', /<Client/, 'no staff browser rings');
  assert.match(mainLineTwiml({ mainLine: '+16475550100', callerId: 'anonymous', ours: '+16475550199', actionUrl: 'u' }) ?? '', /callerId="\+16475550199"/, 'a hidden caller shows our number');
  assert.equal(mainLineTwiml({ mainLine: '+16475550199', callerId: '+14165550111', ours: '+16475550199', actionUrl: 'u' }), null, 'never back to the same line');
  assert.equal(mainLineTwiml({ mainLine: null, callerId: '+14165550111', ours: '+16475550199', actionUrl: 'u' }), null);
});
