// REQ-844 slice 1: the site paths this screen group opens natively. path: the path without query, hash or a trailing
// slash; full: the path as linked (with ?query#hash); hash: after #. Answer the app screen's href, or null. No imports.
export function accountTarget(path: string, full: string, hash: string): string | null {
  void path; void full; void hash;
  return null;
}
