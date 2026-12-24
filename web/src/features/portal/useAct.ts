'use client';
import { useState, useTransition } from 'react';
import type { ActionResult } from '@/features/forms/schemas';
import { connectionLost, reloadIfStale } from '@/lib/client-error/recover';

/** Runs a server action from an event handler and keeps its result; a redirect from the action navigates. */
export function useAct<T = null>() {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<ActionResult<T> | null>(null);
  const run = (fn: () => Promise<ActionResult<T>>, after?: (r: ActionResult<T>) => void) =>
    start(async () => {
      let r: ActionResult<T>;
      // r46: an action of an older deploy ("Server Action ... was not found on the server" after a release) reloads the page once
      try { r = await fn(); } catch (e) { if (reloadIfStale(e)) return;
        // REQ-1314: the connection dropped: say so and keep what was typed, never the error page
        const lost = connectionLost(e); if (!lost) throw e;
        r = { ok: false, code: 'network', message: lost }; }
      setRes(r); after?.(r);
    });
  const err = (k: string) => (res && !res.ok ? res.fieldErrors?.[k] : undefined);
  return { pending, res, run, setRes, err };
}
