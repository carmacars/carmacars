// REQ-844 slice 2: the Admin pages that are tabs of the app (To do, Bookings, Cars). With a query (a filter, a search)
// they open as their own screen instead (links.ts sends every other portal path there). No imports.
const TABS: Record<string, string> = { '/admin': '/todo', '/admin/bookings': '/bookings', '/admin/vehicles': '/fleet' };
export function adminTarget(path: string, full: string, hash: string): string | null {
  void hash;
  return TABS[path] && !full.includes('?') ? TABS[path]! : null;
}
