// The car that "{car}" in a live check stands for (scripts/req-live-audit.mjs): the first car of the fleet on /cars.
// Dec 14: the first /cars/<a-b> link was a make page (/cars/alfa-romeo), so /book/{car} answered 404 and the car page
// checks read a make page. The fleet list's structured data (ItemList) names the cars; a car's address starts with its
// year (app.listing_slug), a make's never does.
export function fleetCarSlug(html) {
  const list = /"@type":"ItemList"[\s\S]*?"url":"https?:\/\/[^"/]+\/cars\/([a-z0-9]+(?:-[a-z0-9]+)+)"/.exec(html)
  if (list) return list[1]
  return /href="\/cars\/((?:19|20)\d\d-[a-z0-9]+(?:-[a-z0-9]+)*)"/.exec(html)?.[1] ?? null
}
