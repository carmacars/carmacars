// Addresses of older emails and alerts that have no page of their own, and the page each one opens. The website redirects
// them (next.config.ts) and the app's screen route answers the same redirect (src/server/mobile/screen.ts), so a tapped alert
// never ends on an empty screen (REQ-1364). Pure: no imports.
export const EMAIL_PATHS: Array<[string, string]> = [
  ['/account/bookings/:n/request', '/account/bookings/:n#questions'], ['/account/bookings/:n/agreement', '/account/bookings/:n/sign'],
  // (condition-report is a page since 0130: the renter's photo report; pickup is the renter's own check-in since 0545, so it
  // is never redirected: src/lib/redirects.test.ts fails if a redirect hides a page)
  ['/account/bookings/:n/return', '/account/bookings/:n'], ['/account/bookings/:n/statement', '/account/bookings/:n'],
  ['/account/bookings/:n/incident', '/account/incident'],
  ['/owner/application', '/owner'], ['/owner/agreements', '/owner/documents'], ['/owner/billing', '/owner/invoices'],
  ['/owner/vehicles/:id/onboarding', '/owner/vehicles/:id'], ['/owner/vehicles/:id/calendar', '/owner/bookings'], ['/owner/vehicles/:id/exit', '/owner/vehicles/:id'],
  ['/owner/bookings/:n', '/owner/bookings'], ['/owner/claims/:n', '/owner/notifications'],
  ['/admin/approvals', '/admin/tasks'], ['/admin/disputes/:id', '/admin/money?tab=disputes'], ['/admin/fleet', '/admin/vehicles'], ['/admin/jobs', '/admin'],
  ['/admin/reports/weekly', '/admin/reports'], ['/admin/todo', '/admin/tasks'], ['/staff/tasks', '/staff'],
  ['/va/cs/bookings/:n/identity', '/staff/verify/:n'], ['/va/:fn(cs|finance|fleet|sales)/bookings/:n', '/staff/bookings/:n'],
  ['/va/finance/tolls-tickets/:id', '/staff/tolls'], ['/va/finance/owner-invoices/:n', '/staff/money'], ['/va/finance/insurer-invoices/:n', '/staff/money'],
  ['/va/finance/turo', '/staff/turo'], ['/va/finance/reconciliation', '/staff/reconciliation'],
  ['/va/fleet/listings/:id', '/staff/listings/:id'], ['/va/fleet/expiries', '/staff/fleet#expiry'], ['/va/fleet/vehicles/:id', '/staff/vehicles/:id'], ['/va/fleet/checks', '/staff/checks'],
  ['/va/sales/applications/:id', '/staff/leads'], ['/va/sales/quotes/new', '/staff/quotes/new'], ['/va/cs/reviews', '/staff'],
  ['/va/:fn(cs|finance|sales)', '/staff'],
  // one staff portal since 0197 (the owner, October 30, 2026): the assistants' and the field portals' addresses open the same
  // page under /staff, so older links, bookmarks and home-screen icons keep working
  ['/staff/field/jobs', '/staff/field'], ['/field/no-access', '/staff/no-access'], ['/va', '/staff'], ['/va/:path*', '/staff/:path*'], ['/field', '/staff/field'], ['/field/:path*', '/staff/field/:path*']
];

/** Where a moved address goes now ("/owner/billing" to "/owner/invoices"), or null when it is not one of the list. */
export function movedPath(path: string): string | null {
  for (const [source, destination] of EMAIL_PATHS) {
    if (/[(*]/.test(source)) continue; // the old /va and /field addresses: the database already writes them as /staff
    const names: string[] = [];
    const m = new RegExp(`^${source.replace(/:(\w+)/g, (_, n: string) => { names.push(n); return '([^/]+)'; })}$`).exec(path);
    if (m) return names.reduce((d, n, i) => d.replace(`:${n}`, m[i + 1]!), destination);
  }
  return null;
}
