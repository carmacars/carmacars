// read only: Trust Hub policies, end-user types and existing bundles/profiles of the account
const sid = (process.env.TWILIO_ACCOUNT_SID ?? '').trim(), tok = (process.env.TWILIO_AUTH_TOKEN ?? '').trim();
const h = { authorization: `Basic ${Buffer.from(`${sid}:${tok}`).toString('base64')}` };
const g = async (u) => { const r = await fetch(`https://trusthub.twilio.com/v1/${u}`, { headers: h }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
const pol = await g('Policies'); console.log('policies', pol.s, JSON.stringify((pol.j.results ?? []).map((p) => ({ sid: p.sid, name: p.friendly_name }))));
const prof = await g('CustomerProfiles'); console.log('profiles', prof.s, JSON.stringify((prof.j.results ?? []).map((p) => ({ sid: p.sid, name: p.friendly_name, status: p.status, policy: p.policy_sid }))));
const eut = await g('EndUserTypes'); console.log('endusertypes', eut.s, JSON.stringify((eut.j.end_user_types ?? []).map((t) => ({ sid: t.sid, name: t.friendly_name, fields: (t.fields ?? []).map((f) => f.machine_name) }))));
for (const p of pol.j.results ?? []) console.log('policy', p.friendly_name, JSON.stringify(p.requirements));
const reg = await fetch('https://numbers.twilio.com/v2/RegulatoryCompliance/Bundles', { headers: h }); const rj = await reg.json().catch(() => ({})); console.log('bundles', reg.status, JSON.stringify((rj.results ?? []).map((b) => ({ sid: b.sid, name: b.friendly_name, status: b.status, country: b.iso_country }))));
