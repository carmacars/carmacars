'use client';
import { useState, useTransition } from 'react';
import type { ActionResult } from '@/features/forms/schemas';
import { noticeIfStale } from '@/lib/client-error/recover';
import { isNetworkError, LOST } from '@/lib/client-error/network';

/** Runs a server action from an event handler and keeps its result; a redirect from the action navigates. */
export function useAct<T = null>() {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<ActionResult<T> | null>(null);
  const run = (fn: () => Promise<ActionResult<T>>, after?: (r: ActionResult<T>) => void) =>
    start(async () => {
      let r: ActionResult<T>;
      // r46: an action of an older deploy ("Server Action ... was not found on the server" after a release) reloads the page once
      // REQ-1313: a phone that lost its connection keeps the page and says so (it was the error screen, at Approve and at Sign)
      try { r = await fn(); } catch (e) { if (isNetworkError(e)) r = LOST; else if (noticeIfStale(e)) return; else throw e; }
      setRes(r); after?.(r);
    });
  const err = (k: string) => (res && !res.ok ? res.fieldErrors?.[k] : undefined);
  return { pending, res, run, setRes, err };
}
