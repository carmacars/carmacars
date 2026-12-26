// REQ-1184: App Review must have the demo sign-in, or it refuses the app (2.1). Says yes or no for each part, and with
// APP_REVIEW_PASSWORD (from the server's vault) sends it to the version Apple has. Never prints a value.
// Dec 26 2026: `fastlane ios submit` sent the texts without the password, and that switched "Sign-in required" off.
import { readFileSync } from 'node:fs';
import { APP, get, patch } from './asc-api.mjs';

const stop = (m) => { console.log(`::error title=demo::${m}`); process.exit(1); };
const v = (await get(`/v1/apps/${APP}/appStoreVersions?limit=1`))?.data?.[0] ?? stop('no version at Apple');
const read = async () => (await get(`/v1/appStoreVersions/${v.id}/appStoreReviewDetail`))?.data ?? stop('Apple has no review details');
const say = (d) => `sign-in required ${d.attributes.demoAccountRequired}, name ${!!d.attributes.demoAccountName}, password ${!!d.attributes.demoAccountPassword}`;
let d = await read();
console.log(`demo sign-in at Apple: ${say(d)}`);
const pw = process.env.APP_REVIEW_PASSWORD;
if (pw) {
  const name = readFileSync(new URL('../../carmacars/store/ios/review_information/demo_user.txt', import.meta.url), 'utf8').trim();
  if (!await patch(`/v1/appStoreReviewDetails/${d.id}`, { type: 'appStoreReviewDetails', id: d.id, attributes: { demoAccountRequired: true, demoAccountName: name, demoAccountPassword: pw } })) stop('Apple refused the change: nothing was changed');
  d = await read();
  console.log(`after: ${say(d)}, the same password as ours ${d.attributes.demoAccountPassword === pw}`);
}
if (!d.attributes.demoAccountRequired || !d.attributes.demoAccountName) stop('App Review has no demo sign-in');
