'use client';
import type { ReactNode, SyntheticEvent } from 'react';

// The More menu opens under its button, right edges together. A button at the left of a wrapped row (an iPad) would push
// the menu off the left edge, so it then opens the other way (REQ-1307).
const side = (e: SyntheticEvent<HTMLDetailsElement>) => {
  const d = e.currentTarget; d.classList.remove('adm-more--start');
  const left = d.open ? d.querySelector('.adm-more__menu')?.getBoundingClientRect().left : undefined;
  if (left !== undefined && left < 8) d.classList.add('adm-more--start');
};

export function MoreBox({ children, testId, start }: { children: ReactNode; testId: string; start: boolean }) {
  return <details className={`adm-more${start ? ' adm-more--start' : ''}`} data-testid={testId} onToggle={start ? undefined : side}>{children}</details>;
}
