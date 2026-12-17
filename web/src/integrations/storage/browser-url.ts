// REQ-683: a link handed to a browser starts with the website's own address, never api.carmacars.ca. The site's Caddy passes
// /storage/v1/* on to the API (infra/vps/web/site.caddy). `base` is the site origin, or the API's own address when there is none.
export function storageLink(base: string, pathAndQuery: string): string {
  return `${base.replace(/\/$/, '')}/storage/v1${pathAndQuery.startsWith('/') ? '' : '/'}${pathAndQuery}`;
}
// Only a public https address is a site origin; a local one (development) keeps the API's own.
export const siteOriginFor = (appUrl: string): string | undefined => (/^https:\/\//.test(appUrl) ? new URL(appUrl).origin : undefined);
