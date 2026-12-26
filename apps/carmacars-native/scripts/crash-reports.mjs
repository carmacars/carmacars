// REQ-1281: the crashes TestFlight testers sent, from the App Store Connect API (apps-native.yml, platform crash-reports).
// The log is public: never a tester's name, email, device name or comment; only versions, the exception and the stack.
import { APP, get } from './asc-api.mjs';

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
