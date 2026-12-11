'use client';
import { useSearchParams } from 'next/navigation';
import { AUTH } from '@/features/forms/auth-words';

// 1060: a staff account locked after days without a sign-in is told so on the sign-in page (the page itself stays static).
export function LockedNotice() {
  const sp = useSearchParams();
  if (sp.get('locked') !== 'inactivity') return null;
  return (
    <p className="alert alert--warn" role="alert" data-testid="signin-locked">
      <span className="alert__title">{AUTH.lockedTitle}</span>
      <span>{AUTH.locked}</span>
    </p>
  );
}
