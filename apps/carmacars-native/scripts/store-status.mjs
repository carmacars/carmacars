// REQ-844: where the app stands in the App Store (apps-native.yml, platform store-status): each version's state, its build,
// pictures and review submissions. The log is public: states, counts and versions only, never the review contact or sign-in.
import { APP, get } from './asc-api.mjs';

const versions = await get(`/v1/apps/${APP}/appStoreVersions?limit=10&include=build`);
for (const v of versions?.data ?? []) {
  const a = v.attributes;
  const b = versions.included?.find((i) => i.type === 'builds' && i.id === v.relationships?.build?.data?.id);
  console.log(`version ${a.versionString} ${a.appVersionState ?? a.appStoreState} release ${a.releaseType} created ${a.createdDate} build ${b?.attributes?.version ?? 'none'}`);
  const locs = await get(`/v1/appStoreVersions/${v.id}/appStoreVersionLocalizations`);
  for (const l of locs?.data ?? []) {
    const sets = await get(`/v1/appStoreVersionLocalizations/${l.id}/appScreenshotSets?include=appScreenshots`);
    for (const s of sets?.data ?? []) {
      const shots = (sets.included ?? []).filter((i) => s.relationships?.appScreenshots?.data?.some((d) => d.id === i.id));
      console.log(`  ${l.attributes.locale} ${s.attributes.screenshotDisplayType}: ${shots.map((x) => `${x.attributes.fileName} ${x.attributes.assetDeliveryState?.state}`).join(', ')}`);
    }
  }
}
const subs = await get(`/v1/reviewSubmissions?filter[app]=${APP}&limit=10&include=items`);
for (const s of subs?.data ?? []) {
  const items = (subs.included ?? []).filter((i) => s.relationships?.items?.data?.some((d) => d.id === i.id));
  console.log(`review submission ${s.attributes.platform} ${s.attributes.state} sent ${s.attributes.submittedDate} items ${items.map((i) => i.attributes?.state).join(', ')}`);
}
const builds = await get(`/v1/builds?filter[app]=${APP}&sort=-uploadedDate&limit=8&include=preReleaseVersion`);
for (const b of builds?.data ?? []) {
  const v = builds.included?.find((i) => i.id === b.relationships?.preReleaseVersion?.data?.id)?.attributes?.version;
  console.log(`build ${v} (${b.attributes.version}) uploaded ${b.attributes.uploadedDate} ${b.attributes.processingState} expired ${b.attributes.expired}`);
}
// what App Review and the store need besides the build: yes, no and counts
const info = (await get(`/v1/apps/${APP}/appInfos?limit=5&include=primaryCategory`))?.data ?? [];
for (const i of info) {
  const age = (await get(`/v1/appInfos/${i.id}/ageRatingDeclaration`))?.data?.attributes ?? {};
  console.log(`app info ${i.attributes.state ?? i.attributes.appStoreState}: age rating ${i.attributes.appStoreAgeRating ?? 'none'}, answers left empty ${Object.values(age).filter((x) => x === null).length}, category ${i.relationships?.primaryCategory?.data?.id ?? 'none'}`);
}
const app = (await get(`/v1/apps/${APP}`))?.data?.attributes ?? {};
console.log(`content rights ${app.contentRightsDeclaration ?? 'not answered'}`);
const av = await get(`/v1/apps/${APP}/appAvailabilityV2`);
if (av?.data) {
  const t = (await get(`/v2/appAvailabilities/${av.data.id}/territoryAvailabilities?limit=200&include=territory`))?.data ?? [];
  const on = t.filter((x) => x.attributes.available).map((x) => x.relationships?.territory?.data?.id);
  console.log(`countries ${on.length}: ${on.length < 10 ? on.join(' ') : `China ${on.includes('CHN')}`}`);
}
const cur = versions?.data?.[0];
if (cur) {
  const r = (await get(`/v1/appStoreVersions/${cur.id}/appStoreReviewDetail`))?.data?.attributes ?? {};
  console.log(`review contact ${['contactFirstName', 'contactLastName', 'contactPhone', 'contactEmail'].every((k) => r[k])}, demo sign-in ${!!(r.demoAccountRequired && r.demoAccountName && r.demoAccountPassword)}, notes ${r.notes?.length ?? 0} characters`);
}
