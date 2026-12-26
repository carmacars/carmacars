// REQ-1438: the website's signing pages an app that cannot sign yet opens in its browser: /sign/site/<the page>. An app draws the
// page's own address itself, so it is sent here, and from here on to the page. Only these pages: never an open redirect.
export const PUBLIC_HOST = 'carmacars.ca';
const NUMBER = '[A-Za-z]{1,4}-[0-9A-Za-z]{1,12}';
const PAGES = [`account/bookings/${NUMBER}/checkout`, `(admin|staff)/bookings/${NUMBER}/sign-now`, 'staff/field/jobs/[0-9a-f-]{36}/sign-now', `staff/field/help/${NUMBER}/sign`].map((p) => new RegExp(`^/${p}$`));
export const isSigningPage = (path: string): boolean => PAGES.some((r) => r.test(path));
// Under /sign/ because Android hands that path to the app too: a browser the app opened stays open while a redirect goes
// from one of the app's own paths to another, and would jump back into the app from any other path.
export const sitePathOf = (page: string): string => `/sign/site${page}`;
