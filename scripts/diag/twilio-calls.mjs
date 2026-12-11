// read only: Twilio calls since 14:00Z today (status, direction, seconds, last 4 digits only)
const sid = (process.env.TWILIO_ACCOUNT_SID ?? '').trim(), tok = (process.env.TWILIO_AUTH_TOKEN ?? '').trim();
const h = { authorization: `Basic ${Buffer.from(`${sid}:${tok}`).toString('base64')}` };
const r = await (await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json?StartTime%3E=2026-12-07&PageSize=1000`, { headers: h })).json();
const t = (x) => String(x ?? '').slice(-4);
for (const c of (r.calls ?? []).filter((c) => new Date(c.start_time) >= new Date('2026-12-07T14:00:00Z')))
  console.log('CALL', c.start_time, c.direction, c.status, `${c.duration}s`, c.from?.startsWith('client:') ? 'client' : `from..${t(c.from)}`, `to..${t(c.to)}`);
console.log('total', (r.calls ?? []).length);
const cnt = {}; for (const c of r.calls ?? []) { const k = `${c.direction}/${c.status}`; cnt[k] = (cnt[k] ?? 0) + 1; } console.log('COUNTS', JSON.stringify(cnt));
