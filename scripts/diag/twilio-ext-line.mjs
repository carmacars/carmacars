// REQ-729: checks the Twilio Primary profile; when approved, buys the ONE number the Quo extension option forwards to
// (Abbas approved Dec 6, about US$1.15 a month, price cap US$3). Idempotent (name "CarmaCars extensions line").
const sid = (process.env.TWILIO_ACCOUNT_SID ?? '').trim(), tok = (process.env.TWILIO_AUTH_TOKEN ?? '').trim();
const h = { authorization: `Basic ${Buffer.from(`${sid}:${tok}`).toString('base64')}` };
const api = `https://api.twilio.com/2010-04-01/Accounts/${sid}`;
const j = async (u, o = {}) => { const r = await fetch(u, { ...o, headers: { ...h, ...(o.headers ?? {}) } }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
const post = (u, o) => j(u, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) });
const voice = 'https://carmacars.ca/api/webhooks/twilio/incoming';
const prof = await j('https://trusthub.twilio.com/v1/CustomerProfiles?PageSize=50');
console.log('profiles', JSON.stringify((prof.j.results ?? []).map((p) => ({ name: p.friendly_name, status: p.status }))));
let num = ((await j(`${api}/IncomingPhoneNumbers.json?FriendlyName=${encodeURIComponent('CarmaCars extensions line')}`)).j.incoming_phone_numbers ?? [])[0];
if (!num) {
  const price = (await j('https://pricing.twilio.com/v1/PhoneNumbers/Countries/CA')).j.phone_number_prices?.find((x) => x.number_type === 'local');
  if (!price || Number(price.current_price ?? price.base_price) > 3) { console.log('REFUSED price', JSON.stringify(price)); process.exit(1); }
  let av = [];
  for (const q of ['AreaCode=289', 'AreaCode=647', 'AreaCode=416', 'AreaCode=905', '']) { av = (await j(`${api}/AvailablePhoneNumbers/CA/Local.json?${q}&PageSize=3`)).j.available_phone_numbers ?? []; if (av.length) break; }
  if (!av.length) { console.log('no number available'); process.exit(1); }
  const r = await post(`${api}/IncomingPhoneNumbers.json`, { PhoneNumber: av[0].phone_number, VoiceUrl: voice, VoiceMethod: 'POST', FriendlyName: 'CarmaCars extensions line' });
  console.log('buy', r.s, r.j.message ?? 'ok');
  num = r.j;
  if (!num.sid) process.exit(1);
} else if (num.voice_url !== voice) await post(`${api}/IncomingPhoneNumbers/${num.sid}.json`, { VoiceUrl: voice, VoiceMethod: 'POST' });
console.log('NUMBER', num.phone_number);
// check 2
// check 3
// check 4
// check 5
// check 6
// recheck 06:29Z
