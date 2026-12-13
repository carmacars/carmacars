'use client';
import { useEffect, useState } from 'react';
import { APPLE_RELAY_NOTE, isAppleRelay } from '@/features/app-words/owner-apply';

/** REQ-1142: watches the email input with this id and, while it holds an Apple Hide My Email address, says that our emails may
 *  not arrive. A notice, not a block: once our sending domain is registered with Apple the mail does arrive. */
export function AppleRelayNote({ inputId }: { inputId: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = document.getElementById(inputId) as HTMLInputElement | null;
    if (!el) return;
    const check = () => setOn(isAppleRelay(el.value));
    check();
    el.addEventListener('input', check);
    return () => el.removeEventListener('input', check);
  }, [inputId]);
  return on ? <p className="hint" role="status" data-testid={`${inputId}-relay`}>{APPLE_RELAY_NOTE}</p> : null;
}
