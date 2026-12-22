// REQ-1279: the crashes TestFlight testers sent, from the App Store Connect API (apps-native.yml, platform crash-reports).
// The log is public: never a tester's name, email, device name or comment; only versions, the exception and the stack.
import { createSign } from 'node:crypto';

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 } = process.env;
const APP = '6843872517';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
const token = `${head}.${createSign('SHA256').update(head).sign({ key: ASC_KEY_P8, dsaEncoding: 'ieee-p1363' }, 'base64url')}`;
async function get(path) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { headers: { authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.log(`${path.split('?')[0]}: ${r.status} ${j.errors?.[0]?.code ?? ''} ${j.errors?.[0]?.detail ?? ''}`); return null; }
  return j;
}
const builds = await get(`/v1/builds?filter[app]=${APP}&sort=-uploadedDate&limit=8&include=preReleaseVersion`);
const version = (b) => builds.included?.find((i) => i.id === b.relationships?.preReleaseVersion?.data?.id)?.attributes?.version;
for (const b of builds?.data ?? []) {
  console.log(`build ${version(b)} (${b.attributes.version}) uploaded ${b.attributes.uploadedDate} ${b.attributes.processingState}`);
  const m = await get(`/v1/builds/${b.id}/metrics/betaBuildUsages`);
  const v = m?.data?.[0]?.dataPoints?.[0]?.values; if (v) console.log(`  crashes ${v.crashCount} installs ${v.installCount} sessions ${v.sessionCount} feedback ${v.feedbackCount}`);
}
const subs = await get(`/v1/apps/${APP}/betaFeedbackCrashSubmissions?limit=30&sort=-createdDate&include=build&fields[betaFeedbackCrashSubmissions]=createdDate,osVersion,deviceModel,build,crashLog`);
console.log(`${subs?.data?.length ?? 0} crash report(s) sent by testers`);
for (const s of subs?.data ?? []) {
  const b = subs.included?.find((i) => i.id === s.relationships?.build?.data?.id);
  console.log(`\n=== ${s.attributes.createdDate} build ${b?.attributes?.version ?? '?'} iOS ${s.attributes.osVersion} ${s.attributes.deviceModel}`);
  const log = (await get(`/v1/betaFeedbackCrashSubmissions/${s.id}/crashLog`))?.data?.attributes?.logText ?? '';
  const lines = log.split('\n');
  const keep = lines.filter((l) => /^(Version|Exception|Termination|Triggered|Launch Time|Date\/Time|Application Specific|Last Exception|abort|\*\*\*)/i.test(l)).slice(0, 14);
  const at = lines.findIndex((l) => /Thread \d+ .*Crashed/.test(l)); const last = lines.findIndex((l) => /^Last Exception Backtrace/.test(l)); const info = lines.findIndex((l) => /^Application Specific Information/.test(l));
  console.log([...keep, ...(info >= 0 ? lines.slice(info, info + 5) : []), ...(last >= 0 ? lines.slice(last, last + 25) : []), ...(at >= 0 ? lines.slice(at, at + 30) : [])].map((l) => l.replace(/[\w.+-]+@[\w-]+\.\w+/g, '[email]').slice(0, 260)).join('\n'));
}
