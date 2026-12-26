// REQ-844: an approved version waits for our word instead of going on the App Store by itself (run by apps-native.yml,
// platform store-hold). For a version in Apple's line in which a fault was found after it was sent. It keeps its place in the
// line. The next `fastlane ios submit` turns automatic release on again.
import { APP, get, patch } from './asc-api.mjs';

const VERSION = process.env.APP_VERSION_NAME;
const stop = (m) => { console.log(`::error title=hold::${m}`); process.exit(1); };
const read = async () => (await get(`/v1/apps/${APP}/appStoreVersions?filter[platform]=IOS&filter[versionString]=${VERSION}`))?.data?.[0] ?? stop(`${VERSION} was not found at Apple`);
const say = (v) => `${VERSION} ${v.attributes.appStoreState} release ${v.attributes.releaseType}`;

const v = await read();
console.log(`before: ${say(v)}`);
if (v.attributes.releaseType !== 'MANUAL' && !await patch(`/v1/appStoreVersions/${v.id}`, { type: 'appStoreVersions', id: v.id, attributes: { releaseType: 'MANUAL' } })) stop('Apple refused the change: nothing was changed');
const after = await read();
console.log(`after: ${say(after)}`);
if (after.attributes.releaseType !== 'MANUAL') stop('the version still goes live by itself');
