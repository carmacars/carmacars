import type { Result } from './outbox-core';

/** An arrived accident photo or video, as the report lists it. */
export const asMedia = (r: Result) => ({ bucket: String(r.bucket), path: String(r.path), video: !!r.video, name: String(r.name || 'file') });
