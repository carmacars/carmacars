/** One quiet second try of a read after a short wait, as the calendar does: a single dropped answer (a phone changing
 *  network, a release going out) is not shown as "We could not price these dates" (REQ-1405). `wanted` false: no second try. */
export function retryOnce<T>(ask: () => Promise<T>, wanted: () => boolean = () => true, waitMs = 1200): Promise<T> {
  return ask().catch((e: unknown) => new Promise<T>((ok, no) => {
    setTimeout(() => { if (wanted()) ask().then(ok, no); else no(e); }, waitMs);
  }));
}
