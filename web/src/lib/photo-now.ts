// REQ-1323 (the owner Dec 25: "All the photos on the site got fucked??", then "it's fucked in the app"): a photo made again (its plate
// covered, its name redrawn) gets a new address and the old file is removed. A phone with the app open since before still asks
// for the old address, and 241 of 242 answered 400. An old address now leads to the photo that took its place. Pure.
const STORED = /^(?:vehicles|partners)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/([A-Za-z0-9_-]+)\.(?:jpe?g|png|webp)$/;
/** The car a stored photo belongs to; null for any other file (cutouts, work files, marketing). */
export const carOfPhoto = (path: string): string | null => STORED.exec(path)?.[1] ?? null;
const file = (path: string) => STORED.exec(path)?.[2] ?? '';
/** What stays when a photo is made again: a partner photo's 24-digit name, or the photo's own 8 digits. */
const own = (name: string) => /^[0-9a-f]{24}(?=-|$)/.exec(name)?.[0] ?? /-([0-9a-f]{8})(?=-|$)/.exec(name)?.[1] ?? null;
/** "2020-mercedes-benz-a-class-left": the car and the view, before the photo's own digits. */
const view = (name: string) => /^(.+?)-[0-9a-f]{8}(?=-|$)/.exec(name)?.[1] ?? null;
/** The photo now on the car's page in place of `old`: the same photo, else the same view. Null: it was taken down, and stays down. */
export function photoNow(old: string, now: string[]): string | null {
  const car = carOfPhoto(old); const name = file(old); const id = own(name); const v = view(name);
  const list = now.filter((p) => p !== old && carOfPhoto(p) === car && car !== null);
  return (id && list.find((p) => own(file(p)) === id)) || (v && list.find((p) => view(file(p)) === v)) || null;
}
