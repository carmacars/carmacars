// REQ-729: files CarmaCars' Twilio Trust Hub Primary Customer Profile (business) so Twilio will sell a phone number.
// Abbas approved it on Dec 6 (decision card). Idempotent: reuses the profile named "CarmaCars primary profile".
// Prints sids, statuses and Twilio's error texts only; never the personal or business values.
const sid = (process.env.TWILIO_ACCOUNT_SID ?? '').trim(), tok = (process.env.TWILIO_AUTH_TOKEN ?? '').trim();
const auth = { authorization: `Basic ${Buffer.from(`${sid}:${tok}`).toString('base64')}` };
const TH = 'https://trusthub.twilio.com/v1';
const form = (o) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
const call = async (url, method = 'GET', body) => { const r = await fetch(url, { method, headers: { ...auth, ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: body ? form(body) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
let POLICY = '';
for (let u = `${TH}/Policies?PageSize=50`; u;) { const r = await call(u); const hit = (r.j.results ?? []).find((x) => /^primary customer profile$/i.test(x.friendly_name ?? '') || /primary customer profile of type business/i.test(x.friendly_name ?? '')); if (hit) { POLICY = hit.sid; console.log('primary policy', hit.friendly_name); break; } u = r.j.meta?.next_page_url ?? null; }
if (!POLICY) { console.log('no primary business policy found'); process.exit(1); }
const findBy = async (path, name) => { const r = await call(`${TH}/${path}?PageSize=50`); return (r.j.results ?? []).find((x) => x.friendly_name === name); };
const say = (k, r) => console.log(k, r.s, r.j.sid ?? '', r.j.status ?? '', r.j.code ? `code ${r.j.code}: ${r.j.message}` : '');

const list = await call(`${TH}/CustomerProfiles?PageSize=50`);
let profile = (list.j.results ?? []).find((p) => p.friendly_name === 'CarmaCars primary profile');
if (profile) {
  console.log('existing profile', profile.sid, profile.status);
  const ev = await call(`${TH}/CustomerProfiles/${profile.sid}/Evaluations`);
  console.log('evaluations', ev.s, JSON.stringify((ev.j.results ?? []).slice(0, 1).map((x) => ({ status: x.status, results: (x.results ?? []).filter((r) => r.passed === false).map((r) => ({ f: r.friendly_name, fields: (r.fields ?? []).filter((f) => !f.passed).map((f) => `${f.object_field}: ${f.failure_reason}`) })) }))));
  process.exit(0);
}
const pol = await call(`${TH}/Policies/${POLICY}`);
console.log('policy', pol.s, pol.j.friendly_name ?? pol.j.message);
if (pol.s !== 200) process.exit(1);

const biz = (await findBy('EndUsers', 'CarmaCars business')) ? { s: 200, j: await findBy('EndUsers', 'CarmaCars business') } : await call(`${TH}/EndUsers`, 'POST', { FriendlyName: 'CarmaCars business', Type: 'customer_profile_business_information', Attributes: {
  business_name: '18122211 Canada Inc.', business_identity: 'direct_customer', business_type: 'Corporation', business_industry: 'AUTOMOTIVE',
  business_registration_identifier: 'DUNS', business_registration_number: '249196312', business_regions_of_operation: 'USA_AND_CANADA',
  website_url: 'https://carmacars.ca', social_media_profile_urls: '' } });
say('business end user', biz);
const rep = (await findBy('EndUsers', 'CarmaCars authorized rep')) ? { s: 200, j: await findBy('EndUsers', 'CarmaCars authorized rep') } : await call(`${TH}/EndUsers`, 'POST', { FriendlyName: 'CarmaCars authorized rep', Type: 'authorized_representative_1', Attributes: {
  first_name: 'Abbas', last_name: 'Al-Mashita', email: 'rent@carmacars.ca', phone_number: '+12893125991', business_title: 'Director', job_position: 'Director' } });
say('rep end user', rep);
const existingAddr = ((await call(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Addresses.json?FriendlyName=CarmaCars%20address`)).j.addresses ?? [])[0];
const addr = existingAddr ? { s: 200, j: existingAddr } : await call(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Addresses.json`, 'POST', { CustomerName: '18122211 Canada Inc.', Street: '2967 Dundas St W, Unit 208B', City: 'Toronto', Region: 'ON', PostalCode: 'M6P 1Z2', IsoCountry: 'CA', FriendlyName: 'CarmaCars address' });
say('address', addr);
const doc = (await findBy('SupportingDocuments', 'CarmaCars business address')) ? { s: 200, j: await findBy('SupportingDocuments', 'CarmaCars business address') } : await call(`${TH}/SupportingDocuments`, 'POST', { FriendlyName: 'CarmaCars business address', Type: 'customer_profile_address', Attributes: { address_sids: addr.j.sid } });
if (!biz.j.sid) process.exit(1);
say('address document', doc);
const prof = await call(`${TH}/CustomerProfiles`, 'POST', { FriendlyName: 'CarmaCars primary profile', Email: 'rent@carmacars.ca', PolicySid: POLICY });
say('profile', prof);
if (!prof.j.sid) process.exit(1);
for (const [k, o] of [['business', biz], ['rep', rep], ['document', doc]]) say(`assign ${k}`, await call(`${TH}/CustomerProfiles/${prof.j.sid}/EntityAssignments`, 'POST', { ObjectSid: o.j.sid }));
const ev = await call(`${TH}/CustomerProfiles/${prof.j.sid}/Evaluations`, 'POST', { PolicySid: POLICY });
console.log('evaluation', ev.s, ev.j.status, JSON.stringify((ev.j.results ?? []).filter((r) => r.passed === false).map((r) => ({ f: r.friendly_name, fields: (r.fields ?? []).filter((f) => !f.passed).map((f) => `${f.object_field}: ${f.failure_reason}`) }))));
if (ev.j.status === 'compliant') say('submit', await call(`${TH}/CustomerProfiles/${prof.j.sid}`, 'POST', { Status: 'pending-review' }));
else console.log('not submitted: evaluation not compliant');
