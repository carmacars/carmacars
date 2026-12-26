import { useEffect, useState } from 'react';
import type { EsignMissing, EsignReady } from '../../../../web/src/features/signing/types.ts';

// Mirrors web features/signing/when-saved.ts (a shared file may not use React).
// REQ-1428: the last button pressed while the name or the signature is still on its way signs by itself once it is stored.
// It used to answer "wait a moment, then press the button again".
export function useWhenSaved(ready: EsignReady | null, missing: EsignMissing | null, go: () => void): { waiting: boolean; hold: () => boolean } {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!waiting || (!ready && missing?.saving)) return;
    // a step that ended is followed by its result in the next moment: only a wait that is really over goes on
    const t = setTimeout(() => { setWaiting(false); go(); }, ready ? 0 : 400);
    return () => clearTimeout(t);
  }, [waiting, ready, missing]); // eslint-disable-line react-hooks/exhaustive-deps
  return { waiting, hold: () => { if (ready || !missing?.saving) return false; setWaiting(true); return true; } };
}
