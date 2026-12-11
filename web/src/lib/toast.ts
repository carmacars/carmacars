'use client';
// A short confirmation line. Since the pill (REQ-842) it is the one notification pill at the top of the screen, with
// Undo where the server can take the action back (opts.undo runs it; the pill closes). See lib/pill.ts.
import { showPill } from './pill';
export function toast(msg: string, ms = 4500, opts: { undo?: () => void; undoLabel?: string } = {}) {
  showPill({ message: msg, tone: 'ok', ms, action: opts.undo ? { label: opts.undoLabel ?? 'Undo', run: opts.undo } : undefined });
}
