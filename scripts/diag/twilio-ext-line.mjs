// REQ-729: buys the ONE Twilio number the Quo extension option forwards to (Abbas approved Dec 6, about US$1.15 a month).
// Price must be at most US$3 a month. Idempotent: reuses a number named "CarmaCars extensions line".
const sid = (process.env.TWILIO_ACCOUNT_SID ?? '').trim(), tok = (process.env.TWILIO_AUTH_TOKEN ?? '').trim();
const h = { authorization: `Basic ${Buffer.from(`${sid}:${tok}`).toString('base64')}` };
const api = `https://api.twilio.com/2010-04-01/Accounts/${sid}`;
const j = async (u, o = {}) => { const r = await fetch(u, { ...o, headers: { ...h, ...(o.headers ?? {}) } }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
const voice = 'https://carmacars.ca/api/webhooks/twilio/incoming';
const have = (await j(`${api}/IncomingPhoneNumbers.json?FriendlyName=${encodeURIComponent('CarmaCars extensions line')}`)).j.incoming_phone_numbers ?? [];
let num = have[0];
if (!num) {
  const p = await j('https://pricing.twilio.com/v1/PhoneNumbers/Countries/CA');
  const local = (p.j.phone_number_prices ?? []).find((x) => x.number_type === 'local');
  console.log('price', JSON.stringify({ http: p.s, local }));
  if (!local || Number(local.current_price ?? local.base_price) > 3) { console.log('REFUSED: price unknown or above 3 a month'); process.exit(1); }
  let av = [];
  for (const q of ['AreaCode=647', 'AreaCode=416', 'AreaCode=437', 'AreaCode=289', 'AreaCode=905', 'InRegion=ON', '']) {
    const r0 = await j(`${api}/AvailablePhoneNumbers/CA/Local.json?${q}&PageSize=5`);
    av = r0.j.available_phone_numbers ?? [];
    console.log('available', q || 'any', r0.s, av.length, r0.j.message ?? '');
    if (av.length) break;
  }
  if (!av.length) process.exit(1);
  const r = await j(`${api}/IncomingPhoneNumbers.json`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ PhoneNumber: av[0].phone_number, VoiceUrl: voice, VoiceMethod: 'POST', FriendlyName: 'CarmaCars extensions line' }) });
  console.log('buy', r.s, r.j.message ?? 'ok');
  num = r.j;
  if (r.s === 401 || !num.sid) {
    // Canada needs an approved Trust Hub profile; a US local number does not
    const pu = (await j('https://pricing.twilio.com/v1/PhoneNumbers/Countries/US')).j.phone_number_prices?.find((x) => x.number_type === 'local');
    console.log('us price', JSON.stringify(pu));
    if (!pu || Number(pu.current_price ?? pu.base_price) > 3) process.exit(1);
    const us = (await j(`${api}/AvailablePhoneNumbers/US/Local.json?AreaCode=716&VoiceEnabled=true&PageSize=5`)).j.available_phone_numbers ?? [];
    console.log('us available', us.length);
    if (!us.length) process.exit(1);
    const r2 = await j(`${api}/IncomingPhoneNumbers.json`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ PhoneNumber: us[0].phone_number, VoiceUrl: voice, VoiceMethod: 'POST', FriendlyName: 'CarmaCars extensions line' }) });
    console.log('buy us', r2.s, r2.j.message ?? 'ok');
    num = r2.j;
  }
} else if (num.voice_url !== voice) {
  await j(`${api}/IncomingPhoneNumbers/${num.sid}.json`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ VoiceUrl: voice, VoiceMethod: 'POST' }) });
}
console.log('NUMBER', num?.phone_number, 'voice', voice);
