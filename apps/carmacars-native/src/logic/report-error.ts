// REQ-1281 (owner, Dec 22: "A bunch of the stuff on the Karma Cars app results in the app crashing"): an error in the app is
// sent to the site's error list (/api/client-error, Admin > the crash To do), as a browser's are, so a crash on a phone is
// seen without anyone reporting it. The same error is sent once per run of the app, and at most ten.
export interface ErrorReport { message: string; path: string; stack: string }
export const MAX_REPORTS = 10;

/** What is sent for an error, or null when it was sent already or the run has sent enough. Ids in the address are dropped. */
export function errorReport(e: unknown, at: { path: string; version: string; platform: string; part?: string }, sent: Set<string>): ErrorReport | null {
  const err = e instanceof Error ? e : new Error(typeof e === 'string' ? e : 'Unknown error');
  const what = (err.message || err.name || 'Unknown error').slice(0, 300);
  const key = `${what}|${at.part ?? ''}`;
  if (sent.has(key) || sent.size >= MAX_REPORTS) return null;
  sent.add(key);
  const path = at.path.split(/[?#]/)[0]!.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id');
  return { message: `App ${at.version} ${at.platform}: ${what}`, path: `/app${path.startsWith('/') ? path : `/${path}`}`.slice(0, 300), stack: `${at.part ? `part ${at.part}\n` : ''}${err.stack ?? ''}`.slice(0, 4000) };
}
