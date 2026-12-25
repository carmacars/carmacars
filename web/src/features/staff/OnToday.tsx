'use client';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** Its children on Today (the first page of the staff and field portals) and nowhere else: a notice there does not repeat on every page. */
export function OnToday({ children }: { children: ReactNode }) {
  const p = usePathname();
  return p === '/staff' || p === '/staff/field' ? <>{children}</> : null;
}
