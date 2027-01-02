// Mirrors web/src/components/LookAgain.tsx: a part of the page is still being made, so the page is read again by itself,
// every 5 seconds for one minute.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { ClientComp } from '../types';

export const LookAgain: ClientComp<{ times?: number }> = ({ p: { times = 12 }, ctx }) => {
  const reload = useRef(ctx.reload);
  useEffect(() => { reload.current = ctx.reload; });
  useEffect(() => {
    let left = times;
    const t = setInterval(() => { if (left-- <= 0) clearInterval(t); else if (AppState.currentState === 'active') reload.current(); }, 5000);
    return () => clearInterval(t);
  }, [times]);
  return null;
};
