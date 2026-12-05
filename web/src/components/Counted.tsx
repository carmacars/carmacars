import { Suspense, type ReactNode } from 'react';

/** The frame of a portal page is sent at once with `empty` counts, and the real ones follow when `read` settles (Dec 5:
 *  the frame waited for the chat and rail counts, which queued behind the page's heavy reads: first byte 450 ms instead of
 *  90 ms). `read` must never reject: catch inside it. */
export function Counted<T>({ read, empty, children }: { read: Promise<T>; empty: T; children: (v: T) => ReactNode }) {
  return <Suspense fallback={children(empty)}><Resolved read={read}>{children}</Resolved></Suspense>;
}
async function Resolved<T>({ read, children }: { read: Promise<T>; children: (v: T) => ReactNode }) {
  return <>{children(await read)}</>;
}
