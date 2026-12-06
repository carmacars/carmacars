// read only: Twilio subaccounts and the phone numbers of each (area code and last 4 digits only)
const sid = (process.env.TWILIO_ACCOUNT_SID ?? '').trim(), tok = (process.env.TWILIO_AUTH_TOKEN ?? '').trim();
const auth = { authorization: `Basic ${Buffer.from(`${sid}:${tok}`).toString('base64')}` };
const mask = (n) => String(n ?? '').replace(/^(\+1\d{3})\d{3}(\d{4})$/, '$1***$2');
const get = async (u) => (await fetch(`https://api.twilio.com/2010-04-01${u}`, { headers: auth })).json();
const accts = (await get('/Accounts.json?PageSize=50')).accounts ?? [];
console.log('accounts', accts.map((a) => ({ name: a.friendly_name, status: a.status, main: a.sid === sid })));
for (const a of accts) {
  const n = await get(`/Accounts/${a.sid}/IncomingPhoneNumbers.json?PageSize=50`);
  const c = await get(`/Accounts/${a.sid}/OutgoingCallerIds.json?PageSize=50`);
  console.log(a.friendly_name, 'numbers', (n.incoming_phone_numbers ?? []).map((x) => ({ n: mask(x.phone_number), voice_url: x.voice_url })), 'callerIds', (c.outgoing_caller_ids ?? []).map((x) => mask(x.phone_number)));
}
// run 2
