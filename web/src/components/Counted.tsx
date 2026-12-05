import { Suspense, type ReactNode } from 'react';

/** The frame of a portal page is sent at once with `empty` counts, and the real ones follow when `read` settles (Dec 5:
 *  the frame waited for the chat and rail counts, which queued behind the page's heavy reads: first byte 450 ms instead of
 *  90 ms). `read` must never reject: catch inside it. `nothing`: the part is left out until the counts arrive. */
export function Counted<T>({ read, empty, nothing, children }: { read: Promise<T>; empty: T; nothing?: boolean; children: (v: T) => ReactNode }) {
  return <Suspense fallback={nothing ? null : children(empty)}><Resolved read={read}>{children}</Resolved></Suspense>;
}
async function Resolved<T>({ read, children }: { read: Promise<T>; children: (v: T) => ReactNode }) {
  return <>{children(await read)}</>;
}
