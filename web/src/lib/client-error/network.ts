// A request the network dropped (Safari "Load failed", Chrome "Failed to fetch"). A button that met one says so and can be
// pressed again; it never takes the whole page down to the error screen. No imports: unit tested in Node.

export const NETWORK_ERROR = /Load failed|Failed to fetch|NetworkError|network connection was lost|Internet connection appears to be offline|Connection closed|The network connection/i;
export const isNetworkError = (e: unknown): boolean => NETWORK_ERROR.test(e instanceof Error ? e.message : String(e ?? ''));
export const LOST_CONNECTION = 'The connection dropped before we got an answer. Check your Wi-Fi or mobile data, then reload the page to see if it went through before you try again.';
export const LOST = { ok: false as const, code: 'network', message: LOST_CONNECTION };
/** A server action's answer, or LOST when the network dropped it. */
export const orLost = <T>(p: Promise<T>): Promise<T | typeof LOST> => p.catch((e) => { if (isNetworkError(e)) return LOST; throw e; });
