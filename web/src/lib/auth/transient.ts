// REQ-716 (BR-453, "logs me out too"): when Supabase Auth could not be reached (a timeout, a 5xx, a dropped connection),
// the person is NOT signed out: the page fails with an error the portal shows with Try again. Only an answer that says the
// token is not valid (a 4xx) means signed out.
export function authUnavailable(e: { name?: string; status?: number; message?: string } | null | undefined): boolean {
  if (!e) return false;
  if (e.name === 'AuthRetryableFetchError') return true;
  if (typeof e.status === 'number' && (e.status === 0 || e.status >= 500)) return true;
  return typeof e.message === 'string' && /fetch failed|network|timed out|timeout|ECONNRESET|ECONNREFUSED|socket hang up/i.test(e.message);
}
