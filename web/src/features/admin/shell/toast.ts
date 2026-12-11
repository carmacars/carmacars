'use client';
// The admin portal's confirmation line (admin portal design, October 25, 2026): after an action that closes its dialog, a
// short line in plain words says what happened ("Refund sent."). Since the pill (REQ-842) it shows in the one
// notification pill (lib/pill.ts), with Undo where the server can take the action back (the pill stays longer).
import { showPill } from '@/lib/pill';
export function adminToast(msg: string, tone: 'ok' | 'error' = 'ok', ms = 4200, undo?: { run: () => void; label?: string }) {
  // only inside the admin frame: the assistant portal shares the action button (Act) but not these styles
  if (typeof document === 'undefined' || !msg || !document.querySelector('[data-testid="admin-nav"]')) return;
  showPill({ message: msg, tone, ms: undo ? Math.max(ms, 7000) : ms, action: undo ? { label: undo.label ?? 'Undo', run: undo.run } : undefined });
}
