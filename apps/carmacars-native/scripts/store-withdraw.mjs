// REQ-844: takes the version waiting for App Review out of the line, so `fastlane ios submit` can send a newer build (run by
// apps-native.yml, platform submit). It gives up a place in Apple's line, so it first checks that the new build is there
// and ready. A version Apple is reading right now is left alone. Nothing waiting: nothing to do.
import { APP, get, patch } from './asc-api.mjs';

const VERSION = process.env.APP_VERSION_NAME;
const stop = (m) => { console.log(`::error title=submit::${m}`); process.exit(1); };
const OPEN = 'WAITING_FOR_REVIEW,IN_REVIEW,CANCELING,UNRESOLVED_ISSUES';
const waiting = async () => (await get(`/v1/reviewSubmissions?filter[app]=${APP}&filter[platform]=IOS&filter[state]=${OPEN}`))?.data ?? stop('App Store Connect did not answer');

const builds = await get(`/v1/builds?filter[app]=${APP}&filter[preReleaseVersion.version]=${VERSION}&filter[expired]=false&sort=-uploadedDate&limit=1`);
const newest = builds?.data?.[0]?.attributes;
// the newest one, never "a ready one": an older build with known faults is ready too (1.0.38 had five on Dec 25)
if (newest?.processingState !== 'VALID') stop(`the newest build of ${VERSION} (${newest?.version ?? 'none'}) is not ready at Apple (${newest?.processingState ?? 'missing'}): nothing was withdrawn`);
console.log(`the build that goes to Apple: ${VERSION} (${newest.version})`);

const subs = await waiting();
if (subs.some((s) => s.attributes.state === 'IN_REVIEW')) stop('Apple is reviewing the current version right now: nothing was withdrawn');
for (const s of subs.filter((x) => x.attributes.state !== 'CANCELING')) {
  if (!await patch(`/v1/reviewSubmissions/${s.id}`, { type: 'reviewSubmissions', id: s.id, attributes: { canceled: true } })) stop('the withdrawal was refused');
  console.log(`withdrawn: the submission sent ${s.attributes.submittedDate}`);
}
for (let i = 0; (await waiting()).length; i++) {
  if (i === 40) stop('the withdrawal is still going on after 10 minutes: run submit again');
  await new Promise((r) => setTimeout(r, 15_000));
}
console.log('no submission is waiting: the version can be changed');
