// REQ-1323 (Dec 25): an app left open for hours still showed yesterday's cars, whose photos had moved. A public list or page older
// than 10 minutes is read again when the person comes back to the app. Never a portal page: a form there may be half filled.
const PUBLIC_READ = /^(?:book\.fleet$|cars$|book\.car:|content:|page:|deal:)/;
export const publicRead = (key: string | null): boolean => !!key && PUBLIC_READ.test(key);
export const tooOld = (at: number | undefined, now: number): boolean => at !== undefined && now - at > 10 * 60_000;
